package notes_test

import (
	"context"
	"encoding/base64"
	"strings"
	"testing"
	"time"

	"notecore/backend/internal/notes"
)

func addPDF(t *testing.T, svc *notes.Service, noteID, name, mime string) string {
	t.Helper()
	a, err := svc.AddAttachment(context.Background(), noteID, notes.AttachmentUpload{
		Filename: name, Mime: mime, DataBase64: base64.StdEncoding.EncodeToString([]byte("%PDF-1.4 " + name)),
	})
	if err != nil {
		t.Fatal(err)
	}
	return a.ID
}

func TestTexteDesPDF(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n, err := svc.CreateNote(ctx, "Cours", "")
	if err != nil {
		t.Fatal(err)
	}
	course := addPDF(t, svc, n.ID, "cours.pdf", "application/pdf")
	scan := addPDF(t, svc, n.ID, "Numérisation.PDF", "") // type inconnu : l'extension suffit
	addPDF(t, svc, n.ID, "image.png", "image/png")

	if ids, err := svc.UnreadPDFs(ctx); err != nil || len(ids) != 2 {
		t.Fatalf("à lire : %v (%v), attendu 2", ids, err)
	}
	if err := svc.SavePDFText(ctx, course, []string{"La membrane.", "Le glucose entre.", "Le glucose traverse la membrane."}); err != nil {
		t.Fatal(err)
	}
	if err := svc.SavePDFText(ctx, scan, []string{"", ""}); err != nil {
		t.Fatal(err)
	}
	if ids, _ := svc.UnreadPDFs(ctx); len(ids) != 0 {
		t.Errorf("encore à lire : %v ; un PDF sans texte ne se relit pas", ids)
	}

	res, err := svc.SearchNotes(ctx, "glucose")
	if err != nil || len(res) != 1 || res[0].AttachmentID != course || res[0].AttachmentName != "cours.pdf" {
		t.Fatalf("glucose = %+v (%v)", res, err)
	}
	if res, _ := svc.SearchNotes(ctx, "numerisation"); len(res) != 1 || res[0].AttachmentID != scan {
		t.Errorf("par le nom = %+v", res)
	}

	for query, want := range map[string]int{
		"membrane":         1, // la première
		"glucose":          2,
		"glucose membrane": 3, // celle qui a les deux mots
		"cours":            1, // dans le nom seulement
		"absent":           0,
		"":                 0,
	} {
		if page, err := svc.PDFPage(ctx, course, query); err != nil || page != want {
			t.Errorf("page pour %q : %d (%v), attendu %d", query, page, err, want)
		}
	}

	// Relire remplace, sans doublon.
	if err := svc.SavePDFText(ctx, course, []string{"Le noyau."}); err != nil {
		t.Fatal(err)
	}
	if res, _ := svc.SearchNotes(ctx, "glucose"); len(res) != 0 {
		t.Errorf("l'ancien texte reste : %+v", res)
	}
}

// Un PDF supprimé pendant sa lecture ne revient pas dans l'index.
func TestPDFSupprimePendantLaLecture(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n, err := svc.CreateNote(ctx, "Cours", "")
	if err != nil {
		t.Fatal(err)
	}
	id := addPDF(t, svc, n.ID, "cours.pdf", "application/pdf")
	if err := svc.DeleteAttachment(ctx, id); err != nil {
		t.Fatal(err)
	}
	if err := svc.SavePDFText(ctx, id, []string{"glucose"}); err != nil {
		t.Fatal(err)
	}
	if res, _ := svc.SearchNotes(ctx, "glucose"); len(res) != 0 {
		t.Errorf("trouvé : %+v", res)
	}
}

// Une page trop longue est coupée, sans casser la dernière lettre ni décaler
// les suivantes.
func TestPDFPageTropLongue(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n, err := svc.CreateNote(ctx, "Cours", "")
	if err != nil {
		t.Fatal(err)
	}
	id := addPDF(t, svc, n.ID, "cours.pdf", "application/pdf")
	if err := svc.SavePDFText(ctx, id, []string{"", "début" + strings.Repeat(" é", 100_000) + " perdu", "fin"}); err != nil {
		t.Fatal(err)
	}
	for word, want := range map[string]int{"debut": 2, "perdu": 0, "fin": 3} {
		if page, err := svc.PDFPage(ctx, id, word); err != nil || page != want {
			t.Errorf("%s : page %d (%v), attendu %d", word, page, err, want)
		}
	}
}

// Un livre qui répond à chaque page ne cache pas les autres notes, et une
// recherche d'une lettre reste rapide.
func TestRechercheDansDeGrosPDF(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	pages := make([]string, 500)
	for i := range pages {
		pages[i] = strings.Repeat("une page assez dense avec des mots ", 100)
	}
	for _, title := range []string{"Livre", "Roman"} {
		n, err := svc.CreateNote(ctx, title, "")
		if err != nil {
			t.Fatal(err)
		}
		if err := svc.SavePDFText(ctx, addPDF(t, svc, n.ID, title+".pdf", "application/pdf"), pages); err != nil {
			t.Fatal(err)
		}
	}
	start := time.Now()
	res, err := svc.SearchNotes(ctx, "a")
	if err != nil || len(res) != 2 {
		t.Fatalf("%d résultats (%v), attendu 2", len(res), err)
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Errorf("recherche en %v", took)
	}
}
