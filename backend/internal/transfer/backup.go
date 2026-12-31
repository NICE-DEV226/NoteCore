// Sauvegarde complète de la base : VACUUM INTO (copie cohérente par le
// moteur, checkpoint WAL inclus), manifeste versionné avec empreinte
// SHA-256, écriture .tmp puis renommage atomique. Validation avant tout
// usage du fichier — jamais d'application silencieuse (ADR-004).
package transfer

import (
	"archive/zip"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"

	"notecore/backend/internal/lang"
	"notecore/backend/internal/storage"
)

// Bornes de sécurité. Elles s'appliquent AVANT toute écriture : une
// archive hostile (bombe zip, manifeste géant, entrées innombrables)
// est refusée sans toucher au disque ni à la base courante (ADR-004).
const (
	// backupFormatVersion est la version du conteneur de sauvegarde
	// (la disposition de l'archive et du manifeste, pas le schéma).
	backupFormatVersion = 1
	// trustedDatabaseBytes : taille décompressée toujours acceptée.
	trustedDatabaseBytes int64 = 512 << 20 // 512 Mio
	// maxCompressionRatio borne les bases plus grosses. Les pièces jointes ne
	// se compressent presque pas et le texte autour de 10:1 ; une bombe zip
	// approche 1000:1.
	maxCompressionRatio = 100
	// maxManifestBytes borne la lecture du manifeste en mémoire.
	maxManifestBytes int64 = 1 << 20 // 1 Mio
	// maxArchiveEntries borne le nombre d'entrées de l'archive.
	maxArchiveEntries = 64
)

// maxDatabaseBytes borne la base décompressée d'une archive. Une limite fixe
// rendrait irrécupérable la sauvegarde d'un carnet riche en pièces jointes,
// créée sans erreur : la borne suit donc la taille réelle du fichier, jamais
// celle qu'une archive piégée déclare dans ses en-têtes.
func maxDatabaseBytes(path string) (int64, error) {
	info, err := os.Stat(path)
	if err != nil {
		return 0, lang.Errorf("size of the backup: %w", err)
	}
	return max(trustedDatabaseBytes, info.Size()*maxCompressionRatio), nil
}

// tablesBackup liste les tables qu'une sauvegarde exploitable doit
// contenir au minimum. Une base à l'intégrité correcte mais au schéma
// étranger est écartée avant toute restauration.
var tablesBackup = []string{
	"folders", "notes", "tags", "note_tags", "settings", "notes_fts",
}

// localSettings appartiennent à l'ordinateur, pas aux notes : une restauration
// garde ceux qui sont en place.
//   - markdownExportDir : restauré, il laisserait une sauvegarde piégée choisir
//     où NoteCore recopie en continu tout ce que l'utilisateur écrit ensuite ;
//   - updateCheck : le refus de contacter GitHub ne doit pas s'annuler seul.
const localSettings = `('markdownExportDir', 'updateCheck')`

// schemaAddedTables décrit les tables introduites par version de schéma.
// Les exiger seulement à partir de leur version laisse les sauvegardes
// plus anciennes restaurables (ADR-006 : `attachments` en schéma 2).
var schemaAddedTables = map[int][]string{
	2: {"attachments"},
	3: {"cards", "review_log"},
	6: {"note_versions"},
	7: {"attachments_fts"},
}

// requiredTables renvoie les tables attendues pour un schéma donné.
func requiredTables(schemaVersion int) []string {
	tables := append([]string{}, tablesBackup...)
	for v := 2; v <= schemaVersion; v++ {
		tables = append(tables, schemaAddedTables[v]...)
	}
	return tables
}

// BackupManifest est le manifeste d'une sauvegarde complète.
type BackupManifest struct {
	Format        string `json:"format"`
	Version       int    `json:"version"`
	SchemaVersion int    `json:"schemaVersion"`
	CreatedAt     string `json:"createdAt"`
	Database      string `json:"database"`
	SHA256        string `json:"sha256"`
	Size          int64  `json:"size"`
	// Notes compte les notes contenues dans la sauvegarde. Présenté dans
	// l'aperçu avant restauration pour confirmer la bonne archive ; vaut 0
	// pour les sauvegardes antérieures à ce champ.
	Notes int `json:"notes"`
}

