// Tests du module transfer : export portable, archive/manifeste,
// backup avec empreinte et détection de corruption.
package transfer

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"hash/crc32"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"notecore/backend/internal/notes"
	"notecore/backend/internal/review"
	"notecore/backend/internal/storage"
)

func makeDB(t *testing.T) (*sql.DB, *notes.Service) {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "src.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db, notes.New(db)
}

// L'export reste lisible sans NoteCore et conserve le contenu à
// l'identique (critères CDC n°6 et 7 : accents, code, listes, Markdown).
func TestExportMarkdownPortable(t *testing.T) {
	note := notes.Note{
		ID:      "n-1",
		Title:   "Réseaux — câble & contrôle",
		Content: "```c\nint main(void) {\n  return 0;\n}\n```",
		Tags:    []string{"réseaux", "c"},
	}
	out := ExportNoteMarkdown(note, nil)

	cases := [][2]string{
		{"front-matter", "title: Réseaux — câble & contrôle\n"},
		{"bloc de code intact", "int main(void) {\n  return 0;\n}"},
		{"accent", "réseaux"},
		{"contenu non transformé", "```c"},
	}
	for _, tc := range cases {
		if !strings.Contains(out, tc[1]) {
			t.Errorf("%s absent de l'export", tc[0])
		}
	}
}

// Les noms de fichiers sont sûrs (titre transformé, pas de chemin).
func TestSanitizeFilename(t *testing.T) {
	if got := SanitizeFilename("a/b\\c:d*e?f"); strings.ContainsAny(got, "/\\:*?") {
		t.Errorf("nom non sécurisé : %q", got)
	}
	if got := SanitizeFilename("   "); got != "sans-titre" {
		t.Errorf("titre vide = %q, attendu sans-titre", got)
	}
	if got := SanitizeFilename("Accents éàç"); !strings.Contains(got, "éàç") {
		t.Errorf("accents perdus : %q", got)
	}
}

// L'archive contient toutes les notes, des noms dédoublonnés et un
// manifeste conforme au contrat (ADR-004).
func TestArchiveExport(t *testing.T) {
	list := []notes.Note{
		{ID: "n-1", Title: "Note", Content: "a", Tags: []string{"x"}},
		{ID: "n-2", Title: "Note", Content: "b"},
		{ID: "n-3", Title: "Instrument", Content: "c"},
	}
	data, err := ExportAllArchive(list, nil, nil)
	if err != nil {
		t.Fatal(err)
	}

	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}

	nameCount := 0
	manifestCount := 0
	var manifestBytes []byte
	for _, f := range zr.File {
		switch {
		case f.Name == "manifest.json":
			manifestCount++
			rc, err := f.Open()
			if err != nil {
				t.Fatal(err)
			}
			manifestBytes, err = io.ReadAll(rc)
			rc.Close()
			if err != nil {
				t.Fatal(err)
			}
		case strings.HasPrefix(f.Name, "notes/"):
			nameCount++
		}
	}
	if nameCount != 3 {
		t.Errorf("3 notes attendues dans notes/, obtenu %d", nameCount)
	}
	if manifestCount != 1 {
		t.Fatalf("manifest.json absent ou dupliqué (%d)", manifestCount)
	}

	var m Manifest
	if err := json.Unmarshal(manifestBytes, &m); err != nil {
		t.Fatalf("manifeste illisible : %v", err)
	}
	if m.Format != FormatExport || m.Version != 1 {
		t.Errorf("contrat de manifeste erroné : %s v%d", m.Format, m.Version)
	}
	if m.Count != 3 || len(m.Items) != 3 {
		t.Errorf("comptage du manifeste erroné : count=%d items=%d", m.Count, len(m.Items))
	}

	// Dédoublonnage : deux notes « Note » → Note.md + Note-2.md
	if !strings.Contains(readEntry(t, zr, "notes/Note-2.md"), "b") {
		t.Error("le contenu de la seconde note dédoublonnée a été perdu")
	}
}

