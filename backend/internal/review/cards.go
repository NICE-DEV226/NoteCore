package review

import (
	"context"
	"sort"
	"time"

	"notecore/backend/internal/lang"
)

// Entry is a card in the list of all cards, with its place in the note: it is
// corrected and removed there, the text has no other copy (ADR-007).
type Entry struct {
	ID     string `json:"id"`
	NoteID string `json:"noteId"`
	Key    string `json:"key"`
	Kind   Kind   `json:"kind"`
	Front  string `json:"front"`
	Back   string `json:"back"`
	State  int    `json:"state"` // 0 never seen
	Due    string `json:"due"`   // next review (RFC 3339), empty when never seen
	Lines  []int  `json:"lines"` // lines of the note it comes from, from 0
}

// Cards lists every card, those of a note together and in the order of its text.
func (s *Service) Cards(ctx context.Context) ([]Entry, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, content FROM notes n
		 WHERE deleted_at IS NULL AND EXISTS (SELECT 1 FROM cards WHERE note_id = n.id AND orphaned_at IS NULL)`)
	if err != nil {
		return nil, lang.Errorf("reading the notes: %w", err)
	}
	defer rows.Close()
	lines := map[string]map[string][]int{}
	for rows.Next() {
		var id, content string
		if err := rows.Scan(&id, &content); err != nil {
			return nil, lang.Errorf("reading the notes: %w", err)
		}
		lines[id] = map[string][]int{}
		for _, d := range Parse(content) {
			lines[id][d.Key] = d.Lines
		}
	}
	if err := rows.Err(); err != nil {
		return nil, lang.Errorf("reading the notes: %w", err)
	}

	cards, err := s.db.QueryContext(ctx, `
		SELECT c.id, c.note_id, c.key, c.kind, c.front, c.back, c.state, c.due
		  FROM cards c JOIN notes n ON n.id = c.note_id
		 WHERE c.orphaned_at IS NULL AND n.deleted_at IS NULL`)
	if err != nil {
		return nil, lang.Errorf("reading the cards: %w", err)
	}
	defer cards.Close()
	out := []Entry{}
	for cards.Next() {
		var e Entry
		if err := cards.Scan(&e.ID, &e.NoteID, &e.Key, &e.Kind, &e.Front, &e.Back, &e.State, &e.Due); err != nil {
			return nil, lang.Errorf("reading the cards: %w", err)
		}
		if e.Due = parseTS(e.Due).Format(time.RFC3339); e.State == 0 {
			e.Due = ""
		}
		if e.Lines = lines[e.NoteID][e.Key]; len(e.Lines) == 0 {
			continue // written between the two readings: the next one will have it
		}
		out = append(out, e)
	}
	if err := cards.Err(); err != nil {
		return nil, lang.Errorf("reading the cards: %w", err)
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.NoteID != b.NoteID {
			return a.NoteID < b.NoteID
		}
		if a.Lines[0] != b.Lines[0] {
			return a.Lines[0] < b.Lines[0]
		}
		return a.Key < b.Key
	})
	return out, nil
}
