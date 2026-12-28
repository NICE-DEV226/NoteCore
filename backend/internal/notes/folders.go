// Dossiers imbriqués, déplacement groupé (ADR-009). Règles de fond :
//   - ranger ne détruit jamais rien : supprimer un dossier remonte ses notes et
//     ses sous-dossiers d'un niveau ;
//   - le nom d'un dossier est unique parmi les dossiers de même parent ;
//   - un dossier ne peut pas être déplacé dans l'un de ses descendants ;
//   - un déplacement groupé est tout-ou-rien.
package notes

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"time"

	"notecore/backend/internal/lang"
)

// MaxFolderDepth borne la profondeur de l'arborescence : au-delà, elle ne se
// lit plus, et une boucle de données corrompues ne peut pas faire tourner à vide.
const MaxFolderDepth = 8

// ListFolders renvoie tous les dossiers (à plat, avec leur parent), triés par nom.
func (s *Service) ListFolders(ctx context.Context) ([]Folder, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, parent_id, name, color, created_at, updated_at FROM folders ORDER BY name COLLATE NOCASE`)
	if err != nil {
		return nil, lang.Errorf("reading the folders: %w", err)
	}
	defer rows.Close()

	out := make([]Folder, 0)
	for rows.Next() {
		var f Folder
		var parent sql.NullString
		if err := rows.Scan(&f.ID, &parent, &f.Name, &f.Color, &f.CreatedAt, &f.UpdatedAt); err != nil {
			return nil, lang.Errorf("scanning a folder: %w", err)
		}
		if parent.Valid {
			v := parent.String
			f.ParentID = &v
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

// folderParents lit « id → parent » dans la transaction donnée.
func folderParents(ctx context.Context, q interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}) (map[string]string, error) {
	rows, err := q.QueryContext(ctx, `SELECT id, COALESCE(parent_id, '') FROM folders`)
	if err != nil {
		return nil, lang.Errorf("reading the folders: %w", err)
	}
	defer rows.Close()
	parents := make(map[string]string)
	for rows.Next() {
		var id, parent string
		if err := rows.Scan(&id, &parent); err != nil {
			return nil, err
		}
		parents[id] = parent
	}
	return parents, rows.Err()
}

// depthOf compte les niveaux de la racine jusqu'à id (un dossier à la racine : 1).
func depthOf(parents map[string]string, id string) int {
	depth := 0
	for cur := id; cur != "" && depth <= MaxFolderDepth+1; cur = parents[cur] {
		depth++
	}
	return depth
}

// subtreeHeight : hauteur du sous-arbre de id (un dossier sans enfant : 1).
// Bornée : des données corrompues (une boucle, venue d'une sauvegarde piégée)
// ne peuvent pas la faire descendre sans fin ; au-delà de la profondeur
// maximale elle renvoie une valeur qui fait refuser l'opération.
func subtreeHeight(parents map[string]string, id string) int {
	return subtreeHeightAt(parents, id, 1)
}

func subtreeHeightAt(parents map[string]string, id string, depth int) int {
	if depth > MaxFolderDepth {
		return MaxFolderDepth + 1
	}
	best := depth
	for child, parent := range parents {
		if parent == id {
			if h := subtreeHeightAt(parents, child, depth+1); h > best {
				best = h
			}
			if best > MaxFolderDepth {
				return MaxFolderDepth + 1
			}
		}
	}
	return best
}

func isDescendant(parents map[string]string, candidate, ancestor string) bool {
	for cur, n := candidate, 0; cur != "" && n <= MaxFolderDepth+2; cur, n = parents[cur], n+1 {
		if cur == ancestor {
			return true
		}
	}
	return false
}

func uniqueFolderMessage(name string) error {
	return lang.Errorf("a folder “%s” already exists here (upper and lower case count as the same)", name)
}

// CreateFolder crée un dossier à la racine.
func (s *Service) CreateFolder(ctx context.Context, name string) (Folder, error) {
	return s.CreateFolderIn(ctx, name, "")
}

// CreateFolderIn crée un dossier dans parentID ("" = racine).
func (s *Service) CreateFolderIn(ctx context.Context, name, parentID string) (Folder, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return Folder{}, lang.Errorf("empty folder name")
	}
	parentID = strings.TrimSpace(parentID)

	if parentID != "" {
		parents, err := folderParents(ctx, s.db)
		if err != nil {
			return Folder{}, err
		}
		if _, ok := parents[parentID]; !ok {
			return Folder{}, lang.Errorf("parent folder %q not found", parentID)
		}
		if depthOf(parents, parentID) >= MaxFolderDepth {
			return Folder{}, lang.Errorf("maximum depth reached (%d levels)", MaxFolderDepth)
		}
	}

	now := time.Now().UTC().Format(time.RFC3339)
	f := Folder{ID: newID(), Name: name, CreatedAt: now, UpdatedAt: now}
	var parentArg any
	if parentID != "" {
		f.ParentID = &parentID
		parentArg = parentID
	} else {
		color, err := nextColor(ctx, s.db)
		if err != nil {
			return Folder{}, err
		}
		f.Color = color
	}
	if _, err := s.db.ExecContext(ctx,
		`INSERT INTO folders (id, parent_id, name, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
		f.ID, parentArg, f.Name, f.Color, f.CreatedAt, f.UpdatedAt); err != nil {
		if isUniqueConstraint(err) {
			return Folder{}, uniqueFolderMessage(name)
		}
		return Folder{}, lang.Errorf("creating a folder: %w", err)
	}
	return f, nil
}