// CheckRestorable vérifie qu'une sauvegarde validée peut être appliquée
// par l'application courante : une sauvegarde issue d'un schéma PLUS
// RÉCENT est refusée (la restaurer risquerait une perte silencieuse de
// colonnes). Une version courante <= 0 désactive ce contrôle.
func CheckRestorable(manifest *BackupManifest, currentSchemaVersion int) error {
	if manifest == nil {
		return lang.Errorf("backup not validated")
	}
	if currentSchemaVersion > 0 && manifest.SchemaVersion > currentSchemaVersion {
		return lang.Errorf(
			"this backup comes from a newer version (schema %d > %d): update NoteCore before restoring",
			manifest.SchemaVersion, currentSchemaVersion,
		)
	}
	return nil
}

// RestoreBackup valide puis restaure le contenu d'une sauvegarde complète.
// La base courante reste inchangée tant que l'archive n'est pas validée.
//
// currentSchemaVersion est la version de schéma de l'application : une
// sauvegarde issue d'un schéma PLUS RÉCENT est refusée (la restaurer
// risquerait une perte silencieuse de colonnes). Une valeur <= 0
// désactive ce contrôle.
func RestoreBackup(db *sql.DB, currentSchemaVersion int, path string) error {
	manifest, err := ValidateBackup(path)
	if err != nil {
		return err
	}
	if err := CheckRestorable(manifest, currentSchemaVersion); err != nil {
		return err
	}

	// La base extraite est bornée par la taille annoncée au manifeste :
	// ce que la validation a vérifié est exactement ce qui est restauré.
	tmpDB, err := extractDatabase(path, manifest.Size)
	if err != nil {
		return err
	}
	defer os.Remove(tmpDB)

	if err := checkDatabaseFile(tmpDB, manifest.SchemaVersion); err != nil {
		return err
	}
	if _, err := db.Exec(`ATTACH DATABASE ? AS restore_source`, tmpDB); err != nil {
		return lang.Errorf("preparing the restore: %w", err)
	}
	defer db.Exec(`DETACH DATABASE restore_source`)

	// Une sauvegarde de schéma 1 n'a pas de table `attachments` : on ne
	// copie cette table que si la source la contient réellement.
	hasAttachments, err := attachedTableExists(db, "restore_source", "attachments")
	if err != nil {
		return err
	}
	// Dossiers imbriqués (schéma 4, ADR-009) : une sauvegarde plus ancienne n'a
	// pas la colonne parent_id, tous ses dossiers sont à la racine.
	var parentCols int
	if err := db.QueryRow(
		`SELECT COUNT(*) FROM pragma_table_info('folders', 'restore_source') WHERE name = 'parent_id'`,
	).Scan(&parentCols); err != nil {
		return lang.Errorf("inspecting the saved schema: %w", err)
	}
	hasParent := parentCols > 0
	// Couleur des matières (schéma 8).
	var colorCols int
	if err := db.QueryRow(
		`SELECT COUNT(*) FROM pragma_table_info('folders', 'restore_source') WHERE name = 'color'`,
	).Scan(&colorCols); err != nil {
		return lang.Errorf("inspecting the saved schema: %w", err)
	}
	// Corbeille (schéma 5) : une sauvegarde plus ancienne n'a pas la colonne ;
	// ses notes restaurées sont toutes actives, ce qui est le bon défaut.
	var deletedCols int
	if err := db.QueryRow(
		`SELECT COUNT(*) FROM pragma_table_info('notes', 'restore_source') WHERE name = 'deleted_at'`,
	).Scan(&deletedCols); err != nil {
		return lang.Errorf("inspecting the saved schema: %w", err)
	}
	hasDeletedAt := deletedCols > 0
	// Même règle pour les cartes de révision (schéma 3, ADR-007).
	hasCards, err := attachedTableExists(db, "restore_source", "cards")
	if err != nil {
		return err
	}
	hasReviewLog, err := attachedTableExists(db, "restore_source", "review_log")
	if err != nil {
		return err
	}
	// Historique de versions (schéma 6) : une sauvegarde plus ancienne n'en
	// a pas, la restauration se fait alors sans lui.
	hasVersions, err := attachedTableExists(db, "restore_source", "note_versions")
	if err != nil {
		return err
	}
	// Index FTS des pièces jointes (schéma 7) : table dérivée, copiée
	// telle quelle ; une sauvegarde plus ancienne n'en a pas et le
	// démarrage la reconstruit (IndexAttachmentTexts).
	hasAttFTS, err := attachedTableExists(db, "restore_source", "attachments_fts")
	if err != nil {
		return err
	}

	tx, err := db.Begin()
	if err != nil {
		return lang.Errorf("beginning the restore: %w", err)
	}
	rollback := func(cause error) error {
		_ = tx.Rollback()
		return cause
	}

	// Colonnes explicites : la restauration reste correcte même si un
	// futur schéma ajoute des colonnes positionnées autrement.
	// L'historique et les cartes passent avant les notes : ils en dépendent.
	statements := []string{
		`DELETE FROM review_log`,
		`DELETE FROM cards`,
		`DELETE FROM note_versions`,
		`DELETE FROM attachments_fts`,
		`DELETE FROM note_tags`,
		`DELETE FROM tags`,
		`DELETE FROM notes_fts`,
	}
	if hasAttachments {
		statements = append(statements, `DELETE FROM attachments`)
	}
	statements = append(statements,
		`DELETE FROM notes`,
		`DELETE FROM folders`,
		`DELETE FROM settings WHERE key NOT IN `+localSettings,
		`INSERT INTO folders(id, name, created_at, updated_at)
			SELECT id, name, created_at, updated_at FROM restore_source.folders`,
	)
	if hasDeletedAt {
		statements = append(statements,
			`INSERT INTO notes(id, title, content, folder_id, is_pinned, tags_text, created_at, updated_at, deleted_at)
				SELECT id, title, content, folder_id, is_pinned, tags_text, created_at, updated_at, deleted_at FROM restore_source.notes`,
		)
	} else {
		statements = append(statements,
			`INSERT INTO notes(id, title, content, folder_id, is_pinned, tags_text, created_at, updated_at)
				SELECT id, title, content, folder_id, is_pinned, tags_text, created_at, updated_at FROM restore_source.notes`,
		)
	}
	if hasAttachments {
		statements = append(statements,
			`INSERT INTO attachments(id, note_id, filename, mime, size, data, created_at)
				SELECT id, note_id, filename, mime, size, data, created_at FROM restore_source.attachments`,
		)
	}
	if hasParent {
		// Les parents sont rattachés APRÈS l'insertion de tous les dossiers : un
		// enfant peut précéder son parent dans la table, et la clé étrangère
		// refuserait de l'insérer avant.
		statements = append(statements,
			`UPDATE folders SET parent_id = (SELECT s.parent_id FROM restore_source.folders s WHERE s.id = folders.id)`,
		)
	}
	if colorCols > 0 {
		statements = append(statements,
			`UPDATE folders SET color = (SELECT s.color FROM restore_source.folders s WHERE s.id = folders.id)`,
		)
	}
	// Une sauvegarde plus ancienne n'a pas de couleurs : elles sont attribuées.
	statements = append(statements, storage.ColorRootFolders)
	if hasCards {
		statements = append(statements,
			`INSERT INTO cards(id, note_id, key, kind, front, back, due, stability, difficulty,
			                   scheduled_days, reps, lapses, state, last_review, remaining_steps, orphaned_at, created_at)
				SELECT id, note_id, key, kind, front, back, due, stability, difficulty,
				       scheduled_days, reps, lapses, state, last_review, remaining_steps, orphaned_at, created_at
				  FROM restore_source.cards`,
		)
		if hasReviewLog {
			statements = append(statements,
				`INSERT INTO review_log(id, card_id, rating, reviewed_at, state, before)
					SELECT id, card_id, rating, reviewed_at, state, before FROM restore_source.review_log`,
			)
		}
	}
	if hasAttFTS {
		// Dans l'ordre : le rang d'une ligne est le numéro de page d'un PDF.
		statements = append(statements,
			`INSERT INTO attachments_fts(filename, content, note_id, attachment_id)
				SELECT filename, content, note_id, attachment_id FROM restore_source.attachments_fts ORDER BY rowid`,
		)
	}
	if hasVersions {
		statements = append(statements,
			`INSERT INTO note_versions(id, note_id, title, content, created_at)
				SELECT id, note_id, title, content, created_at FROM restore_source.note_versions`,
		)
	}
	statements = append(statements,
		`INSERT INTO tags(id, name) SELECT id, name FROM restore_source.tags`,
		`INSERT INTO note_tags(note_id, tag_id) SELECT note_id, tag_id FROM restore_source.note_tags`,
		`INSERT INTO settings(key, value)
			SELECT key, value FROM restore_source.settings WHERE key NOT IN `+localSettings,
		`INSERT INTO notes_fts(title, content, tags_text, note_id)
			SELECT title, content, tags_text, id FROM notes`,
	)
	for _, statement := range statements {
		if _, err := tx.Exec(statement); err != nil {
			return rollback(lang.Errorf("restore: %w", err))
		}
	}
	// Une sauvegarde piégée ou corrompue ne doit pas introduire une arborescence
	// de dossiers invalide (boucle, dossier parent de lui-même, profondeur
	// absurde) : le reste de l'application la parcourt. On refuse toute la
	// restauration plutôt que de « réparer » en silence.
	if hasParent {
		if err := checkFolderTree(tx); err != nil {
			return rollback(err)
		}
	}
	if err := tx.Commit(); err != nil {
		return lang.Errorf("final check of the restore: %w", err)
	}
	return nil
}

