package notes

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// Conservation de l'historique. L'autosauvegarde crée une version toutes les
// quelques secondes : garder « les N dernières » ne couvrirait qu'une séance.
// Au-delà de versionsBeforeThinning, l'historique est éclairci avec l'âge.
const (
	versionsBeforeThinning = 100
	versionKeepAll         = 10 * time.Minute // tout, sur cette durée
	versionSlot            = 10 * time.Minute // puis une par tranche…
	versionKeepSlots       = 24 * time.Hour   // … pendant une journée
	versionKeepDays        = 100              // puis une par jour d'écriture
)

// VersionInfo décrit une version sans charger tout son contenu : la
// liste affiche date, titre et taille, le contenu n'est lu qu'à la
// demande (GetVersion).
type VersionInfo struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	CreatedAt string `json:"createdAt"`
	Chars     int    `json:"chars"`
}

// Version est une version complète, prête à être restaurée ou prévisualisée.
type Version struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Content   string `json:"content"`
	CreatedAt string `json:"createdAt"`
}

// recordVersionInTx mémorise l'état courant de la note dans la MÊME
// transaction que sa sauvegarde. Appelée uniquement quand titre ou
// contenu a changé, et sautée si l'état est identique à la dernière
// version — les sauvegardes répétées ne dupliquent rien. L'historique est
// éclairci au passage.
func recordVersionInTx(ctx context.Context, tx *sql.Tx, noteID, title, content string) error {
	var lastTitle, lastContent string
	err := tx.QueryRowContext(ctx, `
		SELECT title, content FROM note_versions
		 WHERE note_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, noteID).
		Scan(&lastTitle, &lastContent)
	if err == nil && lastTitle == title && lastContent == content {
		return nil
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("lecture dernière version : %w", err)
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO note_versions(id, note_id, title, content, created_at)
		VALUES (?, ?, ?, ?, ?)`,
		uuid.NewString(), noteID, title, content,
		time.Now().UTC().Format(time.RFC3339)); err != nil {
		return fmt.Errorf("enregistrement de la version : %w", err)
	}
	return thinVersionsInTx(ctx, tx, noteID)
}

type versionStamp struct {
	rowID int64
	at    time.Time
}

// versionsToDrop choisit les versions à supprimer, `versions` étant triée de
// la plus récente à la plus ancienne. La première et la dernière sont toujours
// gardées : l'état courant et le texte d'origine.
func versionsToDrop(versions []versionStamp, now time.Time) []int64 {
	if len(versions) <= versionsBeforeThinning {
		return nil
	}
	var drop []int64
	kept := map[string]bool{}
	days := 0
	for _, v := range versions[1 : len(versions)-1] {
		age := now.Sub(v.at)
		if age < versionKeepAll {
			continue
		}
		recent := age < versionKeepSlots
		slot := v.at.Format("2006-01-02")
		if recent {
			slot = v.at.Truncate(versionSlot).Format(time.RFC3339)
		}
		switch {
		case kept[slot], !recent && days == versionKeepDays:
			drop = append(drop, v.rowID)
			continue
		case !recent:
			days++
		}
		kept[slot] = true
	}
	return drop
}

// thinVersionsInTx applique versionsToDrop à l'historique d'une note.
func thinVersionsInTx(ctx context.Context, tx *sql.Tx, noteID string) error {
	// Ordre d'écriture, pas de date : si l'horloge a reculé, une version
	// nouvelle passerait pour la plus ancienne et prendrait la place de
	// l'original.
	rows, err := tx.QueryContext(ctx, `
		SELECT rowid, created_at FROM note_versions
		 WHERE note_id = ? ORDER BY rowid DESC`, noteID)
	if err != nil {
		return fmt.Errorf("lecture de l'historique : %w", err)
	}
	defer rows.Close()
	var versions []versionStamp
	for rows.Next() {
		var v versionStamp
		var at string
		if err := rows.Scan(&v.rowID, &at); err != nil {
			return fmt.Errorf("lecture de l'historique : %w", err)
		}
		if v.at, err = time.Parse(time.RFC3339, at); err != nil {
			// Une date illisible ne doit ni bloquer la sauvegarde de la note,
			// ni coûter une version : elle est traitée comme récente.
			v.at = time.Now()
		}
		versions = append(versions, v)
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("lecture de l'historique : %w", err)
	}
	for _, id := range versionsToDrop(versions, time.Now().UTC()) {
		if _, err := tx.ExecContext(ctx, `DELETE FROM note_versions WHERE rowid = ?`, id); err != nil {
			return fmt.Errorf("purge des anciennes versions : %w", err)
		}
	}
	return nil
}

// seedVersionInTx garde le texte d'une note qui n'a encore aucune version
// (écrite avant l'historique, ou venue d'une vieille sauvegarde) : sans cela,
// sa première modification l'effacerait sans recours.
func seedVersionInTx(ctx context.Context, tx *sql.Tx, before Note) error {
	if before.Content == "" {
		return nil
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO note_versions(id, note_id, title, content, created_at)
		SELECT ?, ?, ?, ?, ?
		 WHERE NOT EXISTS (SELECT 1 FROM note_versions WHERE note_id = ?)`,
		uuid.NewString(), before.ID, before.Title, before.Content, before.UpdatedAt, before.ID); err != nil {
		return fmt.Errorf("enregistrement du texte d'origine : %w", err)
	}
	return nil
}

// ListVersions renvoie l'historique d'une note, le plus récent d'abord.
func (s *Service) ListVersions(ctx context.Context, noteID string) ([]VersionInfo, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, title, created_at, LENGTH(content)
		  FROM note_versions WHERE note_id = ?
		 ORDER BY created_at DESC, rowid DESC`, noteID)
	if err != nil {
		return nil, fmt.Errorf("lecture des versions : %w", err)
	}
	defer rows.Close()
	var out []VersionInfo
	for rows.Next() {
		var v VersionInfo
		if err := rows.Scan(&v.ID, &v.Title, &v.CreatedAt, &v.Chars); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// GetVersion renvoie le contenu complet d'une version.
func (s *Service) GetVersion(ctx context.Context, versionID string) (Version, error) {
	var v Version
	err := s.db.QueryRowContext(ctx, `
		SELECT id, title, content, created_at FROM note_versions WHERE id = ?`, versionID).
		Scan(&v.ID, &v.Title, &v.Content, &v.CreatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Version{}, fmt.Errorf("version %q introuvable", versionID)
		}
		return Version{}, fmt.Errorf("lecture de la version : %w", err)
	}
	return v, nil
}

// RestoreVersion rétablit une version : elle passe par UpdateNote, donc
// l'état remplacé devient lui-même une version — la restauration est
// toujours réversible, jamais destructrice.
func (s *Service) RestoreVersion(ctx context.Context, noteID, versionID string) (Note, error) {
	v, err := s.GetVersion(ctx, versionID)
	if err != nil {
		return Note{}, err
	}
	// La version doit appartenir à la note demandée : jamais de copie
	// croisée entre notes.
	var owner string
	if err := s.db.QueryRowContext(ctx,
		`SELECT note_id FROM note_versions WHERE id = ?`, versionID).Scan(&owner); err != nil {
		return Note{}, fmt.Errorf("version %q introuvable", versionID)
	}
	if owner != noteID {
		return Note{}, fmt.Errorf("cette version n'appartient pas à la note")
	}
	title, content := v.Title, v.Content
	return s.UpdateNote(ctx, noteID, Patch{Title: &title, Content: &content})
}
