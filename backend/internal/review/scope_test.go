package review_test

import (
	"testing"
	"time"

	"notecore/backend/internal/notes"
	"notecore/backend/internal/review"
)

// session answers every card of a scope with the same rating, and returns the
// titles of their notes in the order they came.
func (e env) session(t *testing.T, scope review.Scope, rating int) []string {
	t.Helper()
	var seen []string
	for len(seen) < 50 {
		c, err := e.rev.Next(e.ctx, scope)
		if err != nil {
			t.Fatal(err)
		}
		if c == nil {
			return seen
		}
		seen = append(seen, c.NoteTitle)
		if err := e.rev.Answer(e.ctx, c.ID, rating); err != nil {
			t.Fatal(err)
		}
	}
	t.Fatal("the session never ends")
	return nil
}

func TestReviewOneNoteOrFolder(t *testing.T) {
	e := setup(t)
	course, err := e.notes.CreateFolder(e.ctx, "Course")
	if err != nil {
		t.Fatal(err)
	}
	week, err := e.notes.CreateFolderIn(e.ctx, "Week 1", course.ID)
	if err != nil {
		t.Fatal(err)
	}
	place := func(title, content, folder string) notes.Note {
		n := e.write(t, title, content)
		if folder != "" {
			if _, err := e.notes.UpdateNote(e.ctx, n.ID, notes.Patch{FolderID: &folder}); err != nil {
				t.Fatal(err)
			}
		}
		return n
	}
	place("outside", "{{c1::a}}", "")
	place("in course", "{{c1::b}}", course.ID)
	inWeek := place("in week", "{{c1::c}} {{c2::d}}", week.ID)
	// The daily limit is for the everyday session: whoever picks a note has
	// decided to go through it.
	if _, err := e.db.Exec(`INSERT INTO settings(key, value) VALUES('review.newPerDay', '0')`); err != nil {
		t.Fatal(err)
	}
	if c, err := e.rev.Next(e.ctx, review.Scope{}); err != nil || c != nil {
		t.Fatalf("everyday session beyond its limit: %+v, %v", c, err)
	}
	for name, tc := range map[string]struct {
		scope review.Scope
		want  int
	}{
		"note":       {review.Scope{NoteID: inWeek.ID}, 2},
		"subfolder":  {review.Scope{FolderID: week.ID}, 2},
		"folder":     {review.Scope{FolderID: course.ID}, 3},
		"everything": {review.Scope{}, 4},
		"unknown":    {review.Scope{FolderID: "none"}, 0},
	} {
		if c, err := e.rev.Count(e.ctx, tc.scope); err != nil || c.Total != tc.want || c.New != tc.want {
			t.Errorf("%s: %+v, %v, want %d cards", name, c, err, tc.want)
		}
	}
	if got := e.session(t, review.Scope{NoteID: inWeek.ID}, 4); len(got) != 2 || got[0] != "in week" || got[1] != "in week" {
		t.Errorf("session of the note: %v", got)
	}
	if got := e.session(t, review.Scope{FolderID: course.ID}, 4); len(got) != 1 || got[0] != "in course" {
		t.Errorf("session of the folder: %v", got)
	}
	if c, _ := e.rev.Count(e.ctx, review.Scope{FolderID: course.ID}); c.Due != 0 || c.New != 0 || c.Ahead != 3 || c.NextDue == "" {
		t.Errorf("after the session: %+v", c)
	}
}

// Before an exam: every card once, even those that are not due.
func TestReviewCardsThatAreNotDue(t *testing.T) {
	e := setup(t)
	n := e.write(t, "exam", "{{c1::a}} {{c2::b}}")
	other := e.write(t, "other", "{{c1::c}}")
	all := review.Scope{NoteID: n.ID}
	e.session(t, all, 4)
	e.session(t, review.Scope{NoteID: other.ID}, 4)

	time.Sleep(3 * time.Millisecond) // the clock of the cards counts in milliseconds
	all.Since = time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
	if c, _ := e.rev.Count(e.ctx, all); c.Ahead != 2 {
		t.Fatalf("2 cards ahead expected: %+v", c)
	}
	if got := e.session(t, all, 3); len(got) != 2 {
		t.Errorf("each card once expected: %v", got)
	}
	if c, _ := e.rev.Count(e.ctx, all); c.Ahead != 0 {
		t.Errorf("nothing left expected: %+v", c)
	}
	// Without a note or a folder, Since would bring the whole collection.
	if c, err := e.rev.Next(e.ctx, review.Scope{Since: all.Since}); err != nil || c != nil {
		t.Errorf("everyday session: %+v, %v", c, err)
	}
}
