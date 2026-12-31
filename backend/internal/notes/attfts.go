package notes

import (
	"context"
	"database/sql"
	"slices"
	"strings"
	"unicode/utf8"

	"notecore/backend/internal/lang"
)

// Index FTS des pièces jointes texte (schéma 7) : le contenu des
// fichiers texte devient cherchable comme celui des notes, et celui des
// PDF une fois lu par l'interface (pdftext.go). Les autres binaires
// (images, archives) n'y entrent jamais : on ne devine pas leur texte.

// maxIndexedAttachmentBytes borne le texte indexé par pièce jointe :
// au-delà, le fichier reste attaché et visible, simplement non cherchable.
const maxIndexedAttachmentBytes = 512 << 10 // 512 Kio

// maxIndexedTextBytes borne le texte stocké dans l'index.
const maxIndexedTextBytes = 200_000

// attachmentTextExtensions : extensions indexées même quand le type MIME
// est générique (application/octet-stream) ou absent.
var attachmentTextExtensions = map[string]bool{
	".txt": true, ".md": true, ".markdown": true, ".csv": true,
	".json": true, ".log": true, ".xml": true, ".yaml": true, ".yml": true,
}

// indexableAttachment dit si le contenu peut entrer dans l'index FTS.
func indexableAttachment(mime, filename string, size int64) bool {
	if size <= 0 || size > maxIndexedAttachmentBytes {
		return false
	}
	if strings.HasPrefix(strings.ToLower(mime), "text/") {
		return true
	}
	for ext := range attachmentTextExtensions {
		if strings.HasSuffix(strings.ToLower(filename), ext) {
			return true
		}
	}
	return false
}

// cleanText rend un texte indexable : UTF-8 tolérant, sans octet NUL
// (certaines bases de données et FTS5 n'aiment pas), d'au plus max octets.
func cleanText(data []byte, max int) string {
	clean := strings.Map(func(r rune) rune {
		if r == 0 || !utf8.ValidRune(r) {
			return -1
		}
		return r
	}, strings.ToValidUTF8(string(data), "\uFFFD"))
	if len(clean) > max {
		clean = strings.ToValidUTF8(clean[:max], "") // une lettre coupée en deux
	}
	return clean
}

// indexAttachmentInTx écrit la pièce jointe dans l'index FTS, dans la
// transaction de son enregistrement : index et donnée restent cohérents.
func indexAttachmentInTx(ctx context.Context, tx *sql.Tx, a Attachment, data []byte) error {
	if !indexableAttachment(a.Mime, a.Filename, a.Size) {
		return nil
	}
	text := cleanText(data, maxIndexedTextBytes)
	if strings.TrimSpace(text) == "" {
		return nil
	}
	_, err := tx.ExecContext(ctx, `
		INSERT INTO attachments_fts(filename, content, note_id, attachment_id)
		VALUES (?, ?, ?, ?)`, a.Filename, text, a.NoteID, a.ID)
	return err
}

// unindexAttachmentInTx retire une pièce jointe de l'index.
func unindexAttachmentInTx(ctx context.Context, tx *sql.Tx, attachmentID string) error {
	_, err := tx.ExecContext(ctx,
		`DELETE FROM attachments_fts WHERE attachment_id = ?`, attachmentID)
	return err
}

// unindexNoteAttachmentsInTx retire de l'index toutes les pièces jointes
// des notes matchant la clause WHERE fournie (ex. corbeille, purge).
func unindexNoteAttachmentsInTx(ctx context.Context, tx *sql.Tx, where string, args ...any) error {
	_, err := tx.ExecContext(ctx,
		`DELETE FROM attachments_fts WHERE note_id IN (`+where+`)`, args...)
	return err
}

