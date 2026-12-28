// Package exporter maintient un dossier Markdown miroir des notes :
// chaque note devient un .md (avec les dossiers NoteCore comme
// sous-dossiers), dans UN SEUL SENS — NoteCore est la source de vérité,
// les fichiers produits ne sont jamais relus ni écrasés par l'utilisateur.
//
// Sureté : seuls les fichiers listés dans le manifeste
// (.notecore-export.json) sont jamais supprimés ni réécrits — un .md étranger
// dans le dossier n'est pas touché, même s'il porte le nom d'une note. Les écritures sont atomiques (fichier
// temporaire + renommage) et un contenu inchangé n'est pas réécrit, pour
// que git et les outils d'indexation ne voient pas de bruit.
package exporter

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"

	"notecore/backend/internal/lang"
	"notecore/backend/internal/notes"
)

// ManifestName est le fichier témoin posé à la racine du dossier exporté :
// il liste les chemins que NoteCore a écrits, pour savoir lesquels il
// peut effacer lors d'une synchronisation suivante.
const ManifestName = ".notecore-export.json"

const (
	maxNameLen = 80 // runes, pour rester lisible
	// Un nom de fichier est limité à 255 octets ; marge pour « -2.md ».
	maxNameBytes = 239
	manifestVer  = 1
)

// Result résume une synchronisation pour l'interface.
type Result struct {
	Dir    string `json:"dir"`
	Files  int    `json:"files"`
	Synced bool   `json:"synced"` // false quand le dossier n'est pas configuré
}

// Service synchronise la base vers un dossier, à la demande (debounce
// côté bindings). Une seule synchronisation à la fois.
type Service struct {
	svc *notes.Service
	sem chan struct{}
}

func New(svc *notes.Service) *Service {
	return &Service{svc: svc, sem: make(chan struct{}, 1)}
}

// Sync réécrit le miroir complet du dossier : fichiers manquants ou
// modifiés, fichiers devenus inutiles retirés (ceux du manifeste
// précédent seulement). Sans dossier configuré, c'est un no-op.
func (s *Service) Sync(ctx context.Context, dir string) (Result, error) {
	res := Result{Dir: dir}
	if strings.TrimSpace(dir) == "" {
		return res, nil
	}
	select {
	case s.sem <- struct{}{}:
		defer func() { <-s.sem }()
	default:
		// Une synchro tourne déjà : la suivante repartira du même état
		// final, inutile d'empiler.
		return Result{Dir: dir, Synced: true}, nil
	}

	all, err := s.svc.ListNotes(ctx)
	if err != nil {
		return res, lang.Errorf("export: reading the notes: %w", err)
	}
	folders, err := s.svc.ListFolders(ctx)
	if err != nil {
		return res, lang.Errorf("export: reading the folders: %w", err)
	}

	if err := os.MkdirAll(dir, 0o755); err != nil {
		return res, lang.Errorf("export: creating the folder: %w", err)
	}
	// Tout passe par `root` : un chemin du manifeste ou un lien posé dans le
	// dossier, qui peut venir d'un tiers, ne mène jamais au-dehors.
	root, err := os.OpenRoot(dir)
	if err != nil {
		return res, lang.Errorf("export: opening the folder: %w", err)
	}
	defer root.Close()

	oldManifest, err := readManifest(root)
	if err != nil {
		return res, err
	}
	// Un fichier présent mais absent du manifeste appartient à l'utilisateur :
	// la note prend un autre nom. Un contenu identique vient d'un export dont
	// le manifeste s'est perdu, il est repris tel quel.
	foreign := func(rel, body string) bool {
		info, err := root.Lstat(filepath.FromSlash(rel))
		if err != nil || sameFile(root, rel, body) {
			return false
		}
		return !slices.ContainsFunc(oldManifest.Files, func(old string) bool {
			if old == rel {
				return true
			}
			if !strings.EqualFold(old, rel) {
				return false
			}
			// Seule la casse change : un même fichier sous Windows et macOS,
			// deux fichiers distincts sous Linux.
			oldInfo, err := root.Lstat(filepath.FromSlash(old))
			return err == nil && os.SameFile(oldInfo, info)
		})
	}

	targets, dirs, err := plan(all, folders, foreign)
	if err != nil {
		return res, err
	}

	// Les fichiers à venir sont déclarés avant d'être écrits : après une
	// interruption, la passe suivante les reconnaît au lieu de les prendre
	// pour des fichiers de l'utilisateur et d'en créer d'autres à côté.
	next := manifest{Version: manifestVer, Files: sortedKeys(targets), Dirs: sortedDirKeys(dirs)}
	if !containsAll(oldManifest.Files, next.Files) {
		during := next
		during.Files = append(slices.Clone(next.Files), oldManifest.Files...)
		during.Dirs = append(slices.Clone(next.Dirs), oldManifest.Dirs...)
		if err := writeManifest(root, during); err != nil {
			return res, err
		}
	}

	for _, rel := range oldManifest.Files {
		if _, keep := targets[rel]; !keep && strings.HasSuffix(rel, ".md") {
			// Le fichier n'est plus produit : il figurait dans notre
			// manifeste, donc il est bien à nous — on peut l'effacer.
			_ = root.Remove(filepath.FromSlash(rel))
		}
	}
	// Ordre inverse : « A/B » avant « A », qui n'est vide qu'ensuite.
	slices.Sort(oldManifest.Dirs)
	for _, d := range slices.Backward(oldManifest.Dirs) {
		if _, keep := dirs[d]; !keep {
			// Remove échoue sur un dossier non vide — jamais destructif.
			_ = root.Remove(filepath.FromSlash(d))
		}
	}

	for d := range dirs {
		// Un échec se verra à l'écriture des fichiers de ce dossier.
		_ = root.MkdirAll(filepath.FromSlash(d), 0o755)
	}

	// Un fichier bloqué (verrou, droits) n'empêche pas les autres d'être à jour.
	failed, firstErr := 0, error(nil)
	for _, rel := range next.Files {
		body := targets[rel]
		if sameFile(root, rel, body) {
			continue
		}
		if err := writeAtomic(root, rel, body); err != nil {
			failed++
			if firstErr == nil {
				firstErr = fmt.Errorf("%s: %w", rel, err)
			}
		}
	}

	// Le manifeste oublie les fichiers retirés.
	if err := writeManifest(root, next); err != nil {
		return res, err
	}

	if failed > 0 {
		return res, lang.Errorf("export: %d file(s) not written, including %w", failed, firstErr)
	}

	res.Files = len(targets)
	res.Synced = true
	return res, nil
}