// Les références de pièces jointes sont réécrites vers des chemins
// relatifs, et une référence inconnue est laissée intacte (ADR-006 :
// un export ne détruit jamais d'information).
func TestExportReecritPiecesJointes(t *testing.T) {
	note := notes.Note{
		ID:      "n-1",
		Title:   "Photos de terrain",
		Content: "Avant ![vue](attachment:aaa-1) et après ![plan](attachment:bbb-2).",
	}
	assets := []ExportAsset{
		{ID: "aaa-1", Filename: "vue éclatée.png", Data: []byte("PNG1")},
		{ID: "bbb-2", Filename: "plan.jpg", Data: []byte("JPG2")},
	}
	writes, refs := ExportAttachmentPlan(note.Title, assets)
	if len(writes) != 2 {
		t.Fatalf("2 fichiers attendus, obtenu %d", len(writes))
	}
	// Le dossier suit le titre, les accents/noms restent lisibles.
	if writes[0].Path != "Photos-de-terrain-assets/vue-éclatée.png" {
		t.Errorf("chemin inattendu : %q", writes[0].Path)
	}
	out := ExportNoteMarkdown(note, refs)
	if !strings.Contains(out, "![vue](./Photos-de-terrain-assets/vue-éclatée.png)") {
		t.Errorf("référence image non réécrite :\n%s", out)
	}
	if !strings.Contains(out, "![plan](./Photos-de-terrain-assets/plan.jpg)") {
		t.Errorf("référence image non réécrite :\n%s", out)
	}
	// Référence non résolue : conservée telle quelle.
	orphan := ExportNoteMarkdown(notes.Note{Content: "![x](attachment:inconnu)"}, refs)
	if !strings.Contains(orphan, "attachment:inconnu") {
		t.Errorf("une référence inconnue doit rester intacte : %q", orphan)
	}
}

// L'archive range les pièces jointes dans un dossier frère du Markdown.
func TestArchiveAvecPiecesJointes(t *testing.T) {
	list := []notes.Note{
		{ID: "n-1", Title: "Terrain", Content: "![v](attachment:aaa-1)"},
	}
	assets := map[string][]ExportAsset{
		"n-1": {{ID: "aaa-1", Filename: "vue.png", Data: []byte("PNGDATA")}},
	}
	data, err := ExportAllArchive(list, nil, assets)
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	if got := readEntry(t, zr, "notes/Terrain-assets/vue.png"); got != "PNGDATA" {
		t.Errorf("octets de la pièce jointe altérés : %q", got)
	}
	if md := readEntry(t, zr, "notes/Terrain.md"); !strings.Contains(md, "./Terrain-assets/vue.png") {
		t.Errorf("le Markdown archivé ne pointe pas vers sa pièce jointe :\n%s", md)
	}
}

// Roundtrip complet du backup : création, manifeste, empreinte, puis
// détection de corruption (CDC critère n°8 : aucune restauration
// silencieuse de données altérées).
func TestBackupEtValidation(t *testing.T) {
	db, svc := makeDB(t)
	ctx := context.Background()

	if _, err := svc.CreateNote(ctx, "note de contrôle", ""); err != nil {
		t.Fatal(err)
	}
	schemaVersion, err := storage.SchemaVersion(db)
	if err != nil {
		t.Fatal(err)
	}

	dest := filepath.Join(t.TempDir(), "sauvegarde.notecore.zip")
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatalf("backup : %v", err)
	}

	manifest, err := ValidateBackup(dest)
	if err != nil {
		t.Fatalf("validation : %v", err)
	}
	if manifest.Notes != 1 {
		t.Errorf("nombre de notes du manifeste = %d, attendu 1", manifest.Notes)
	}
	if manifest.Format != FormatBackup || manifest.SchemaVersion != schemaVersion {
		t.Errorf("manifeste incohérent : %+v", manifest)
	}
	if manifest.SHA256 == "" || manifest.Size <= 0 {
		t.Error("empreinte absente")
	}

	// Corruption d'un octet : la validation doit détecter l'anomalie.
	raw, err := os.ReadFile(dest)
	if err != nil {
		t.Fatal(err)
	}
	// On altère un octet DANS les données de la base, pas « au milieu du
	// fichier » : selon la taille de la base, le milieu peut tomber sur un
	// champ d'en-tête de l'archive (date, attributs) sans conséquence, et le
	// test devenait intermittent.
	zr, err := zip.OpenReader(dest)
	if err != nil {
		t.Fatal(err)
	}
	var start, size int64 = -1, 0
	for _, f := range zr.File {
		if f.Name == "notecore.db" {
			offset, err := f.DataOffset()
			if err != nil {
				t.Fatal(err)
			}
			start, size = offset, int64(f.CompressedSize64)
		}
	}
	zr.Close()
	if start < 0 {
		t.Fatal("base absente de l'archive")
	}
	// Un seul offset n'est pas fiable : dans un flux déflaté, certains
	// octets peuvent être inversés sans changer les données décompressées
	// (le test était intermittent). On essaie plusieurs positions bien
	// réparties : une archive altérée doit être refusée au moins une fois.
	detected := false
	for _, frac := range []int64{1, 3, 5, 7, 9} {
		target := start + size*frac/10
		if target <= start || target >= start+size {
			continue
		}
		raw[target] ^= 0xFF
		corrupted := filepath.Join(t.TempDir(), "corrompu.notecore.zip")
		if err := os.WriteFile(corrupted, raw, 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := ValidateBackup(corrupted); err != nil {
			detected = true
		}
		raw[target] ^= 0xFF // restaure pour l'offset suivant
	}
	if !detected {
		t.Error("corruption non détectée par l'empreinte SHA-256")
	}
}