// extractDatabase extrait la base de l'archive dans un fichier temporaire
// en 0600. La lecture est bornée par maxDatabaseBytes et la taille écrite
// doit correspondre à expectedSize (> 0) : on ne fait pas confiance au
// seul manifeste, on vérifie l'octet écrit.
func extractDatabase(path string, expectedSize int64) (string, error) {
	zr, err := zip.OpenReader(path)
	if err != nil {
		return "", lang.Errorf("opening the backup: %w", err)
	}
	defer zr.Close()
	for _, entry := range zr.File {
		if entry.Name != "notecore.db" {
			continue
		}
		limit, err := maxDatabaseBytes(path)
		if err != nil {
			return "", err
		}
		if entry.UncompressedSize64 > uint64(limit) {
			return "", lang.Errorf("saved database too large (%d bytes)", entry.UncompressedSize64)
		}
		tmp, err := os.CreateTemp("", "notecore-restore-*.db")
		if err != nil {
			return "", lang.Errorf("temporary file for the restore: %w", err)
		}
		reader, err := entry.Open()
		var written int64
		if err == nil {
			written, err = io.Copy(tmp, io.LimitReader(reader, limit+1))
			reader.Close()
		}
		switch {
		case err == nil && written > limit:
			err = lang.Errorf("extracted database too large (%d bytes)", written)
		case err == nil && expectedSize > 0 && written != expectedSize:
			err = lang.Errorf("extracted size differs: %d bytes read, %d announced", written, expectedSize)
		}
		closeErr := tmp.Close()
		if err != nil {
			os.Remove(tmp.Name())
			return "", lang.Errorf("extracting the database: %w", err)
		}
		if closeErr != nil {
			os.Remove(tmp.Name())
			return "", lang.Errorf("closing the temporary database: %w", closeErr)
		}
		return tmp.Name(), nil
	}
	return "", lang.Errorf("incomplete archive: the database is missing")
}

