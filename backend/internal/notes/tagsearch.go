package notes

import (
	"context"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"notecore/backend/internal/lang"
)

// tagsInUse rend les étiquettes des notes hors corbeille, telles qu'écrites.
func (s *Service) tagsInUse(ctx context.Context) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT DISTINCT tags.name
		  FROM tags
		  JOIN note_tags ON note_tags.tag_id = tags.id
		  JOIN notes ON notes.id = note_tags.note_id
		 WHERE notes.deleted_at IS NULL`)
	if err != nil {
		return nil, lang.Errorf("search: %w", err)
	}
	defer rows.Close()
	var names []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, lang.Errorf("search: %w", err)
		}
		names = append(names, name)
	}
	return names, rows.Err()
}

// plain retire les accents et les majuscules, comme l'index de recherche.
func plain(text string) string {
	var b strings.Builder
	for _, r := range norm.NFD.String(text) {
		if !unicode.Is(unicode.Mn, r) {
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}

// findTag lit une étiquette au début de `words` et rend ses écritures en base,
// avec le nombre de mots lus. Une étiquette peut avoir plusieurs mots : la plus
// longue l'emporte, donc « cell biology » avant « cell ». Aucune ne porte ce
// nom et `begins` : celles qui commencent ainsi, car on tape peut-être encore.
func findTag(words, inUse []string, begins bool) (names []string, read int) {
	matches := []func(tag, typed string) bool{func(tag, typed string) bool { return tag == typed }}
	if begins {
		matches = append(matches, strings.HasPrefix)
	}
	for _, match := range matches {
		for n := len(words); n > 0; n-- {
			typed := plain(strings.Join(words[:n], " "))
			for _, tag := range inUse {
				if match(plain(tag), typed) {
					names = append(names, tag)
				}
			}
			if names != nil {
				return names, n
			}
		}
	}
	return nil, 1
}
