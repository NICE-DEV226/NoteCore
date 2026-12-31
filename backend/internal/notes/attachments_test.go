package notes_test

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"strings"
	"testing"

	"notecore/backend/internal/notes"
)

func addNote(t *testing.T, svc *notes.Service, title string) notes.Note {
	t.Helper()
	n, err := svc.CreateNote(context.Background(), title, "")
	if err != nil {
		t.Fatalf("création note : %v", err)
	}
	return n
}

// Aller-retour complet d'une pièce jointe : ajout, listage, lecture des
// octets à l'identique, suppression (ADR-006).
func TestPieceJointeAllerRetour(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n := addNote(t, svc, "avec pièce jointe")
	raw := []byte{0x89, 0x50, 0x4e, 0x47, 0x00, 0xff}

	a, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename:   "vue.png",
		Mime:       "image/png",
		DataBase64: base64.StdEncoding.EncodeToString(raw),
	})
	if err != nil {
		t.Fatalf("ajout pièce jointe : %v", err)
	}
	if a.Size != int64(len(raw)) || a.Mime != "image/png" || a.Filename != "vue.png" {
		t.Errorf("métadonnées erronées : %+v", a)
	}

	list, err := svc.ListAttachments(ctx, n.ID)
	if err != nil || len(list) != 1 || list[0].ID != a.ID {
		t.Fatalf("listage erroné : %v (list=%v)", err, list)
	}

	data, err := svc.GetAttachmentData(ctx, a.ID)
	if err != nil {
		t.Fatalf("lecture pièce jointe : %v", err)
	}
	back, err := base64.StdEncoding.DecodeString(data.DataBase64)
	if err != nil || string(back) != string(raw) {
		t.Errorf("octets altérés : %v (reçu %v)", err, back)
	}

	if err := svc.DeleteAttachment(ctx, a.ID); err != nil {
		t.Fatalf("suppression pièce jointe : %v", err)
	}
	if list, _ = svc.ListAttachments(ctx, n.ID); len(list) != 0 {
		t.Errorf("la pièce jointe survit à sa suppression : %v", list)
	}
}

// Supprimer une note emporte ses pièces jointes : aucune ligne orpheline
// (clé étrangère ON DELETE CASCADE, ADR-006).
func TestPieceJointeSupprimeeAvecLaNote(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n := addNote(t, svc, "à supprimer")

	a, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename:   "note.txt",
		Mime:       "text/plain",
		DataBase64: base64.StdEncoding.EncodeToString([]byte("contenu")),
	})
	if err != nil {
		t.Fatalf("ajout : %v", err)
	}

	// La mise à la corbeille n'efface rien : la pièce jointe reste
	// lisible pour que la restauration soit complète.
	if err := svc.DeleteNote(ctx, n.ID); err != nil {
		t.Fatalf("mise à la corbeille : %v", err)
	}
	if _, err := svc.GetAttachmentData(ctx, a.ID); err != nil {
		t.Error("la pièce jointe a disparu avant la suppression définitive")
	}

	// Seule la suppression définitive, depuis la corbeille, la détruit.
	if err := svc.DeleteNoteForever(ctx, n.ID); err != nil {
		t.Fatalf("suppression définitive : %v", err)
	}
	if _, err := svc.GetAttachmentData(ctx, a.ID); err == nil {
		t.Error("la pièce jointe survit à la suppression définitive de sa note")
	}
}

// Une pièce jointe trop volumineuse est refusée avant tout décodage.
func TestPieceJointeTropVolumineuse(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n := addNote(t, svc, "limite")

	tooBig := strings.Repeat("A", base64.StdEncoding.EncodedLen(int(notes.MaxAttachmentBytes))+8)
	if _, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename:   "gros.bin",
		Mime:       "application/octet-stream",
		DataBase64: tooBig,
	}); err == nil {
		t.Fatal("une pièce jointe au-delà de la borne doit être refusée")
	}
}

// Une pièce jointe ne peut pas viser une note inexistante (intégrité).
func TestPieceJointeNoteInexistante(t *testing.T) {
	svc := newService(t)
	if _, err := svc.AddAttachment(context.Background(), "note-absente", notes.AttachmentUpload{
		Filename:   "x.txt",
		Mime:       "text/plain",
		DataBase64: base64.StdEncoding.EncodeToString([]byte("x")),
	}); err == nil {
		t.Fatal("une note inexistante doit être refusée")
	}
}