// --- planification -----------------------------------------------------------

// plan calcule les chemins cibles (relatifs, séparateur « / ») et l'ensemble
// des dossiers nécessaires. Les noms de fichiers et de dossiers sont
// désambiguïsés de façon déterministe (tri titre puis identifiant) pour que
// deux synchronisations successives ne renomment rien sans raison.
// `foreign` signale un chemin occupé par un fichier de l'utilisateur.
func plan(all []notes.Note, folders []notes.Folder, foreign func(rel, body string) bool) (map[string]string, map[string]bool, error) {
	byID := make(map[string]notes.Folder, len(folders))
	for _, f := range folders {
		byID[f.ID] = f
	}
	// Chemin de dossiers pour chaque dossier : []string de segments déjà
	// sanitizés, nil pour la racine.
	folderPath := make(map[string][]string, len(folders))
	var resolve func(id string, visiting map[string]bool) ([]string, bool)
	resolve = func(id string, visiting map[string]bool) ([]string, bool) {
		if id == "" {
			return nil, true
		}
		if visiting[id] {
			return nil, false // cycle de dossiers : jamais produit par l'UI
		}
		if p, ok := folderPath[id]; ok {
			return p, true
		}
		f, ok := byID[id]
		if !ok {
			return nil, true // dossier disparu : note à la racine
		}
		visiting[id] = true
		defer delete(visiting, id)
		parent, ok := resolve(strPtr(f.ParentID), visiting)
		if !ok {
			return nil, false
		}
		p := append(append([]string{}, parent...), sanitize(f.Name))
		folderPath[id] = p
		return p, true
	}

	dirs := map[string]bool{".": true}
	type item struct {
		relDir string
		base   string
		id     string
		title  string
		body   string
	}
	items := make([]item, 0, len(all))
	for _, n := range all {
		if n.DeletedAt != nil {
			continue // la corbeille n'est pas exportée
		}
		segs, ok := resolve(strPtr(n.FolderID), map[string]bool{})
		if !ok {
			return nil, nil, lang.Errorf("export: invalid folder tree")
		}
		for i := range segs {
			dirs[strings.Join(segs[:i+1], "/")] = true
		}
		relDir := strings.Join(segs, "/")
		items = append(items, item{relDir: relDir, base: sanitize(n.Title), id: n.ID, title: n.Title, body: render(n)})
	}

	// Dédoublonnage déterministe par dossier : tri (titre, id), le premier
	// garde le nom nu, les suivants reçoivent -2, -3…
	sort.SliceStable(items, func(i, j int) bool {
		if items[i].relDir != items[j].relDir {
			return items[i].relDir < items[j].relDir
		}
		li, lj := strings.ToLower(items[i].title), strings.ToLower(items[j].title)
		if li != lj {
			return li < lj
		}
		return items[i].id < items[j].id
	})

	targets := make(map[string]string, len(items))
	// En minuscules : Windows et macOS confondent « Cours.md » et « cours.md ».
	used := make(map[string]bool, len(items))
	for _, it := range items {
		stem := it.base
		if it.relDir != "" {
			stem = it.relDir + "/" + it.base
		}
		rel := stem + ".md"
		for i := 2; used[strings.ToLower(rel)] || foreign(rel, it.body); i++ {
			rel = fmt.Sprintf("%s-%d.md", stem, i)
		}
		used[strings.ToLower(rel)] = true
		targets[rel] = it.body
	}
	return targets, dirs, nil
}