// IndexAttachmentTexts indexe les pièces jointes texte existantes qui
// ne le sont pas encore : appelé à chaque démarrage (migration v7),
// idempotent. Les octets ne sont lus que pour elles : une base pleine
// d'images ne ralentit pas l'ouverture.
func (s *Service) IndexAttachmentTexts(ctx context.Context) error {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, note_id, filename, mime, size
		  FROM attachments
		 WHERE id NOT IN (SELECT attachment_id FROM attachments_fts)`)
	if err != nil {
		return err
	}
	defer rows.Close()
	var pending []Attachment
	for rows.Next() {
		var a Attachment
		if err := rows.Scan(&a.ID, &a.NoteID, &a.Filename, &a.Mime, &a.Size); err != nil {
			return err
		}
		if indexableAttachment(a.Mime, a.Filename, a.Size) {
			pending = append(pending, a)
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, a := range pending {
		if err := s.indexStoredAttachment(ctx, a); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) indexStoredAttachment(ctx context.Context, a Attachment) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var data []byte
	if err := tx.QueryRowContext(ctx, `SELECT data FROM attachments WHERE id = ?`, a.ID).Scan(&data); err != nil {
		return err
	}
	if err := indexAttachmentInTx(ctx, tx, a, data); err != nil {
		return err
	}
	return tx.Commit()
}

// searchAttachmentText cherche dans l'index des pièces jointes et rend le
// meilleur passage de chaque note (NoteID), avec la pièce jointe identifiée :
// l'interface peut ouvrir directement l'aperçu. `filters` porte sur la note,
// comme dans SearchNotes.
func (s *Service) searchAttachmentText(ctx context.Context, match, filters string, args []any) ([]SearchResult, error) {
	best, err := s.bestAttachmentRows(ctx, match, filters, args)
	if err != nil || len(best) == 0 {
		return nil, err
	}
	// Les extraits coûtent cher : pour ces lignes seulement. Le « + » fait lire
	// l'index une fois pour toutes, au lieu d'une fois par ligne.
	args = []any{match}
	for _, rowid := range best {
		args = append(args, rowid)
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT attachments_fts.rowid, notes.id, notes.title,
		       a.filename,
		       snippet(attachments_fts, 1, char(2), char(3), '…', 12),
		       notes.updated_at,
		       a.id
		  FROM attachments_fts
		  JOIN attachments a ON a.id = attachments_fts.attachment_id
		  JOIN notes ON notes.id = a.note_id
		 WHERE attachments_fts MATCH ? AND +attachments_fts.rowid IN (`+placeholders(len(best))+`)`,
		args...)
	if err != nil {
		return nil, lang.Errorf("searching attachments: %w", err)
	}
	defer rows.Close()

	out := make([]SearchResult, len(best))
	for rows.Next() {
		var rowid int64
		r := SearchResult{Kind: "attachment"}
		if err := rows.Scan(&rowid, &r.NoteID, &r.Title, &r.AttachmentName, &r.Excerpt, &r.UpdatedAt, &r.AttachmentID); err != nil {
			return nil, lang.Errorf("scanning the attachment search: %w", err)
		}
		out[slices.Index(best, rowid)] = r
	}
	return out, rows.Err()
}

// bestAttachmentRows rend la ligne la mieux classée de chaque note, vingt au
// plus. Un PDF a une ligne par page : sans cela, un seul livre prendrait tout.
func (s *Service) bestAttachmentRows(ctx context.Context, match, filters string, args []any) ([]int64, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT attachments_fts.rowid, notes.id
		  FROM attachments_fts
		  JOIN attachments a ON a.id = attachments_fts.attachment_id
		  JOIN notes ON notes.id = a.note_id
		 WHERE attachments_fts MATCH ? AND notes.deleted_at IS NULL`+filters+`
		 ORDER BY attachments_fts.rank, attachments_fts.rowid`,
		append([]any{match}, args...)...)
	if err != nil {
		return nil, lang.Errorf("searching attachments: %w", err)
	}
	defer rows.Close()
	var best []int64
	seen := map[string]bool{}
	for rows.Next() && len(best) < 20 {
		var rowid int64
		var note string
		if err := rows.Scan(&rowid, &note); err != nil {
			return nil, lang.Errorf("scanning the attachment search: %w", err)
		}
		if !seen[note] {
			seen[note] = true
			best = append(best, rowid)
		}
	}
	return best, rows.Err()
}
