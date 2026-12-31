package notes_test

import (
	"context"
	"path/filepath"
	"reflect"
	"testing"

	"notecore/backend/internal/notes"
	"notecore/backend/internal/storage"
)

// taggedNotes crée une note par liste d'étiquettes, datée d'hier : un
// changement de date se verrait.
func taggedNotes(t *testing.T, lists ...[]string) (*notes.Service, []string, func(id string) notes.Note, func(query string) int) {
	t.Helper()
	ctx := context.Background()
	db, err := storage.Open(filepath.Join(t.TempDir(), "tags.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	svc := notes.New(db)
	ids := []string{}
	for _, tags := range lists {
		n, err := svc.CreateNote(ctx, "note", "")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{Tags: &tags}); err != nil {
			t.Fatal(err)
		}
		ids = append(ids, n.ID)
	}
	if _, err := db.Exec(`UPDATE notes SET updated_at = '2026-01-01T00:00:00Z'`); err != nil {
		t.Fatal(err)
	}
	get := func(id string) notes.Note {
		t.Helper()
		list, err := svc.ListNotes(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, n := range list {
			if n.ID == id {
				return n
			}
		}
		t.Fatalf("note %s absente", id)
		return notes.Note{}
	}
	count := func(query string) int {
		t.Helper()
		var n int
		if err := db.QueryRow(query).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	return svc, ids, get, count
}

func wantTags(t *testing.T, n notes.Note, want ...string) {
	t.Helper()
	if want == nil {
		want = []string{}
	}
	if !reflect.DeepEqual(n.Tags, want) {
		t.Errorf("étiquettes : %q, attendu %q", n.Tags, want)
	}
}

func TestRenommerEtiquette(t *testing.T) {
	svc, ids, get, count := taggedNotes(t, []string{"bio", "Cells", "lab"}, []string{"lab"})
	ctx := context.Background()
	if err := svc.RenameTag(ctx, "cells", "  cell biology "); err != nil {
		t.Fatal(err)
	}
	n := get(ids[0])
	wantTags(t, n, "bio", "cell biology", "lab") // même place
	if n.UpdatedAt != "2026-01-01T00:00:00Z" {
		t.Errorf("renommer une étiquette a daté la note : %s", n.UpdatedAt)
	}
	wantTags(t, get(ids[1]), "lab")

	for query, want := range map[string]int{"biology": 1, "cells": 0} {
		hits, err := svc.SearchNotes(ctx, query)
		if err != nil || len(hits) != want {
			t.Errorf("recherche %q : %d résultats, attendu %d (%v)", query, len(hits), want, err)
		}
	}
	if left := count(`SELECT count(*) FROM tags WHERE name = 'cells'`); left != 0 {
		t.Error("l'ancienne étiquette reste dans la base")
	}
}

// « SQL » → « sql » : le même nom pour la base, pas pour l'utilisateur.
func TestRenommerEtiquetteMajuscules(t *testing.T) {
	svc, ids, get, count := taggedNotes(t, []string{"SQL"}, []string{"Sql", "db"})
	if err := svc.RenameTag(context.Background(), "SQL", "sql"); err != nil {
		t.Fatal(err)
	}
	wantTags(t, get(ids[0]), "sql")
	wantTags(t, get(ids[1]), "sql", "db")
	if count(`SELECT count(*) FROM tags WHERE name = 'sql' COLLATE BINARY`) != 1 {
		t.Error("la table garde les anciennes majuscules")
	}
}

func TestFusionnerEtiquettes(t *testing.T) {
	svc, ids, get, count := taggedNotes(t, []string{"cells", "cell"}, []string{"cells"}, []string{"cell"})
	if err := svc.RenameTag(context.Background(), "cells", "cell"); err != nil {
		t.Fatal(err)
	}
	for _, id := range ids {
		wantTags(t, get(id), "cell") // une seule fois, même quand la note avait les deux
	}
	if n := count(`SELECT count(*) FROM note_tags`); n != 3 {
		t.Errorf("%d liens, attendu 3", n)
	}
	if n := count(`SELECT count(*) FROM tags`); n != 1 {
		t.Errorf("%d étiquettes dans la base, attendu 1", n)
	}
}

func TestSupprimerEtiquette(t *testing.T) {
	svc, ids, get, count := taggedNotes(t, []string{"cell", "lab"}, []string{"cell"}, []string{"cellular"})
	if err := svc.DeleteTag(context.Background(), "cell"); err != nil {
		t.Fatal(err)
	}
	wantTags(t, get(ids[0]), "lab")
	wantTags(t, get(ids[1]))
	wantTags(t, get(ids[2]), "cellular") // un nom qui commence pareil n'est pas touché
	if n := count(`SELECT count(*) FROM tags`); n != 2 {
		t.Errorf("%d étiquettes dans la base, attendu 2", n)
	}
}

// Une note restaurée ne doit pas ramener l'ancien nom, et une note de la
// corbeille ne doit pas revenir dans la recherche.
func TestEtiquetteDansLaCorbeille(t *testing.T) {
	svc, ids, _, _ := taggedNotes(t, []string{"cells"})
	ctx := context.Background()
	if err := svc.DeleteNote(ctx, ids[0]); err != nil {
		t.Fatal(err)
	}
	if err := svc.RenameTag(ctx, "cells", "biology"); err != nil {
		t.Fatal(err)
	}
	if hits, _ := svc.SearchNotes(ctx, "biology"); len(hits) != 0 {
		t.Error("la note de la corbeille est revenue dans la recherche")
	}
	n, err := svc.RestoreNote(ctx, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	wantTags(t, n, "biology")
}

func TestEtiquetteRefusee(t *testing.T) {
	svc, ids, get, _ := taggedNotes(t, []string{"cell"})
	ctx := context.Background()
	if svc.RenameTag(ctx, "cell", "  ") == nil {
		t.Error("un nom vide doit être refusé")
	}
	if svc.RenameTag(ctx, "absent", "x") == nil || svc.DeleteTag(ctx, "absent") == nil {
		t.Error("une étiquette absente doit être signalée")
	}
	wantTags(t, get(ids[0]), "cell")
}