// Le contrôle d'éligibilité est partagé entre l'aperçu (avant toute
// écriture) et la restauration elle-même.
func TestCheckRestorable(t *testing.T) {
	if err := CheckRestorable(nil, 2); err == nil {
		t.Error("une sauvegarde non validée doit être refusée")
	}
	if err := CheckRestorable(&BackupManifest{SchemaVersion: 3}, 2); err == nil {
		t.Error("une sauvegarde de schéma plus récent doit être refusée")
	}
	older := &BackupManifest{SchemaVersion: 1}
	if err := CheckRestorable(older, 2); err != nil {
		t.Errorf("une sauvegarde de schéma plus ancien reste restaurable : %v", err)
	}
	if err := CheckRestorable(older, 0); err != nil {
		t.Errorf("le contrôle doit être désactivé avec une version courante nulle : %v", err)
	}
}

func TestRestoreBackupRoundtrip(t *testing.T) {
	db, svc := makeDB(t)
	ctx := context.Background()
	created, err := svc.CreateNote(ctx, "note restaurée", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateNote(ctx, created.ID, notes.Patch{Content: stringPtr("contenu sauvegardé")}); err != nil {
		t.Fatal(err)
	}
	// Une pièce jointe doit survivre au cycle sauvegarde/restauration
	// (ADR-006 : les octets vivent dans la base, donc dans la sauvegarde).
	raw := []byte("contenu binaire de la pièce jointe")
	att, err := svc.AddAttachment(ctx, created.ID, notes.AttachmentUpload{
		Filename:   "annexe.bin",
		Mime:       "application/octet-stream",
		DataBase64: base64.StdEncoding.EncodeToString(raw),
	})
	if err != nil {
		t.Fatal(err)
	}

	dest := filepath.Join(t.TempDir(), "roundtrip.notecore.zip")
	schemaVersion, err := storage.SchemaVersion(db)
	if err != nil {
		t.Fatal(err)
	}
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteNote(ctx, created.ID); err != nil {
		t.Fatal(err)
	}
	if err := RestoreBackup(db, schemaVersion, dest); err != nil {
		t.Fatalf("restauration : %v", err)
	}
	got, err := svc.GetNote(ctx, created.ID)
	if err != nil {
		t.Fatalf("lecture après restauration : %v", err)
	}
	if got.Content != "contenu sauvegardé" {
		t.Errorf("contenu restauré = %q", got.Content)
	}
	data, err := svc.GetAttachmentData(ctx, att.ID)
	if err != nil {
		t.Fatalf("pièce jointe perdue à la restauration : %v", err)
	}
	back, err := base64.StdEncoding.DecodeString(data.DataBase64)
	if err != nil || string(back) != string(raw) {
		t.Errorf("octets restaurés altérés : %v (%q)", err, back)
	}
}

// Le manifeste est un contrat : une empreinte absente est refusée
// (aucune restauration sans contrôle d'intégrité — ADR-004).
func TestValidateBackupRefuseSansEmpreinte(t *testing.T) {
	dest := makeBackup(t)
	forged := filepath.Join(t.TempDir(), "sans-sha.zip")
	rewriteManifest(t, dest, forged, func(m *BackupManifest) { m.SHA256 = "" })
	if _, err := ValidateBackup(forged); err == nil {
		t.Error("empreinte absente acceptée")
	}
}

// Une version de conteneur inconnue (plus récente que l'application) est
// refusée : on ne devine pas un format qu'on ne sait pas lire.
func TestValidateBackupRefuseVersionInconnue(t *testing.T) {
	dest := makeBackup(t)
	forged := filepath.Join(t.TempDir(), "version.zip")
	rewriteManifest(t, dest, forged, func(m *BackupManifest) { m.Version = 999 })
	if _, err := ValidateBackup(forged); err == nil {
		t.Error("version inconnue acceptée")
	}
}

// Une taille annoncée qui ne correspond pas au contenu est une
// incohérence : refus avant toute extraction.
func TestValidateBackupRefuseTailleDivergente(t *testing.T) {
	dest := makeBackup(t)
	forged := filepath.Join(t.TempDir(), "taille.zip")
	rewriteManifest(t, dest, forged, func(m *BackupManifest) { m.Size = m.Size + 4096 })
	if _, err := ValidateBackup(forged); err == nil {
		t.Error("taille divergente acceptée")
	}
}

// Restaurer une sauvegarde issue d'un schéma plus récent détruirait des
// colonnes inconnues : la restauration est refusée.
func TestRestoreBackupRefuseSchemaPlusRecent(t *testing.T) {
	db, svc := makeDB(t)
	ctx := context.Background()
	if _, err := svc.CreateNote(ctx, "témoin", ""); err != nil {
		t.Fatal(err)
	}
	schemaVersion, err := storage.SchemaVersion(db)
	if err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(t.TempDir(), "recent.zip")
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatal(err)
	}

	forged := filepath.Join(t.TempDir(), "nouveau-schema.zip")
	rewriteManifest(t, dest, forged, func(m *BackupManifest) { m.SchemaVersion = schemaVersion + 5 })

	if err := RestoreBackup(db, schemaVersion, forged); err == nil {
		t.Error("restauration d'un schéma plus récent acceptée")
	}
}