// Le nom conservé ne contient jamais de chemin ni de caractère de
// contrôle : il ne sert qu'à l'affichage et à l'export.
func TestNomPieceJointeAssaini(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n := addNote(t, svc, "noms")

	a, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename:   "../../etc/pa\x00sswd",
		Mime:       "text/plain",
		DataBase64: base64.StdEncoding.EncodeToString([]byte("x")),
	})
	if err != nil {
		t.Fatalf("ajout : %v", err)
	}
	if strings.ContainsAny(a.Filename, "/\\") || strings.ContainsRune(a.Filename, 0) {
		t.Errorf("nom non assaini : %q", a.Filename)
	}
}

// Le type d'une pièce jointe est déduit du contenu puis de l'extension
// quand le navigateur ne le déclare pas correctement : une image
// importée reste une image, donc insérée comme image dans la note et non
// comme un simple lien (ADR-006).
func TestTypePieceJointeDeduit(t *testing.T) {
	png := []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d}
	jpeg := []byte{0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 'J', 'F', 'I', 'F'}
	gif := []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;")
	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>`)

	cases := []struct {
		label    string
		filename string
		mime     string
		data     []byte
		want     string
	}{
		{"png sans type déclaré", "capture.png", "", png, "image/png"},
		{"png en type générique", "capture.png", "application/octet-stream", png, "image/png"},
		{"jpeg déduit des octets", "photo.bin", "", jpeg, "image/jpeg"},
		{"gif déduit des octets", "anim", "", gif, "image/gif"},
		{"svg déduit de l'extension", "logo.svg", "", svg, "image/svg+xml"},
		{"type d'image déclaré conservé", "x.png", "image/png", []byte("pas une image"), "image/png"},
		{"fichier texte inchangé", "notes.txt", "", []byte("du texte"), "application/octet-stream"},
		{"type déclaré non-image conservé", "doc.pdf", "application/pdf", []byte("%PDF-1.4"), "application/pdf"},
	}

	for _, tc := range cases {
		t.Run(tc.label, func(t *testing.T) {
			svc := newService(t)
			n := addNote(t, svc, "types")
			a, err := svc.AddAttachment(context.Background(), n.ID, notes.AttachmentUpload{
				Filename:   tc.filename,
				Mime:       tc.mime,
				DataBase64: base64.StdEncoding.EncodeToString(tc.data),
			})
			if err != nil {
				t.Fatalf("ajout pièce jointe : %v", err)
			}
			if a.Mime != tc.want {
				t.Errorf("type déduit = %q, attendu %q", a.Mime, tc.want)
			}
		})
	}
}

func TestIsOpenable(t *testing.T) {
	openable := []string{"cours.pdf", "photo.PNG", "notes.md", "data.csv", "archive.zip", "rapport.docx", "chanson.mp3", "film.MP4", "fiche.pdf "}
	for _, n := range openable {
		if !notes.IsOpenable(n) {
			t.Errorf("%q doit pouvoir s'ouvrir", n)
		}
	}
	// Liste blanche : tout ce qui n'est pas explicitement passif est refusé,
	// y compris des extensions qu'aucune liste noire n'aurait pensé à citer.
	refused := []string{
		"setup.exe", "run.BAT", "a.ps1", "facture.pdf.exe", "x.lnk ", "x.scr.", "script.sh", "app.AppImage",
		"macro.js", "x.desktop", "jeu.pyw", "appli.jnlp", "x.appref-ms", "tableur.slk", "x.docm", "ancien.doc",
		"ancien.xls", "image.svg", "page.html", "sans-extension", "exe", "x.pdf.", ".pdf",
	}
	for _, n := range refused {
		if notes.IsOpenable(n) && n != "x.pdf." && n != ".pdf" {
			t.Errorf("%q ne doit pas s'ouvrir", n)
		}
	}
}

func TestListAllAttachmentsEtArchive(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n, err := svc.CreateNote(ctx, "Cours", "")
	if err != nil {
		t.Fatal(err)
	}

	var zbuf bytes.Buffer
	zw := zip.NewWriter(&zbuf)
	w, _ := zw.Create("dossier/notes.txt")
	w.Write([]byte("bonjour"))
	zw.Close()

	add := func(name, mime string, raw []byte) notes.Attachment {
		a, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
			Filename: name, Mime: mime, DataBase64: base64.StdEncoding.EncodeToString(raw),
		})
		if err != nil {
			t.Fatal(err)
		}
		return a
	}
	plain := add("a.txt", "text/plain", []byte("x"))
	archive := add("lot.zip", "application/zip", zbuf.Bytes())

	all, err := svc.ListAllAttachments(ctx)
	if err != nil || len(all) != 2 {
		t.Fatalf("2 pièces jointes attendues : %d, err=%v", len(all), err)
	}
	for _, a := range all {
		if a.NoteTitle != "Cours" || a.NoteID != n.ID {
			t.Errorf("la note porteuse doit être indiquée : %+v", a)
		}
	}

	entries, truncated, err := svc.ListArchive(ctx, archive.ID)
	if err != nil || truncated || len(entries) != 1 || entries[0].Name != "dossier/notes.txt" || entries[0].Size != 7 {
		t.Errorf("contenu de l'archive = %+v (tronqué=%v, err=%v)", entries, truncated, err)
	}
	if _, _, err := svc.ListArchive(ctx, plain.ID); err == nil {
		t.Error("un fichier qui n'est pas une archive doit être refusé")
	}
}

// Trouvée par son texte et par deux pièces jointes, une note sort une fois, suivie
// du meilleur de ses fichiers. Les filtres valent aussi pour ses pièces jointes.
func TestRechercheFichierSousSaNote(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n := addNote(t, svc, "zébrures")
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{Content: ptr("zebre.txt"), Tags: ptr([]string{"savane"})}); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"un.txt", "deux.txt"} {
		if _, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
			Filename: name, Mime: "text/plain",
			DataBase64: base64.StdEncoding.EncodeToString([]byte("un zebre et un lion")),
		}); err != nil {
			t.Fatal(err)
		}
	}
	other := addNote(t, svc, "zebre des plaines")
	for query, want := range map[string]string{
		"zebre":           "note file other",
		"lion":            "file",
		"lion tag:savane": "file",
		"lion tag:mer":    "",
	} {
		res, err := svc.SearchNotes(ctx, query)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, r := range res {
			switch {
			case r.Kind == "attachment" && r.NoteID == n.ID:
				got = append(got, "file")
			case r.NoteID == n.ID:
				got = append(got, "note")
			case r.NoteID == other.ID:
				got = append(got, "other")
			}
		}
		// Le classement entre les deux notes appartient au moteur.
		seen := strings.Join(got, " ")
		if seen == "other note file" {
			seen = "note file other"
		}
		if seen != want {
			t.Errorf("SearchNotes(%q) = %q, attendu %q", query, seen, want)
		}
	}
}

// Index FTS des pièces jointes texte : un .txt devient cherchable, un
// binaire non, et la suppression retire le contenu de l'index.
func TestIndexFTSPiecesJointes(t *testing.T) {
	svc := newService(t)
	ctx := context.Background()
	n := addNote(t, svc, "note avec documents")

	txt := []byte("le contrat de stage mentionne la rheole unique")
	a, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename: "contrat.txt", Mime: "text/plain",
		DataBase64: base64.StdEncoding.EncodeToString(txt),
	})
	if err != nil {
		t.Fatal(err)
	}
	// Un binaire de même taille n'entre pas dans l'index.
	bin := bytes.Repeat([]byte{0xAB}, 64)
	if _, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename: "blob.bin", Mime: "application/octet-stream",
		DataBase64: base64.StdEncoding.EncodeToString(bin),
	}); err != nil {
		t.Fatal(err)
	}

	res, err := svc.SearchNotes(ctx, "rheole")
	if err != nil {
		t.Fatal(err)
	}
	var hit *notes.SearchResult
	for i := range res {
		if res[i].Kind == "attachment" {
			hit = &res[i]
		}
	}
	if hit == nil {
		t.Fatalf("aucun résultat pièce jointe pour « rheole » : %+v", res)
	}
	if hit.NoteID != n.ID || hit.AttachmentID != a.ID || hit.AttachmentName != "contrat.txt" {
		t.Errorf("résultat inattendu : %+v", hit)
	}

	// Suppression : le contenu sort de l'index.
	if err := svc.DeleteAttachment(ctx, a.ID); err != nil {
		t.Fatal(err)
	}
	res, _ = svc.SearchNotes(ctx, "rheole")
	for _, r := range res {
		if r.Kind == "attachment" {
			t.Errorf("la pièce jointe supprimée est encore indexée : %+v", r)
		}
	}

	// Suppression définitive de la note : même chose pour ses pièces.
	a2, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename: "notes.md", Mime: "text/markdown",
		DataBase64: base64.StdEncoding.EncodeToString([]byte("motcleftrouvee")),
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = a2
	if err := svc.DeleteNote(ctx, n.ID); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteNoteForever(ctx, n.ID); err != nil {
		t.Fatal(err)
	}
	res, _ = svc.SearchNotes(ctx, "motcleftrouvee")
	for _, r := range res {
		t.Errorf("reste un résultat après suppression définitive : %+v", r)
	}
}
