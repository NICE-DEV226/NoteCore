package review_test

import (
	"fmt"
	"testing"

	"notecore/backend/internal/review"
)

func TestListOfCards(t *testing.T) {
	e := setup(t)
	n := e.write(t, "N", "# Title\n\nPort of HTTPS? :: 443\n```\nnot :: a card\n```\nThe {{c1::kernel}} runs {{c2::processes}}.\nThe {{c1::kernel}} again.")
	gone := e.write(t, "Trash", "{{c1::x}}")
	if err := e.notes.DeleteNote(e.ctx, gone.ID); err != nil {
		t.Fatal(err)
	}
	c, _ := e.rev.Next(e.ctx, review.Scope{})
	if err := e.rev.Answer(e.ctx, c.ID, 4); err != nil {
		t.Fatal(err)
	}
	list, err := e.rev.Cards(e.ctx)
	if err != nil {
		t.Fatal(err)
	}
	got := ""
	for _, x := range list {
		if x.NoteID != n.ID || (x.State == 0) != (x.Due == "") || (x.ID == c.ID) != (x.State != 0) {
			t.Errorf("unexpected card: %+v", x)
		}
		got += fmt.Sprint(x.Kind, x.Lines, " ")
	}
	if want := "qa[2] cloze[6 7] cloze[6] "; got != want {
		t.Errorf("cards %q, want %q", got, want)
	}
}