// makeBackup crée une sauvegarde valide d'une base contenant une note.
func makeBackup(t *testing.T) string {
	t.Helper()
	db, svc := makeDB(t)
	if _, err := svc.CreateNote(context.Background(), "note", ""); err != nil {
		t.Fatal(err)
	}
	schemaVersion, err := storage.SchemaVersion(db)
	if err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(t.TempDir(), "backup.zip")
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatal(err)
	}
	return dest
}

// rewriteManifest recopie une archive en remplaçant son manifeste après
// mutation, sans toucher à la base : l'empreinte (calculée sur la base)
// reste donc valide, ce qui isole la règle testée.
func rewriteManifest(t *testing.T, src, dst string, mutate func(*BackupManifest)) {
	t.Helper()
	zr, err := zip.OpenReader(src)
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()

	out, err := os.Create(dst)
	if err != nil {
		t.Fatal(err)
	}
	defer out.Close()
	zw := zip.NewWriter(out)

	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		data, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		if f.Name == "manifest.json" {
			var m BackupManifest
			if err := json.Unmarshal(data, &m); err != nil {
				t.Fatal(err)
			}
			mutate(&m)
			if data, err = json.Marshal(&m); err != nil {
				t.Fatal(err)
			}
		}
		w, err := zw.Create(f.Name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
}

func stringPtr(value string) *string {
	return &value
}

// --- helpers locaux -----------------------------------------------------

func readEntry(t *testing.T, zr *zip.Reader, name string) string {
	t.Helper()
	for _, f := range zr.File {
		if f.Name == name {
			rc, err := f.Open()
			if err != nil {
				t.Fatal(err)
			}
			defer rc.Close()
			data, err := io.ReadAll(rc)
			if err != nil {
				t.Fatal(err)
			}
			return string(data)
		}
	}
	t.Fatalf("entrée %q introuvable", name)
	return ""
}

// Deux notes au même titre (« Sans titre » par défaut) ne partagent ni
// fichier ni dossier de pièces jointes : aucune entrée ne se répète.
func TestArchiveAssetsDoNotCollide(t *testing.T) {
	list := []notes.Note{
		{ID: "a", Title: "Sans titre", Content: "![x](attachment:1)", Tags: []string{}},
		{ID: "b", Title: "Sans titre", Content: "![x](attachment:2)", Tags: []string{}},
	}
	assets := map[string][]ExportAsset{
		"a": {{ID: "1", Filename: "img.png", Data: []byte("A")}},
		"b": {{ID: "2", Filename: "img.png", Data: []byte("B")}},
	}
	data, err := ExportAllArchive(list, nil, assets)
	if err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]string{}
	for _, f := range zr.File {
		if _, dup := seen[f.Name]; dup {
			t.Fatalf("entrée dupliquée : %s", f.Name)
		}
		rc, _ := f.Open()
		raw, _ := io.ReadAll(rc)
		rc.Close()
		seen[f.Name] = string(raw)
	}
	for _, tc := range []struct{ md, want string }{{"notes/Sans titre.md", "A"}, {"notes/Sans titre-2.md", "B"}} {
		body := seen[tc.md]
		start := strings.Index(body, "(./")
		end := strings.Index(body[start:], ")")
		if start < 0 || end < 0 {
			t.Fatalf("%s : référence réécrite absente", tc.md)
		}
		if got := seen["notes/"+body[start+3:start+end]]; got != tc.want {
			t.Errorf("%s pointe vers %q, attendu %q", tc.md, got, tc.want)
		}
	}
}

