package notes

import (
	"context"

	"notecore/backend/internal/lang"
)

// Texte des PDF. L'interface le lit, avec le pdf.js qui les affiche déjà, et le
// rend ici page par page : aucun second lecteur de PDF à maintenir en Go. Un
// PDF sans ligne dans l'index n'a pas encore été lu, d'où qu'il vienne (ajout,
// import, sauvegarde restaurée, version précédente de l'application).

//
// L'index a une ligne par page, dans l'ordre, même pour une page vide : leur
// rang donne le numéro. Une seule ligne par livre bloquerait la recherche :
// SQLite met des secondes à tirer un extrait d'un texte de plusieurs Mo.

// maxPageBytes borne le texte gardé d'une page ; une page dense en fait 5 000.
const maxPageBytes = 100_000

// UnreadPDFs rend les PDF dont le texte n'est pas encore dans l'index, les plus
// petits d'abord.
func (s *Service) UnreadPDFs(ctx context.Context) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id FROM attachments
		 WHERE (lower(mime) = 'application/pdf' OR lower(filename) LIKE '%.pdf')
		   AND id NOT IN (SELECT attachment_id FROM attachments_fts)
		 ORDER BY size`)
	if err != nil {
		return nil, lang.Errorf("reading attachments: %w", err)
	}
	defer rows.Close()
	ids := []string{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, lang.Errorf("reading the attachment: %w", err)
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// SavePDFText enregistre le texte des pages d'un PDF. Un PDF sans texte (pages
// numérisées, mot de passe) est enregistré aussi : son nom devient cherchable,
// et il n'est pas relu à chaque démarrage.
func (s *Service) SavePDFText(ctx context.Context, id string, pages []string) error {
	if len(pages) == 0 {
		pages = []string{""}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return lang.Errorf("indexing the attachment: %w", err)
	}
	defer tx.Rollback()
	if err := unindexAttachmentInTx(ctx, tx, id); err != nil {
		return lang.Errorf("indexing the attachment: %w", err)
	}
	for _, page := range pages {
		// Supprimé pendant la lecture : la requête n'insère alors rien.
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO attachments_fts(filename, content, note_id, attachment_id)
			SELECT filename, ?, note_id, id FROM attachments WHERE id = ?`, cleanText([]byte(page), maxPageBytes), id); err != nil {
			return lang.Errorf("indexing the attachment: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return lang.Errorf("indexing the attachment: %w", err)
	}
	return nil
}

// PDFPage rend la page d'un PDF que la recherche montre : la mieux classée, la
// première à égalité. 0 : aucune ne répond.
func (s *Service) PDFPage(ctx context.Context, id, query string) (int, error) {
	inUse, err := s.tagsInUse(ctx)
	if err != nil {
		return 0, err
	}
	match, err := ftsExpr(parseSearchQuery(query, inUse).text)
	if err != nil || match == "" {
		return 0, err
	}
	var page int
	err = s.db.QueryRowContext(ctx, `
		SELECT count(*) FROM attachments_fts
		 WHERE attachment_id = ?1 AND rowid <= (
			SELECT rowid FROM attachments_fts
			 WHERE attachments_fts MATCH ?2 AND attachment_id = ?1
			 ORDER BY rank, rowid LIMIT 1)`, id, match).Scan(&page)
	if err != nil {
		return 0, lang.Errorf("search: %w", err)
	}
	return page, nil
}