// FolderColors : les couleurs de matière, dans l'ordre où elles sont attribuées.
var FolderColors = []string{"bleu", "rouge", "vert", "jaune", "violet", "turquoise", "orange", "rose"}

// nextColor choisit la couleur la moins portée par les dossiers racine.
func nextColor(ctx context.Context, q interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
}) (string, error) {
	rows, err := q.QueryContext(ctx, `SELECT color FROM folders WHERE parent_id IS NULL`)
	if err != nil {
		return "", lang.Errorf("reading the colors: %w", err)
	}
	defer rows.Close()
	used := map[string]int{}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			return "", lang.Errorf("reading the colors: %w", err)
		}
		used[c]++
	}
	best := FolderColors[0]
	for _, c := range FolderColors {
		if used[c] < used[best] {
			best = c
		}
	}
	return best, rows.Err()
}

// SetFolderColor change la couleur d'un dossier ; "" = celle du parent.
func (s *Service) SetFolderColor(ctx context.Context, id, color string) error {
	if color != "" && !slices.Contains(FolderColors, color) {
		return lang.Errorf("unknown color %q", color)
	}
	res, err := s.db.ExecContext(ctx, `UPDATE folders SET color = ? WHERE id = ?`, color, id)
	if err != nil {
		return lang.Errorf("folder color: %w", err)
	}
	if rows, _ := res.RowsAffected(); rows == 0 {
		return lang.Errorf("folder %q not found", id)
	}
	return nil
}

// RenameFolder préserve les notes : seul le nom change.
func (s *Service) RenameFolder(ctx context.Context, id, name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return lang.Errorf("empty folder name")
	}
	res, err := s.db.ExecContext(ctx,
		`UPDATE folders SET name = ?, updated_at = ? WHERE id = ?`,
		name, time.Now().UTC().Format(time.RFC3339), id)
	if err != nil {
		if isUniqueConstraint(err) {
			return uniqueFolderMessage(name)
		}
		return lang.Errorf("renaming the folder: %w", err)
	}
	if rows, _ := res.RowsAffected(); rows == 0 {
		return lang.Errorf("folder %q not found", id)
	}
	return nil
}

// MoveFolder place un dossier (et tout ce qu'il contient) sous newParentID ("" =
// racine). Refusé : vers lui-même ou l'un de ses descendants, au-delà de la
// profondeur maximale, ou si un dossier de même nom existe déjà à destination.
func (s *Service) MoveFolder(ctx context.Context, id, newParentID string) error {
	newParentID = strings.TrimSpace(newParentID)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return lang.Errorf("moving the folder: %w", err)
	}
	defer tx.Rollback()

	parents, err := folderParents(ctx, tx)
	if err != nil {
		return err
	}
	if _, ok := parents[id]; !ok {
		return lang.Errorf("folder %q not found", id)
	}
	if newParentID != "" {
		if _, ok := parents[newParentID]; !ok {
			return lang.Errorf("destination folder %q not found", newParentID)
		}
		if newParentID == id || isDescendant(parents, newParentID, id) {
			return lang.New("a folder cannot be moved into itself or one of its subfolders")
		}
		if depthOf(parents, newParentID)+subtreeHeight(parents, id) > MaxFolderDepth {
			return lang.Errorf("maximum depth exceeded (%d levels)", MaxFolderDepth)
		}
	}
	if parents[id] == newParentID {
		return nil // déjà à cet endroit
	}

	var parentArg any
	if newParentID != "" {
		parentArg = newParentID
	}
	if _, err := tx.ExecContext(ctx, `UPDATE folders SET parent_id = ?, updated_at = ? WHERE id = ?`,
		parentArg, time.Now().UTC().Format(time.RFC3339), id); err != nil {
		if isUniqueConstraint(err) {
			var name string
			_ = tx.QueryRowContext(ctx, `SELECT name FROM folders WHERE id = ?`, id).Scan(&name)
			return uniqueFolderMessage(name)
		}
		return lang.Errorf("moving the folder: %w", err)
	}
	return tx.Commit()
}