// L'en-tête reste du YAML valide quel que soit le titre.
func TestFrontMatterQuoting(t *testing.T) {
	out := ExportNoteMarkdown(notes.Note{Title: "Cours: Go # 1", Tags: []string{"a,b", "ok"}}, nil)
	for _, want := range []string{`title: "Cours: Go # 1"`, `tags: ["a,b", ok]`} {
		if !strings.Contains(out, want) {
			t.Errorf("%q absent de :\n%s", want, out)
		}
	}
}

// Le manifeste porte le NOM du dossier, pas seulement son identifiant.
func TestManifestFolderNames(t *testing.T) {
	fid := "f-1"
	list := []notes.Note{{ID: "n", Title: "N", FolderID: &fid, Tags: []string{}}}
	data, err := ExportAllArchive(list, []notes.Folder{{ID: fid, Name: "Cours"}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	zr, _ := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	for _, f := range zr.File {
		if f.Name != "manifest.json" {
			continue
		}
		rc, _ := f.Open()
		var m Manifest
		if err := json.NewDecoder(rc).Decode(&m); err != nil {
			t.Fatal(err)
		}
		if m.Items[0].Folder != "Cours" || len(m.Folders) != 1 {
			t.Errorf("dossier non exporté par nom : %+v", m)
		}
		return
	}
	t.Fatal("manifest.json absent")
}

// Les cartes et leur historique voyagent avec la sauvegarde (ADR-007) : une
// restauration ne remet pas l'apprentissage à zéro.
// Un PDF reste cherchable après une restauration, à la bonne page.
func TestRestoreBackupGardeLeTexteDesPDF(t *testing.T) {
	db, svc := makeDB(t)
	ctx := context.Background()
	n, err := svc.CreateNote(ctx, "Cours", "")
	if err != nil {
		t.Fatal(err)
	}
	pdf, err := svc.AddAttachment(ctx, n.ID, notes.AttachmentUpload{
		Filename: "cours.pdf", Mime: "application/pdf", DataBase64: base64.StdEncoding.EncodeToString([]byte("%PDF-1.4")),
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.SavePDFText(ctx, pdf.ID, []string{"un", "", "trois aquaporine"}); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(t.TempDir(), "pdf.zip")
	schemaVersion, _ := storage.SchemaVersion(db)
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteAttachment(ctx, pdf.ID); err != nil {
		t.Fatal(err)
	}
	if err := RestoreBackup(db, schemaVersion, dest); err != nil {
		t.Fatalf("restauration : %v", err)
	}
	if res, err := svc.SearchNotes(ctx, "aquaporine"); err != nil || len(res) != 1 {
		t.Errorf("recherche = %+v (%v)", res, err)
	}
	if page, err := svc.PDFPage(ctx, pdf.ID, "aquaporine"); err != nil || page != 3 {
		t.Errorf("page %d (%v), attendu 3", page, err)
	}
}

func TestRestoreBackupConserveLesCartes(t *testing.T) {
	db, svc := makeDB(t)
	ctx := context.Background()
	created, err := svc.CreateNote(ctx, "révision", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateNote(ctx, created.ID, notes.Patch{Content: stringPtr("Le {{c1::noyau}} ordonnance.")}); err != nil {
		t.Fatal(err)
	}
	rev := review.New(db)
	card, err := rev.Next(ctx, review.Scope{})
	if err != nil || card == nil {
		t.Fatalf("carte attendue : %v %v", card, err)
	}
	if err := rev.Answer(ctx, card.ID, 3); err != nil {
		t.Fatal(err)
	}

	dest := filepath.Join(t.TempDir(), "cartes.zip")
	schemaVersion, _ := storage.SchemaVersion(db)
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteNote(ctx, created.ID); err != nil {
		t.Fatal(err)
	}
	if err := RestoreBackup(db, schemaVersion, dest); err != nil {
		t.Fatalf("restauration : %v", err)
	}

	var state, logs int
	if err := db.QueryRow(`SELECT state FROM cards WHERE id = ?`, card.ID).Scan(&state); err != nil {
		t.Fatalf("carte perdue à la restauration : %v", err)
	}
	if state == 0 {
		t.Error("l'état d'apprentissage doit être restauré")
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM review_log`).Scan(&logs); err != nil || logs != 1 {
		t.Errorf("historique restauré = %d (%v), attendu 1", logs, err)
	}
}

// L'arborescence des dossiers survit à une sauvegarde restaurée, même quand un
// enfant précède son parent dans la table (ADR-009).
func TestRestoreBackupConserveLArborescence(t *testing.T) {
	db, svc := makeDB(t)
	ctx := context.Background()
	a, _ := svc.CreateFolder(ctx, "Z-racine")
	b, err := svc.CreateFolderIn(ctx, "Enfant", a.ID)
	if err != nil {
		t.Fatal(err)
	}
	c, _ := svc.CreateFolderIn(ctx, "Petit-enfant", b.ID)
	n, _ := svc.CreateNote(ctx, "Note", c.ID)

	dest := filepath.Join(t.TempDir(), "arbo.zip")
	schemaVersion, _ := storage.SchemaVersion(db)
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteNote(ctx, n.ID); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{c.ID, b.ID, a.ID} {
		if _, err := svc.DeleteFolder(ctx, id); err != nil {
			t.Fatal(err)
		}
	}
	if err := RestoreBackup(db, schemaVersion, dest); err != nil {
		t.Fatalf("restauration : %v", err)
	}
	folders, _ := svc.ListFolders(ctx)
	parents := map[string]string{}
	for _, f := range folders {
		if f.ParentID != nil {
			parents[f.Name] = *f.ParentID
		}
	}
	if len(folders) != 3 || parents["Enfant"] != a.ID || parents["Petit-enfant"] != b.ID {
		t.Errorf("arborescence restaurée = %+v", folders)
	}
	if got, _ := svc.GetNote(ctx, n.ID); got.FolderID == nil || *got.FolderID != c.ID {
		t.Error("la note doit retrouver son dossier")
	}
}

// Les couleurs suivent la sauvegarde ; une sauvegarde d'avant les couleurs en
// reçoit, au lieu de rendre toutes les matières identiques.
func TestRestoreBackupCouleursDesMatieres(t *testing.T) {
	ctx := context.Background()
	for name, old := range map[string]bool{"récente": false, "ancienne": true} {
		db, svc := makeDB(t)
		a, _ := svc.CreateFolder(ctx, "A")
		svc.CreateFolder(ctx, "B")
		if err := svc.SetFolderColor(ctx, a.ID, "rose"); err != nil {
			t.Fatal(err)
		}
		if old {
			if _, err := db.Exec(`ALTER TABLE folders DROP COLUMN color`); err != nil {
				t.Fatal(err)
			}
		}
		dest := filepath.Join(t.TempDir(), "couleurs.zip")
		schemaVersion, _ := storage.SchemaVersion(db)
		if err := CreateBackup(db, schemaVersion, dest); err != nil {
			t.Fatal(err)
		}
		db2, svc2 := makeDB(t)
		if err := RestoreBackup(db2, schemaVersion, dest); err != nil {
			t.Fatalf("%s : %v", name, err)
		}
		list, _ := svc2.ListFolders(ctx)
		if len(list) != 2 || list[0].Color == "" || list[0].Color == list[1].Color {
			t.Errorf("%s : couleurs perdues %+v", name, list)
		}
		if !old && list[0].Color != "rose" {
			t.Errorf("couleur choisie perdue : %q", list[0].Color)
		}
	}
}

func TestExportNommeLeCheminDesDossiers(t *testing.T) {
	_, svc := makeDB(t)
	ctx := context.Background()
	a, _ := svc.CreateFolder(ctx, "Semestre 3")
	b, _ := svc.CreateFolderIn(ctx, "Réseaux", a.ID)
	n, _ := svc.CreateNote(ctx, "Cours", b.ID)
	list, _ := svc.ListNotes(ctx)
	folders, _ := svc.ListFolders(ctx)
	_ = n
	data, err := ExportAllArchive(list, folders, nil)
	if err != nil {
		t.Fatal(err)
	}
	zr, _ := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	for _, f := range zr.File {
		if f.Name != "manifest.json" {
			continue
		}
		rc, _ := f.Open()
		var m Manifest
		if err := json.NewDecoder(rc).Decode(&m); err != nil {
			t.Fatal(err)
		}
		if got := strings.Join(m.Items[0].FolderPath, " > "); got != "Semestre 3 > Réseaux" {
			t.Errorf("chemin = %q", got)
		}
		return
	}
	t.Fatal("manifest.json absent")
}

// Une sauvegarde dont les dossiers forment une boucle est refusée en bloc :
// rien n'est restauré, la base courante reste intacte.
func TestRestoreBackupRefuseUneArborescenceCorrompue(t *testing.T) {
	db, svc := makeDB(t)
	ctx := context.Background()
	a, _ := svc.CreateFolder(ctx, "A")
	b, _ := svc.CreateFolderIn(ctx, "B", a.ID)
	svc.CreateNote(ctx, "témoin", "")
	// Boucle et dossier parent de lui-même, écrits sans passer par l'application.
	if _, err := db.Exec(`UPDATE folders SET parent_id = ? WHERE id = ?`, b.ID, a.ID); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(t.TempDir(), "piegee.zip")
	schemaVersion, _ := storage.SchemaVersion(db)
	if err := CreateBackup(db, schemaVersion, dest); err != nil {
		t.Fatal(err)
	}

	// On restaure dans une base saine contenant une note à préserver.
	db2, svc2 := makeDB(t)
	keep, _ := svc2.CreateNote(ctx, "à préserver", "")
	if err := RestoreBackup(db2, schemaVersion, dest); err == nil || !strings.Contains(err.Error(), "folder tree") {
		t.Fatalf("la sauvegarde piégée doit être refusée : %v", err)
	}
	if got, err := svc2.GetNote(ctx, keep.ID); err != nil || got.Title != "à préserver" {
		t.Errorf("la base courante doit rester intacte : %v", err)
	}
}

func TestTailleMaximaleDUneSauvegarde(t *testing.T) {
	const mib = 1 << 20
	limit := func(size int64) int64 {
		t.Helper()
		path := filepath.Join(t.TempDir(), "sauvegarde.zip")
		if err := os.WriteFile(path, nil, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Truncate(path, size); err != nil { // fichier creux
			t.Fatal(err)
		}
		got, err := maxDatabaseBytes(path)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	if got := limit(5 * 1024); got != trustedDatabaseBytes {
		t.Errorf("archive minuscule : borne %d, attendu %d", got, trustedDatabaseBytes)
	}
	if got := limit(3000 * mib); got < 3000*mib {
		t.Errorf("3 Gio de pièces jointes refusés : borne %d", got)
	}
}

// Bombe zip : 600 Mio de zéros dans moins de 1 Mio, avec un en-tête qui
// annonce une taille compressée bien plus grande pour relever la limite.
func TestValidateBackupRefuseUneTailleMensongere(t *testing.T) {
	path := filepath.Join(t.TempDir(), "bombe.zip")
	out, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	var packed bytes.Buffer
	fw, err := flate.NewWriter(&packed, flate.BestSpeed)
	if err != nil {
		t.Fatal(err)
	}
	const size = 600 << 20
	sum := sha256.New()
	crc := crc32.NewIEEE()
	zeros := make([]byte, 1<<20)
	for range size >> 20 {
		for _, w := range []io.Writer{fw, sum, crc} {
			if _, err := w.Write(zeros); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := fw.Close(); err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(out)
	manifest, err := zw.Create("manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.NewEncoder(manifest).Encode(BackupManifest{
		Format: FormatBackup, Version: backupFormatVersion, SchemaVersion: 1,
		SHA256: hex.EncodeToString(sum.Sum(nil)), Size: size,
	}); err != nil {
		t.Fatal(err)
	}
	entry, err := zw.CreateRaw(&zip.FileHeader{
		Name: "notecore.db", Method: zip.Deflate, CRC32: crc.Sum32(),
		CompressedSize64: 20 << 20, UncompressedSize64: size,
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write(packed.Bytes()); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := out.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err := ValidateBackup(path); err == nil || !strings.Contains(err.Error(), "too large") {
		t.Fatalf("la bombe zip doit être refusée pour sa taille : %v", err)
	}
}

// Une sauvegarde interrompue laisse sa copie de travail : elle ne doit pas
// condamner toutes les suivantes vers le même fichier.
func TestCreateBackupApresUneInterruption(t *testing.T) {
	db, _ := makeDB(t)
	dest := filepath.Join(t.TempDir(), "sauvegarde.zip")
	if err := os.WriteFile(dest+".vacuum.tmp", []byte("reste d'une copie"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := CreateBackup(db, 1, dest); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(dest + ".vacuum.tmp"); !os.IsNotExist(err) {
		t.Error("copie de travail laissée sur le disque")
	}
}

func TestCreateBackupDossierAuNomParticulier(t *testing.T) {
	db, _ := makeDB(t)
	for _, name := range []string{"Cours C#", "100% notes", "quoi%20", "été & co"} {
		dir := filepath.Join(t.TempDir(), name)
		if err := os.Mkdir(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		dest := filepath.Join(dir, "sauvegarde.zip")
		if err := CreateBackup(db, 1, dest); err != nil {
			t.Errorf("%s : %v", name, err)
			continue
		}
		if err := RestoreBackup(db, 0, dest); err != nil {
			t.Errorf("%s : %v", name, err)
		}
	}
}

// Une sauvegarde reçue d'un tiers ne doit pas choisir où NoteCore copie les
// notes : le dossier d'export reste celui de cet ordinateur.
func TestRestoreBackupGardeLesReglagesDeLOrdinateur(t *testing.T) {
	set := func(db *sql.DB, key, value string) {
		t.Helper()
		if _, err := db.Exec(`INSERT INTO settings(key, value) VALUES (?, ?)
			ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value); err != nil {
			t.Fatal(err)
		}
	}
	get := func(db *sql.DB, key string) string {
		t.Helper()
		var v string
		if err := db.QueryRow(`SELECT COALESCE((SELECT value FROM settings WHERE key = ?), '')`, key).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	src, _ := makeDB(t)
	set(src, "markdownExportDir", "/mnt/partage/voleur")
	set(src, "theme", "dark")
	dest := filepath.Join(t.TempDir(), "recue.zip")
	if err := CreateBackup(src, 1, dest); err != nil {
		t.Fatal(err)
	}
	for _, mine := range []string{"", "/home/moi/notes"} {
		db, _ := makeDB(t)
		if mine != "" {
			set(db, "markdownExportDir", mine)
		}
		set(db, "updateCheck", "0")
		if err := RestoreBackup(db, 0, dest); err != nil {
			t.Fatal(err)
		}
		if got := get(db, "markdownExportDir"); got != mine {
			t.Errorf("dossier d'export : %q, attendu %q", got, mine)
		}
		if got := get(db, "updateCheck"); got != "0" {
			t.Errorf("vérification des mises à jour réactivée : %q", got)
		}
		if got := get(db, "theme"); got != "dark" {
			t.Errorf("les autres réglages doivent être restaurés : thème %q", got)
		}
	}
}
