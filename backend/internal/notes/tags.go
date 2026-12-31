package notes

import (
	"context"
	"database/sql"
	"strings"

	"notecore/backend/internal/lang"
)

// RenameTag change le nom d'une étiquette dans toutes les notes. Si le nouveau
// nom existe déjà, les deux étiquettes n'en font plus qu'une.
func (s *Service) RenameTag(ctx context.Context, from, to string) error {
	if to = strings.TrimSpace(to); to == "" {
		return lang.Errorf("empty tag name")
	}
	return s.replaceTag(ctx, from, to)
}

// DeleteTag retire une étiquette de toutes les notes. Les notes restent.
func (s *Service) DeleteTag(ctx context.Context, name string) error {
	return s.replaceTag(ctx, name, "")
}

// replaceTag met `to` à la place de `from`, sans distinguer les majuscules ;
// "" la retire. Tout ou rien. Les notes de la corbeille suivent : restaurées,
// elles ramèneraient l'ancien nom. La date d'une note ne change pas : c'est du
// rangement, pas une modification de son contenu.
func (s *Service) replaceTag(ctx context.Context, from, to string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return lang.Errorf("changing the tag: %w", err)
	}
	defer tx.Rollback()

	rows, err := tx.QueryContext(ctx, `SELECT `+noteColumns+` FROM notes WHERE tags_text <> ''`)
	if err != nil {
		return lang.Errorf("reading the notes: %w", err)
	}
	tagged, err := collectNotes(rows)
	rows.Close()
	if err != nil {
		return err
	}

	// La table ignore les majuscules : sans cela, « SQL » renommée en « sql » y
	// garderait son ancien nom.
	if to != "" {
		if _, err := tx.ExecContext(ctx, `UPDATE tags SET name = ? WHERE name = ?`, to, to); err != nil {
			return lang.Errorf("changing the tag: %w", err)
		}
	}
	found := false
	for _, n := range tagged {
		tags, changed := swapTag(n.Tags, from, to)
		if !changed {
			continue
		}
		found = true
		if err := saveTags(ctx, tx, n, tags); err != nil {
			return err
		}
	}
	if !found {
		return lang.Errorf("tag %q not found", from)
	}
	if _, err := tx.ExecContext(ctx,
		`DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM note_tags)`); err != nil {
		return lang.Errorf("cleaning the tags: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return lang.Errorf("changing the tag: %w", err)
	}
	return nil
}

// swapTag garde la place de l'étiquette dans la note, et n'y laisse pas de doublon.
func swapTag(tags []string, from, to string) ([]string, bool) {
	from = strings.ToLower(strings.TrimSpace(from))
	out := make([]string, 0, len(tags))
	changed := false
	for _, t := range tags {
		if strings.ToLower(t) == from {
			t, changed = to, true
		}
		out = append(out, t)
	}
	return cleanTags(out), changed
}

func saveTags(ctx context.Context, tx *sql.Tx, n Note, tags []string) error {
	if _, err := tx.ExecContext(ctx,
		`UPDATE notes SET tags_text = ? WHERE id = ?`, strings.Join(tags, tagSeparator), n.ID); err != nil {
		return lang.Errorf("updating the note: %w", err)
	}
	if err := syncNoteTags(ctx, tx, n.ID, tags); err != nil {
		return err
	}
	if n.DeletedAt != nil {
		return nil // une note de la corbeille n'est pas dans l'index
	}
	return reindexInTx(ctx, tx, n.ID)
}