// openReadOnly ouvre un fichier de base sans pouvoir le modifier. Le chemin est
// lu comme une URI : « # », « ? » et « % » y ont un sens et sont échappés.
func openReadOnly(path string) (*sql.DB, error) {
	escaped := strings.NewReplacer("%", "%25", "#", "%23", "?", "%3F").Replace(path)
	return sql.Open("sqlite", "file:"+escaped+"?mode=ro")
}

// checkDatabaseFile ouvre la base restaurée en lecture seule et vérifie
// son intégrité ainsi que la présence des tables attendues pour le
// schéma annoncé par le manifeste.
func checkDatabaseFile(path string, schemaVersion int) error {
	db, err := openReadOnly(path)
	if err != nil {
		return lang.Errorf("opening the saved database: %w", err)
	}
	defer db.Close()
	var result string
	if err := db.QueryRow(`PRAGMA integrity_check`).Scan(&result); err != nil {
		return lang.Errorf("checking the saved database: %w", err)
	}
	if result != "ok" {
		return lang.Errorf("invalid saved database: %s", result)
	}
	for _, table := range requiredTables(schemaVersion) {
		exists, err := tableExists(db, table)
		if err != nil {
			return err
		}
		if !exists {
			return lang.Errorf("incompatible backup: table “%s” is missing", table)
		}
	}
	return nil
}

