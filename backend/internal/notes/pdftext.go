package notes

import (
	"context"
	"strings"

	"notecore/backend/internal/lang"
)

// Texte des PDF. L'interface le lit, avec le pdf.js qui les affiche déjà, et le
// rend ici page par page : aucun second lecteur de PDF à maintenir en Go. Un
// PDF sans ligne dans l'index n'a pas encore été lu, d'où qu'il vienne (ajout,
// import, sauvegarde restaurée, version précédente de l'application).

// pageBreak sépare les pages dans le texte enregistré.
const pageBreak = "\f"

// maxPDFTextBytes borne le texte gardé pour un PDF : plus de mille pages denses.
const maxPDFTextBytes = 4 << 20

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
	text := cleanText([]byte(strings.Join(pages, pageBreak)), maxPDFTextBytes)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return lang.Errorf("indexing the attachment: %w", err)
	}
	defer tx.Rollback()
	if err := unindexAttachmentInTx(ctx, tx, id); err != nil {
		return lang.Errorf("indexing the attachment: %w", err)
	}
	// Supprimé pendant la lecture : la requête n'insère alors rien.
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO attachments_fts(filename, content, note_id, attachment_id)
		SELECT filename, ?, note_id, id FROM attachments WHERE id = ?`, text, id); err != nil {
		return lang.Errorf("indexing the attachment: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return lang.Errorf("indexing the attachment: %w", err)
	}
	return nil
}

// PDFPage rend la page qui répond le mieux à la recherche : celle qui porte le
// plus de mots cherchés différents, la première à égalité. 0 : aucune, par
// exemple quand seul le nom du fichier correspond.
func (s *Service) PDFPage(ctx context.Context, id, query string) (int, error) {
	inUse, err := s.tagsInUse(ctx)
	if err != nil {
		return 0, err
	}
	match, err := ftsExpr(parseSearchQuery(query, inUse).text)
	if err != nil || match == "" {
		return 0, err
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT highlight(attachments_fts, 1, char(2), char(3))
		  FROM attachments_fts
		 WHERE attachments_fts MATCH ? AND attachment_id = ?`, match, id)
	if err != nil {
		return 0, lang.Errorf("search: %w", err)
	}
	defer rows.Close()
	best, page := 0, 0
	if rows.Next() {
		var text string
		if err := rows.Scan(&text); err != nil {
			return 0, lang.Errorf("search: %w", err)
		}
		for i, content := range strings.Split(text, pageBreak) {
			words := map[string]bool{}
			for _, part := range strings.Split(content, "\x02")[1:] {
				word, _, _ := strings.Cut(part, "\x03")
				words[plain(word)] = true
			}
			if len(words) > best {
				best, page = len(words), i+1
			}
		}
	}
	return page, rows.Err()
}
