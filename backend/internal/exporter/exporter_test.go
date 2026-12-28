package exporter

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"notecore/backend/internal/notes"
	"notecore/backend/internal/storage"
)

func newSvc(t *testing.T) *notes.Service {
	t.Helper()
	db, err := storage.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return notes.New(db)
}

func mustNote(t *testing.T, svc *notes.Service, title, content string) notes.Note {
	t.Helper()
	n, err := svc.CreateNote(context.Background(), title, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateNote(context.Background(), n.ID, notes.Patch{Content: &content}); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestSyncEcritLesNotes(t *testing.T) {
	svc := newSvc(t)
	mustNote(t, svc, "Cours algo", "# Intro\n\nDu contenu.")
	dir := t.TempDir()

	res, err := New(svc).Sync(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	if !res.Synced || res.Files != 1 {
		t.Fatalf("résultat inattendu : %+v", res)
	}
	raw, err := os.ReadFile(filepath.Join(dir, "Cours algo.md"))
	if err != nil {
		t.Fatal(err)
	}
	body := string(raw)
	if !strings.Contains(body, `title: "Cours algo"`) || !strings.Contains(body, "Du contenu.") {
		t.Fatalf("front-matter ou contenu absent : %q", body)
	}
	if _, err := os.Stat(filepath.Join(dir, ManifestName)); err != nil {
		t.Fatal("manifeste absent")
	}
}

func TestSyncMiroirDossiers(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	f, err := svc.CreateFolder(ctx, "Maths")
	if err != nil {
		t.Fatal(err)
	}
	n, err := svc.CreateNote(ctx, "Intégrales", f.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{Content: strPtrT("∫ x dx")}); err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	if _, err := New(svc).Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "Maths", "Intégrales.md")); err != nil {
		t.Fatalf("note non exportée dans son dossier : %v", err)
	}
}

func TestSyncSansDossier(t *testing.T) {
	res, err := New(newSvc(t)).Sync(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	if res.Synced {
		t.Fatal("sans dossier configuré, rien ne doit être synchronisé")
	}
}

func TestSyncIncrementalEtNettoyage(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	a := mustNote(t, svc, "Alpha", "un")
	b := mustNote(t, svc, "Bêta", "deux")
	dir := t.TempDir()
	s := New(svc)

	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}

	// Modification : le fichier est réécrit, le reste intact.
	if _, err := svc.UpdateNote(ctx, a.ID, notes.Patch{Content: strPtrT("un bis")}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(filepath.Join(dir, "Alpha.md"))
	if !strings.Contains(string(raw), "un bis") {
		t.Fatal("modification non répercutée")
	}

	// Suppression : le fichier disparaît, celui du voisin reste.
	if err := svc.DeleteNoteForever(ctx, b.ID); err != nil {
		// DeleteNoteForever exige la corbeille d'abord.
		if err := svc.DeleteNote(ctx, b.ID); err != nil {
			t.Fatal(err)
		}
		if err := svc.DeleteNoteForever(ctx, b.ID); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "Bêta.md")); !os.IsNotExist(err) {
		t.Fatal("fichier de la note supprimée toujours présent")
	}
	if _, err := os.Stat(filepath.Join(dir, "Alpha.md")); err != nil {
		t.Fatal("fichier de la note conservée disparu")
	}
}

func TestSyncNeTouchePasAuxEtrangers(t *testing.T) {
	svc := newSvc(t)
	mustNote(t, svc, "Note", "x")
	dir := t.TempDir()
	foreign := filepath.Join(dir, "mes-propres-notes.md")
	if err := os.WriteFile(foreign, []byte("à moi"), 0o644); err != nil {
		t.Fatal(err)
	}
	s := New(svc)
	if _, err := s.Sync(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sync(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(foreign)
	if err != nil || string(raw) != "à moi" {
		t.Fatal("un fichier .md étranger a été touché")
	}
}

func TestSanitize(t *testing.T) {
	cases := map[string]string{
		"Cours/été":                             "Cours-été",
		"  espaces  ":                           "espaces",
		"...":                                   "sans-titre",
		"a*b?c":                                 "a-b-c",
		"très long " + strings.Repeat("x", 100): "très long " + strings.Repeat("x", 70),
	}
	for in, want := range cases {
		if got := sanitize(in); got != want {
			t.Errorf("sanitize(%q) = %q, attendu %q", in, got, want)
		}
	}
}

func strPtrT(s string) *string { return &s }

// exportedBodies relit tous les .md du dossier, par nom de fichier.
func exportedBodies(t *testing.T, dir string) map[string]string {
	t.Helper()
	paths, err := filepath.Glob(filepath.Join(dir, "*.md"))
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, p := range paths {
		raw, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		out[filepath.Base(p)] = string(raw)
	}
	return out
}

func TestSyncTitresEnCollision(t *testing.T) {
	svc := newSvc(t)
	for i, title := range []string{"A", "A", "A-2", "Cours", "cours"} {
		mustNote(t, svc, title, "contenu "+string(rune('0'+i)))
	}
	dir := t.TempDir()
	if _, err := New(svc).Sync(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	files := exportedBodies(t, dir)
	seen := map[string]bool{}
	for name := range files {
		seen[strings.ToLower(name)] = true
	}
	if len(files) != 5 || len(seen) != 5 {
		t.Fatalf("5 notes doivent donner 5 fichiers distincts, même sans la casse : %v", files)
	}
}

func TestSyncNEcrasePasUnFichierDuMemeNom(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	n := mustNote(t, svc, "Cours", "ma note")
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "Cours.md"), []byte("à moi"), 0o644); err != nil {
		t.Fatal(err)
	}
	s := New(svc)
	for _, content := range []string{"ma note", "ma note modifiée"} {
		if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{Content: &content}); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Sync(ctx, dir); err != nil {
			t.Fatal(err)
		}
		files := exportedBodies(t, dir)
		if files["Cours.md"] != "à moi" {
			t.Fatalf("fichier de l'utilisateur écrasé : %q", files["Cours.md"])
		}
		if len(files) != 2 || !strings.Contains(files["Cours-2.md"], content) {
			t.Fatalf("la note doit rester dans Cours-2.md : %v", files)
		}
	}
	// La note disparaît : son fichier aussi, jamais celui de l'utilisateur.
	if err := svc.DeleteNote(ctx, n.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if files := exportedBodies(t, dir); len(files) != 1 || files["Cours.md"] != "à moi" {
		t.Fatalf("nettoyage incorrect : %v", files)
	}
}

func TestSyncRetrouveSesFichiersSansManifeste(t *testing.T) {
	svc := newSvc(t)
	mustNote(t, svc, "Cours", "x")
	dir := t.TempDir()
	s := New(svc)
	if _, err := s.Sync(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(dir, ManifestName)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sync(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	if files := exportedBodies(t, dir); len(files) != 1 {
		t.Fatalf("doublons après perte du manifeste : %v", files)
	}
}

// Un export qui échoue en route ne doit pas oublier ce qu'il a déjà écrit :
// à la passe suivante, ces fichiers passeraient pour ceux de l'utilisateur.
func TestSyncEchecPartielSansDoublon(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root ignore les permissions")
	}
	svc := newSvc(t)
	ctx := context.Background()
	alpha := mustNote(t, svc, "Alpha", "v0")
	folder, err := svc.CreateFolder(ctx, "Verrou")
	if err != nil {
		t.Fatal(err)
	}
	blocked := mustNote(t, svc, "Bloquée", "x")
	if _, err := svc.UpdateNote(ctx, blocked.ID, notes.Patch{FolderID: &folder.ID}); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	locked := filepath.Join(dir, "Verrou")
	if err := os.Mkdir(locked, 0o555); err != nil {
		t.Fatal(err)
	}
	s := New(svc)
	for _, content := range []string{"v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8"} {
		if _, err := svc.UpdateNote(ctx, alpha.ID, notes.Patch{Content: &content}); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Sync(ctx, dir); err == nil {
			t.Fatal("l'échec d'un fichier doit être signalé")
		}
	}
	if files := exportedBodies(t, dir); len(files) != 1 || !strings.Contains(files["Alpha.md"], "v8") {
		t.Fatalf("Alpha.md seul et à jour attendu : %v", files)
	}
}

// 80 caractères peuvent dépasser les 255 octets permis pour un nom de fichier.
func TestSyncTitreTropLongEnOctets(t *testing.T) {
	svc := newSvc(t)
	mustNote(t, svc, strings.Repeat("漢", 90), "chinois")
	mustNote(t, svc, strings.Repeat("🎓", 90), "emoji")
	dir := t.TempDir()
	if _, err := New(svc).Sync(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	if files := exportedBodies(t, dir); len(files) != 2 {
		t.Fatalf("2 fichiers attendus : %d", len(files))
	}
}

// Sous Linux, « cours.md » et « Cours.md » sont deux fichiers : posséder l'un
// ne donne aucun droit sur l'autre.
func TestSyncCasseDifferenteDUnFichierEtranger(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	n := mustNote(t, svc, "cours", "ma note")
	dir := t.TempDir()
	s := New(svc)
	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(dir, "COURS.md")); err == nil {
		t.Skip("système de fichiers insensible à la casse")
	}
	if err := os.WriteFile(filepath.Join(dir, "Cours.md"), []byte("à moi"), 0o644); err != nil {
		t.Fatal(err)
	}
	title := "Cours"
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{Title: &title}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	files := exportedBodies(t, dir)
	if files["Cours.md"] != "à moi" || !strings.Contains(files["Cours-2.md"], "ma note") || len(files) != 2 {
		t.Fatalf("fichier de l'utilisateur touché : %v", files)
	}
}

// Le dossier exporté peut venir d'ailleurs (clé USB, archive) avec un
// manifeste piégé : rien ne doit être supprimé hors de ce dossier, ni autre
// chose que des notes.
func TestSyncManifestePiege(t *testing.T) {
	svc := newSvc(t)
	mustNote(t, svc, "Cours", "x")
	root := t.TempDir()
	dir, outside := filepath.Join(root, "export"), filepath.Join(root, "dehors")
	for _, d := range []string{dir, outside, filepath.Join(root, "vide")} {
		if err := os.Mkdir(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	keep := []string{
		filepath.Join(outside, "precieux.md"),
		filepath.Join(outside, "lien.md"),
		filepath.Join(dir, "config.json"),
	}
	for _, p := range keep {
		if err := os.WriteFile(p, []byte("à garder"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	files := []string{"../dehors/precieux.md", keep[0], "config.json"}
	if err := os.Symlink(outside, filepath.Join(dir, "raccourci")); err == nil {
		files = append(files, "raccourci/lien.md")
	}
	m := manifest{Version: manifestVer, Files: files, Dirs: []string{"../vide"}}
	if err := os.WriteFile(filepath.Join(dir, ManifestName), mustJSON(m), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := New(svc).Sync(context.Background(), dir); err != nil {
		t.Fatal(err)
	}
	for _, p := range append(keep, filepath.Join(root, "vide")) {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("supprimé à tort : %v", err)
		}
	}
}

// Un lien posé dans le dossier exporté ne doit pas faire écrire ailleurs.
func TestSyncNEcritPasAuTraversDUnLien(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	mustNote(t, svc, "Alpha", "à la racine")
	folder, err := svc.CreateFolder(ctx, "Maths")
	if err != nil {
		t.Fatal(err)
	}
	n := mustNote(t, svc, "Lisezmoi", "dans Maths")
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{FolderID: &folder.ID}); err != nil {
		t.Fatal(err)
	}
	dir, outside := t.TempDir(), t.TempDir()
	victim := filepath.Join(outside, "bashrc")
	if err := os.WriteFile(victim, []byte("à moi"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(victim, filepath.Join(dir, ".notecore-export.tmp")); err != nil {
		t.Skip("liens symboliques indisponibles")
	}
	if err := os.Symlink(outside, filepath.Join(dir, "Maths")); err != nil {
		t.Fatal(err)
	}
	if _, err := New(svc).Sync(ctx, dir); err == nil {
		t.Error("le fichier refusé doit être signalé")
	}
	if got, err := os.ReadFile(victim); err != nil || string(got) != "à moi" {
		t.Errorf("fichier extérieur écrasé : %q %v", got, err)
	}
	if entries, err := os.ReadDir(outside); err != nil || len(entries) != 1 {
		t.Errorf("écriture hors du dossier : %v %v", entries, err)
	}
	if files := exportedBodies(t, dir); !strings.Contains(files["Alpha.md"], "à la racine") {
		t.Errorf("les autres notes doivent être exportées : %v", files)
	}
}

func TestSyncRetireLesDossiersVidesImbriques(t *testing.T) {
	svc := newSvc(t)
	ctx := context.Background()
	a, err := svc.CreateFolder(ctx, "A")
	if err != nil {
		t.Fatal(err)
	}
	b, err := svc.CreateFolderIn(ctx, "B", a.ID)
	if err != nil {
		t.Fatal(err)
	}
	n := mustNote(t, svc, "note", "x")
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{FolderID: &b.ID}); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	s := New(svc)
	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	root := ""
	if _, err := svc.UpdateNote(ctx, n.ID, notes.Patch{FolderID: &root}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Sync(ctx, dir); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "A")); !os.IsNotExist(err) {
		t.Error("dossier vide laissé en place")
	}
}