// countNotes compte les notes d'une copie de base, pour le manifeste et
// l'aperçu de restauration. La copie existe déjà : lecture en mode seul.
func countNotes(path string) (int, error) {
	db, err := openReadOnly(path)
	if err != nil {
		return 0, lang.Errorf("opening the copy: %w", err)
	}
	defer db.Close()
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM notes`).Scan(&count); err != nil {
		return 0, lang.Errorf("counting the notes: %w", err)
	}
	return count, nil
}

func tableExists(db *sql.DB, name string) (bool, error) {
	var found int
	err := db.QueryRow(
		`SELECT COUNT(*) FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?`, name,
	).Scan(&found)
	if err != nil {
		return false, lang.Errorf("inspecting the saved schema: %w", err)
	}
	return found > 0, nil
}

// attachedTableExists teste la présence d'une table dans une base
// attachée (`schema.sqlite_master`).
func attachedTableExists(db *sql.DB, schema, name string) (bool, error) {
	var found int
	err := db.QueryRow(
		`SELECT COUNT(*) FROM `+schema+`.sqlite_master WHERE type IN ('table', 'view') AND name = ?`,
		name,
	).Scan(&found)
	if err != nil {
		return false, lang.Errorf("inspecting the saved schema: %w", err)
	}
	return found > 0, nil
}

// CreateBackup produit une sauvegarde zip cohérente à destination dest.
func CreateBackup(db *sql.DB, schemaVersion int, dest string) error {
	tmpDB := dest + ".vacuum.tmp"

	// 1. Copie cohérente par le moteur lui-même. Il refuse d'écrire sur un
	// fichier existant : le reste d'une sauvegarde interrompue est retiré.
	_ = os.Remove(tmpDB)
	defer os.Remove(tmpDB)
	if _, err := db.Exec("VACUUM INTO ?", tmpDB); err != nil {
		return lang.Errorf("copying the database: %w", err)
	}
	// La copie contient toutes les notes : elle ne doit être lisible que
	// par l'utilisateur, quel que soit l'umask.
	if err := os.Chmod(tmpDB, 0o600); err != nil {
		return lang.Errorf("permissions of the copy: %w", err)
	}

	sha, size, err := checksumFile(tmpDB)
	if err != nil {
		return err
	}
	noteCount, err := countNotes(tmpDB)
	if err != nil {
		return err
	}
	manifest := BackupManifest{
		Format:        FormatBackup,
		Version:       backupFormatVersion,
		SchemaVersion: schemaVersion,
		CreatedAt:     time.Now().UTC().Format(time.RFC3339),
		Database:      "notecore.db",
		SHA256:        sha,
		Size:          size,
		Notes:         noteCount,
	}
	manifestRaw, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return lang.Errorf("manifest: %w", err)
	}

	// 2. ZIP -> .tmp dans le MÊME répertoire, puis renommage atomique.
	tmpZip := dest + ".tmp"
	if err := writeZip(tmpZip, tmpDB, manifestRaw); err != nil {
		os.Remove(tmpZip)
		return err
	}
	// 3. Relecture par le chemin exact de la restauration, avant de remplacer
	// une sauvegarde précédente : « créée » doit vouloir dire « restaurable ».
	if _, err := ValidateBackup(tmpZip); err != nil {
		os.Remove(tmpZip)
		return lang.Errorf("the backup cannot be used when read back: %w", err)
	}
	if err := os.Rename(tmpZip, dest); err != nil {
		os.Remove(tmpZip)
		return lang.Errorf("installing the backup: %w", err)
	}
	// Le fichier renommé remplace un éventuel prédécesseur aux
	// permissions plus larges.
	if err := os.Chmod(dest, 0o600); err != nil {
		return lang.Errorf("permissions of the backup: %w", err)
	}
	syncDir(filepath.Dir(dest))
	return nil
}

// writeZip écrit la base d'abord, le manifeste en dernier, en 0600, et
// force l'écriture sur le disque avant de rendre la main.
func writeZip(tmpZip, tmpDB string, manifestRaw []byte) error {
	out, err := os.OpenFile(tmpZip, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return lang.Errorf("creating the temporary file: %w", err)
	}

	zw := zip.NewWriter(out)

	dbEntry, err := zw.Create("notecore.db")
	if err != nil {
		out.Close()
		return lang.Errorf("database entry: %w", err)
	}
	src, err := os.Open(tmpDB)
	if err != nil {
		out.Close()
		return lang.Errorf("reading the copy: %w", err)
	}
	if _, err := io.Copy(dbEntry, src); err != nil {
		src.Close()
		out.Close()
		return lang.Errorf("database copy: %w", err)
	}
	src.Close()

	manifestEntry, err := zw.Create("manifest.json")
	if err != nil {
		out.Close()
		return lang.Errorf("manifest entry: %w", err)
	}
	if _, err := manifestEntry.Write(manifestRaw); err != nil {
		out.Close()
		return lang.Errorf("writing the manifest: %w", err)
	}

	if err := zw.Close(); err != nil {
		out.Close()
		return lang.Errorf("closing the zip: %w", err)
	}
	if err := out.Sync(); err != nil {
		out.Close()
		return lang.Errorf("syncing the backup: %w", err)
	}
	if err := out.Close(); err != nil {
		return lang.Errorf("closing the file: %w", err)
	}
	return nil
}

// syncDir force l'écriture des métadonnées du répertoire (durabilité du
// renommage). Sans garantie : Windows refuse cette opération sur un dossier,
// et la sauvegarde est de toute façon déjà complète et en place.
func syncDir(dir string) {
	d, err := os.Open(dir)
	if err != nil {
		return
	}
	defer d.Close()
	_ = d.Sync()
}

// checksumFile calcule l'empreinte et la taille d'un fichier.
func checksumFile(path string) (string, int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", 0, lang.Errorf("reading: %w", err)
	}
	defer f.Close()

	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return "", 0, fmt.Errorf("hash: %w", err)
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}

// ValidateBackup ouvre une archive et évalue son manifeste + empreinte.
// Toute incohérence (version inconnue, schéma absent, empreinte ou taille
// divergentes) est refusée : le fichier ne sera jamais appliqué.
func ValidateBackup(path string) (*BackupManifest, error) {
	zr, err := zip.OpenReader(path)
	if err != nil {
		return nil, lang.Errorf("unreadable archive: %w", err)
	}
	defer zr.Close()

	if len(zr.File) > maxArchiveEntries {
		return nil, lang.Errorf("suspicious archive: %d entries", len(zr.File))
	}

	var dbEntry, manifestEntry *zip.File
	for _, entry := range zr.File {
		switch entry.Name {
		case "notecore.db":
			dbEntry = entry
		case "manifest.json":
			manifestEntry = entry
		}
	}
	if dbEntry == nil {
		return nil, lang.Errorf("incomplete archive: the database is missing")
	}
	if manifestEntry == nil {
		return nil, lang.Errorf("incomplete archive: the manifest is missing")
	}
	limit, err := maxDatabaseBytes(path)
	if err != nil {
		return nil, err
	}
	if dbEntry.UncompressedSize64 > uint64(limit) {
		return nil, lang.Errorf("backup too large (%d bytes)", dbEntry.UncompressedSize64)
	}
	if manifestEntry.UncompressedSize64 > uint64(maxManifestBytes) {
		return nil, lang.Errorf("manifest abnormally large")
	}

	manifestRaw, err := readZipEntry(manifestEntry, maxManifestBytes)
	if err != nil {
		return nil, lang.Errorf("unreadable manifest: %w", err)
	}
	var manifest BackupManifest
	if err := json.Unmarshal(manifestRaw, &manifest); err != nil {
		return nil, lang.Errorf("invalid manifest: %w", err)
	}
	if manifest.Format != FormatBackup {
		return nil, lang.Errorf("unknown format %q (expected %s)", manifest.Format, FormatBackup)
	}
	if manifest.Version <= 0 || manifest.Version > backupFormatVersion {
		return nil, lang.Errorf("unsupported backup version: %d", manifest.Version)
	}
	if manifest.SchemaVersion <= 0 {
		return nil, lang.Errorf("invalid manifest: schema version missing")
	}
	if manifest.SHA256 == "" {
		return nil, lang.Errorf("invalid manifest: checksum missing")
	}
	if manifest.Size <= 0 {
		return nil, lang.Errorf("invalid manifest: size missing")
	}
	if manifest.Size > limit {
		return nil, lang.Errorf("backup too large (%d bytes)", manifest.Size)
	}

	sha, size, err := checksumZipEntry(dbEntry, limit)
	if err != nil {
		return nil, err
	}
	if size != manifest.Size {
		return nil, lang.Errorf("size differs: %d bytes read, %d announced", size, manifest.Size)
	}
	if manifest.SHA256 != sha {
		return nil, lang.Errorf("checksum differs: the backup is corrupted")
	}
	return &manifest, nil
}

// readZipEntry lit un fichier du zip en mémoire, borné par limit.
func readZipEntry(entry *zip.File, limit int64) ([]byte, error) {
	rc, err := entry.Open()
	if err != nil {
		return nil, err
	}
	defer rc.Close()
	data, err := io.ReadAll(io.LimitReader(rc, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, lang.Errorf("entry %q too large", entry.Name)
	}
	return data, nil
}

// checksumZipEntry empreinte + taille d'un fichier du zip, sans
// décompression complète en mémoire de la base si elle est énorme.
// La lecture est bornée par limit : au-delà, l'archive est refusée.
func checksumZipEntry(entry *zip.File, limit int64) (string, int64, error) {
	rc, err := entry.Open()
	if err != nil {
		return "", 0, lang.Errorf("reading the database: %w", err)
	}
	defer rc.Close()

	h := sha256.New()
	n, err := io.Copy(h, io.LimitReader(rc, limit+1))
	if err != nil {
		return "", 0, lang.Errorf("hashing the database: %w", err)
	}
	if n > limit {
		return "", 0, lang.Errorf("saved database too large (%d bytes)", n)
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}

// maxRestoredDepth : même borne que l'application (notes.MaxFolderDepth), avec
// une marge pour qu'un contrôle ne soit jamais plus strict que l'écriture.
const maxRestoredDepth = 12

// checkFolderTree vérifie que les dossiers restaurés forment une forêt : aucun
// dossier n'est son propre ancêtre, aucun n'est trop profond.
func checkFolderTree(tx *sql.Tx) error {
	var bad int
	err := tx.QueryRow(`
		WITH RECURSIVE chain(start, cur, depth) AS (
			SELECT id, parent_id, 1 FROM folders WHERE parent_id IS NOT NULL
			UNION ALL
			SELECT chain.start, f.parent_id, chain.depth + 1
			  FROM chain JOIN folders f ON f.id = chain.cur
			 WHERE f.parent_id IS NOT NULL AND chain.depth <= ?
		)
		SELECT COUNT(*) FROM chain WHERE cur = start OR depth > ?`,
		maxRestoredDepth, maxRestoredDepth).Scan(&bad)
	if err != nil {
		return lang.Errorf("checking the restored folders: %w", err)
	}
	if bad > 0 {
		return lang.Errorf("backup refused: the folder tree is invalid (loop or excessive depth)")
	}
	return nil
}
