package review_test

import (
	"testing"

	"notecore/backend/internal/notes"
	"notecore/backend/internal/review"
)

func (e env) rewrite(t *testing.T, id string, versions ...string) {
	t.Helper()
	for _, content := range versions {
		if _, err := e.notes.UpdateNote(e.ctx, id, notes.Patch{Content: &content}); err != nil {
			t.Fatal(err)
		}
	}
}

func TestCorrectedQuestionKeepsItsProgress(t *testing.T) {
	const before = "Which gaz does respiration use? :: Oxygen"
	for name, tc := range map[string]struct {
		saves []string // the note, each time it is saved
		kept  bool
	}{
		"spelling":           {[]string{"Which gas does respiration use? :: Oxygen"}, true},
		"other words":        {[]string{"What gas is used by respiration? :: Oxygen"}, true},
		"both sides":         {[]string{"Which gas does respiration use? :: Dioxygen (O2)"}, true},
		"saved while typing": {[]string{"Which :: Oxygen", "Which gas :: Oxygen", "Which gas does respiration need? :: Oxygen"}, true},
		"cut then rewritten": {[]string{"", "Which gas does respiration use? :: Oxygen"}, true},
		"undone":             {[]string{"Which gas does respiration use? :: Oxygen", before}, true},
		"another question":   {[]string{"Who wrote Hamlet? :: Shakespeare"}, false},
		"same model":         {[]string{"Which organ does respiration use? :: Lungs"}, false},
	} {
		t.Run(name, func(t *testing.T) {
			e := setup(t)
			n := e.write(t, "Biology", before)
			c, err := e.rev.Next(e.ctx, review.Scope{})
			if err != nil {
				t.Fatal(err)
			}
			if err := e.rev.Answer(e.ctx, c.ID, 4); err != nil {
				t.Fatal(err)
			}
			e.rewrite(t, n.ID, tc.saves...)

			var id, front string
			var reps int
			if err := e.db.QueryRow(`SELECT id, front, reps FROM cards WHERE orphaned_at IS NULL`).Scan(&id, &front, &reps); err != nil {
				t.Fatal(err)
			}
			if kept := id == c.ID && reps == 1; kept != tc.kept {
				t.Errorf("progress kept = %v, want %v (%q, %d answers)", kept, tc.kept, front, reps)
			}
			if want := review.Parse(tc.saves[len(tc.saves)-1])[0].Front; front != want {
				t.Errorf("question %q, want %q", front, want)
			}
		})
	}
}

// Each card is found again among several, and a copy is a new card.
func TestCorrectedQuestionsAmongOthers(t *testing.T) {
	e := setup(t)
	n := e.write(t, "Ports", "Port of HTTP? :: 80\nPort of SSH? :: 22")
	ids := map[string]string{}
	for range 2 {
		c, _ := e.rev.Next(e.ctx, review.Scope{})
		ids[c.Back] = c.ID
		if err := e.rev.Answer(e.ctx, c.ID, 4); err != nil {
			t.Fatal(err)
		}
	}
	e.rewrite(t, n.ID, "TCP port of HTTP? :: 80\nTCP port of SSH? :: 22\nTCP port of DNS? :: 53")
	rows, err := e.db.Query(`SELECT id, back, reps FROM cards WHERE orphaned_at IS NULL`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	seen := 0
	for rows.Next() {
		var id, back string
		var reps int
		if err := rows.Scan(&id, &back, &reps); err != nil {
			t.Fatal(err)
		}
		seen++
		if want, known := ids[back]; known && (id != want || reps != 1) || !known && reps != 0 {
			t.Errorf("%s: card %s with %d answers", back, id, reps)
		}
	}
	if seen != 3 {
		t.Errorf("%d cards, want 3", seen)
	}
}