// DeleteFolder ne détruit jamais rien (cahier des charges §3.2) : les notes
// du dossier et ses sous-dossiers montent d'un niveau, chez le parent (ou à la
// racine s'il n'en a pas). Renvoie les notes déplacées, avec leur nouveau
// dossier, pour l'interface.
func (s *Service) DeleteFolder(ctx context.Context, folderID string) ([]Note, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, lang.Errorf("starting to delete the folder: %w", err)
	}
	defer tx.Rollback()

	var parent sql.NullString
	err = tx.QueryRowContext(ctx, `SELECT parent_id FROM folders WHERE id = ?`, folderID).Scan(&parent)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, lang.Errorf("folder %q not found", folderID)
	}
	if err != nil {
		return nil, lang.Errorf("reading the folder: %w", err)
	}

	// Inventaire avant suppression (règle : aucune perte silencieuse).
	moved, err := listNotesByFolderInTx(ctx, tx, folderID)
	if err != nil {
		return nil, err
	}

	var parentArg any
	if parent.Valid {
		parentArg = parent.String
	}
	// Les sous-dossiers montent d'un niveau. Un nom déjà pris chez le parent
	// ferait échouer l'opération : on le dit, plutôt que de renommer en silence.
	if _, err := tx.ExecContext(ctx, `UPDATE folders SET parent_id = ? WHERE parent_id = ?`, parentArg, folderID); err != nil {
		if isUniqueConstraint(err) {
			return nil, lang.New("a subfolder has the same name as a folder one level up: rename one of them before deleting this folder")
		}
		return nil, lang.Errorf("moving the subfolders up: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `UPDATE notes SET folder_id = ? WHERE folder_id = ?`, parentArg, folderID); err != nil {
		return nil, lang.Errorf("moving the notes up: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM folders WHERE id = ?`, folderID); err != nil {
		return nil, lang.Errorf("deleting the folder: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return nil, lang.Errorf("committing the folder deletion: %w", err)
	}
	for i := range moved {
		if parent.Valid {
			v := parent.String
			moved[i].FolderID = &v
		} else {
			moved[i].FolderID = nil
		}
	}
	return moved, nil
}

// MoveNotes range plusieurs notes dans un dossier ("" = sans dossier), tout ou
// rien. Ranger ne modifie pas la date de modification des notes.
func (s *Service) MoveNotes(ctx context.Context, noteIDs []string, folderID string) error {
	if len(noteIDs) == 0 {
		return nil
	}
	if len(noteIDs) > 5000 {
		return lang.New("too many notes at once (5000 at most)")
	}
	folderID = strings.TrimSpace(folderID)

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return lang.Errorf("moving the notes: %w", err)
	}
	defer tx.Rollback()

	var folderArg any
	if folderID != "" {
		exists, err := folderExists(ctx, tx, folderID)
		if err != nil {
			return err
		}
		if !exists {
			return lang.Errorf("folder %q not found", folderID)
		}
		folderArg = folderID
	}
	for _, id := range noteIDs {
		res, err := tx.ExecContext(ctx, `UPDATE notes SET folder_id = ? WHERE id = ?`, folderArg, id)
		if err != nil {
			return lang.Errorf("moving the note %q: %w", id, err)
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return lang.Errorf("note %q not found: nothing was moved", id)
		}
	}
	return tx.Commit()
}

// --- modèles de matière (ADR-009) ---------------------------------------------

// FolderSpec décrit un dossier à créer, avec ses sous-dossiers : la structure
// d'un modèle (« Réseaux » avec Cours, TD, TP, Révisions…).
type FolderSpec struct {
	Name     string       `json:"name"`
	Children []FolderSpec `json:"children,omitempty"`
}

// TreeResult dit ce que l'application d'un modèle a réellement fait.
type TreeResult struct {
	Created []Folder `json:"created"`
	// Existing : dossiers déjà présents au bon endroit, réutilisés tels quels.
	Existing int `json:"existing"`
	// RootIDs : identifiants des dossiers de premier niveau du modèle.
	RootIDs []string `json:"rootIds"`
}

const (
	maxTreeNodes  = 200
	maxFolderName = 100
)

// specHeight : hauteur de la structure (un dossier seul : 1), bornée.
func specHeight(specs []FolderSpec, depth int) int {
	best := depth
	if depth > MaxFolderDepth+1 {
		return depth
	}
	for _, sp := range specs {
		if h := specHeight(sp.Children, depth+1); h > best {
			best = h
		}
	}
	if len(specs) == 0 {
		return depth - 1
	}
	return best
}

func countSpecs(specs []FolderSpec) int {
	n := 0
	for _, sp := range specs {
		n += 1 + countSpecs(sp.Children)
	}
	return n
}

func validateSpecs(specs []FolderSpec) error {
	for _, sp := range specs {
		name := strings.TrimSpace(sp.Name)
		switch {
		case name == "":
			return lang.New("a folder of the template has no name")
		case len([]rune(name)) > maxFolderName:
			return lang.Errorf("the name “%.30s…” is longer than %d characters", name, maxFolderName)
		}
		if err := validateSpecs(sp.Children); err != nil {
			return err
		}
	}
	return nil
}

// CreateFolderTree applique un modèle : crée la structure sous parentID ("" =
// racine), en UNE transaction (tout ou rien). Un dossier de même nom déjà
// présent au même endroit est réutilisé, pas dupliqué : appliquer le même modèle
// deux fois complète la structure sans rien casser.
func (s *Service) CreateFolderTree(ctx context.Context, parentID string, specs []FolderSpec) (TreeResult, error) {
	var res TreeResult
	if len(specs) == 0 {
		return res, lang.New("the template is empty")
	}
	if err := validateSpecs(specs); err != nil {
		return res, err
	}
	if n := countSpecs(specs); n > maxTreeNodes {
		return res, lang.Errorf("template too large (%d folders, %d at most)", n, maxTreeNodes)
	}
	parentID = strings.TrimSpace(parentID)

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return res, lang.Errorf("creating the template: %w", err)
	}
	defer tx.Rollback()

	parents, err := folderParents(ctx, tx)
	if err != nil {
		return res, err
	}
	base := 0
	if parentID != "" {
		if _, ok := parents[parentID]; !ok {
			return res, lang.Errorf("parent folder %q not found", parentID)
		}
		base = depthOf(parents, parentID)
	}
	if base+specHeight(specs, 1) > MaxFolderDepth {
		return res, lang.Errorf("maximum depth exceeded (%d levels): choose a folder higher up", MaxFolderDepth)
	}

	now := time.Now().UTC().Format(time.RFC3339)
	var build func(parent string, nodes []FolderSpec, top bool) error
	build = func(parent string, nodes []FolderSpec, top bool) error {
		for _, sp := range nodes {
			name := strings.TrimSpace(sp.Name)
			var id string
			err := tx.QueryRowContext(ctx,
				`SELECT id FROM folders WHERE COALESCE(parent_id, '') = ? AND name = ? COLLATE NOCASE`,
				parent, name).Scan(&id)
			switch {
			case err == nil:
				res.Existing++
			case errors.Is(err, sql.ErrNoRows):
				id = newID()
				var parentArg any
				f := Folder{ID: id, Name: name, CreatedAt: now, UpdatedAt: now}
				if parent != "" {
					parentArg = parent
					p := parent
					f.ParentID = &p
				} else if f.Color, err = nextColor(ctx, tx); err != nil {
					return err
				}
				if _, err := tx.ExecContext(ctx,
					`INSERT INTO folders (id, parent_id, name, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
					id, parentArg, name, f.Color, now, now); err != nil {
					return lang.Errorf("creating the folder “%s”: %w", name, err)
				}
				res.Created = append(res.Created, f)
			default:
				return lang.Errorf("reading the folders: %w", err)
			}
			if top {
				res.RootIDs = append(res.RootIDs, id)
			}
			if err := build(id, sp.Children, false); err != nil {
				return err
			}
		}
		return nil
	}
	if err := build(parentID, specs, true); err != nil {
		return TreeResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return TreeResult{}, lang.Errorf("creating the template: %w", err)
	}
	return res, nil
}
