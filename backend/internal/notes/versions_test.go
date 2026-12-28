package notes_test

import (
	"context"
	"fmt"
	"path/filepath"
	"testing"

	"notecore/backend/internal/notes"
	"notecore/backend/internal/storage"
)

// Une note écrite avant l'arrivée de l'historique n'a aucune version : son
// texte d'origine doit survivre à la première modification.
func TestHistoriqueGardeLeTexteDOrigine(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "notecore.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc, ctx := notes.New(db), context.Background()
	n, err := svc.CreateNote(ctx, "ancienne note", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE notes SET content = 'texte d''origine' WHERE id = ?`, n.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM note_versions`); err != nil {
		t.Fatal(err)
	}

	empty := ""
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{Content: &empty}); err != nil {
		t.Fatal(err)
	}
	versions, err := svc.ListVersions(ctx, n.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(versions) != 2 {
		t.Fatalf("%d versions, 2 attendues (origine et vide)", len(versions))
	}
	restored, err := svc.RestoreVersion(ctx, n.ID, versions[1].ID)
	if err != nil {
		t.Fatal(err)
	}
	if restored.Content != "texte d'origine" {
		t.Errorf("texte d'origine perdu : %q", restored.Content)
	}
}

// Une horloge reculée (pile vide, mauvais réglage) date les nouvelles versions
// d'avant l'original : celui-ci doit quand même rester.
func TestHistoriqueHorlogeReculee(t *testing.T) {
	db, err := storage.Open(filepath.Join(t.TempDir(), "notecore.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	svc, ctx := notes.New(db), context.Background()
	n, err := svc.CreateNote(ctx, "note", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`DELETE FROM note_versions`); err != nil {
		t.Fatal(err)
	}
	add := func(id, content, at string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO note_versions(id, note_id, title, content, created_at)
			VALUES (?, ?, 'note', ?, ?)`, id, n.ID, content, at); err != nil {
			t.Fatal(err)
		}
	}
	add("original", "texte d'origine", "2024-05-01T08:00:01Z")
	for i := range 120 {
		add(fmt.Sprintf("v%d", i), "suite", fmt.Sprintf("2024-05-01T09:%02d:%02dZ", i/60, i%60))
	}
	add("recul", "horloge reculée", "2023-05-01T08:00:00Z")

	content := "nouvelle saisie"
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{Content: &content}); err != nil {
		t.Fatal(err)
	}
	if v, err := svc.GetVersion(ctx, "original"); err != nil || v.Content != "texte d'origine" {
		t.Fatalf("texte d'origine perdu : %v", err)
	}
}