// render produit le fichier : front-matter YAML minimal (relu par
// ParseMarkdown à l'import) puis le contenu brut de la note.
func render(n notes.Note) string {
	var b strings.Builder
	b.WriteString("---\n")
	b.WriteString("title: " + yamlQuote(n.Title) + "\n")
	if len(n.Tags) > 0 {
		b.WriteString("tags: [")
		for i, t := range n.Tags {
			if i > 0 {
				b.WriteString(", ")
			}
			b.WriteString(yamlQuote(t))
		}
		b.WriteString("]\n")
	}
	b.WriteString("---\n")
	b.WriteString(strings.TrimRight(n.Content, "\n"))
	b.WriteString("\n")
	return b.String()
}

// yamlQuote produit une chaîne entre guillemets compatible avec
// l'unquote/splitList de share.ParseMarkdown : « \ » et « " » échappés.
func yamlQuote(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `"`, `\"`)
	return `"` + s + `"`
}

var unsafeName = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]`)

// sanitize borne un nom de fichier ou de dossier : séparateurs et
// caractères interdits retirés, bords nettoyés, longueur plafonnée.
// « . » et « .. » sont refusés (un nom qui ne devient rien après
// nettoyage donne « sans-titre » / « sans-dossier »).
func sanitize(name string) string {
	s := unsafeName.ReplaceAllString(name, "-")
	s = strings.Trim(s, " .")
	s = strings.TrimRight(s, ".")
	if s == "" {
		return "sans-titre"
	}
	r := []rune(s)
	cut := min(len(r), maxNameLen)
	for len(string(r[:cut])) > maxNameBytes {
		cut--
	}
	if cut < len(r) {
		s = strings.TrimRight(string(r[:cut]), " .-")
		if s == "" {
			s = "sans-titre"
		}
	}
	return s
}

func strPtr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// --- fichiers ----------------------------------------------------------------

func sameFile(root *os.Root, rel, body string) bool {
	existing, err := root.ReadFile(filepath.FromSlash(rel))
	if err != nil {
		return false
	}
	return string(existing) == body
}

// writeAtomic écrit via un temporaire dans le même dossier puis renomme :
// un lecteur ne voit jamais un fichier à moitié écrit.
func writeAtomic(root *os.Root, rel, body string) error {
	path := filepath.FromSlash(rel)
	// Nom fixe : ajouté au nom final, un suffixe dépasserait la limite. Le
	// reste d'une passe interrompue, ou un lien posé là, est d'abord retiré.
	tmp := filepath.Join(filepath.Dir(path), ".notecore-export.tmp")
	_ = root.Remove(tmp)
	out, err := root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return err
	}
	_, err = out.WriteString(body)
	if closeErr := out.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = root.Rename(tmp, path)
	}
	if err != nil {
		_ = root.Remove(tmp)
	}
	return err
}

type manifest struct {
	Version int      `json:"version"`
	Files   []string `json:"files"`
	Dirs    []string `json:"dirs"`
}

func readManifest(root *os.Root) (manifest, error) {
	var m manifest
	raw, err := root.ReadFile(ManifestName)
	if os.IsNotExist(err) {
		return m, nil
	}
	if err != nil {
		return m, lang.Errorf("export: unreadable manifest: %w", err)
	}
	if err := json.Unmarshal(raw, &m); err != nil || m.Version != manifestVer {
		// Manifeste corrompu ou d'une autre version : on ne touche à rien —
		// mieux vaut laisser des fichiers en trop qu'en effacer à tort.
		return manifest{}, nil
	}
	return m, nil
}

func writeManifest(root *os.Root, m manifest) error {
	if err := writeAtomic(root, ManifestName, string(mustJSON(m))); err != nil {
		return lang.Errorf("export: manifest: %w", err)
	}
	return nil
}

// containsAll : `sorted` (triée) contient-elle tous ces chemins ?
func containsAll(sorted, wanted []string) bool {
	return !slices.ContainsFunc(wanted, func(rel string) bool {
		_, found := slices.BinarySearch(sorted, rel)
		return !found
	})
}

func mustJSON(v any) []byte {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return []byte("{}")
	}
	return append(b, '\n')
}

func sortedKeys(m map[string]string) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func sortedDirKeys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
