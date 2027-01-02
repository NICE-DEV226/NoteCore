// Extensions de transfert de la facade bindings : export Markdown,
// export multiple (archive), sauvegarde et validation de backup.
// Les chemins de destination sont choisis par les dialogs système
// (ARCHITECTURE.md §7) — jamais construits depuis une entrée libre.
package bindings

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
	"time"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"notecore/backend/internal/lang"
	"notecore/backend/internal/notes"
	"notecore/backend/internal/storage"
	"notecore/backend/internal/transfer"
)

// exportBudgetBytes borne le volume de pièces jointes chargées en mémoire
// pour un export multi-notes (même ordre de grandeur que les paquets de
// partage : 256 Mio).
const exportBudgetBytes = 256 << 20

// --- export ----------------------------------------------------------

// ExportNote écrit une note en Markdown autonome, destination choisie
// par le dialog système. Les pièces jointes sont écrites dans un dossier
// frère `<nom>-assets/` et les références `attachment:<id>` réécrites en
// chemins relatifs, pour que le Markdown reste lisible sans NoteCore.
// Renvoie false si l'utilisateur annule.
func (n *NoteCore) ExportNote(id string) (bool, error) {
	if id == "" {
		return false, lang.Errorf("note to export not specified")
	}
	note, err := n.svc.GetNote(n.callContext(), id)
	if err != nil {
		return false, err
	}
	if err := checkExportBudget(n, note.ID); err != nil {
		return false, err
	}
	assets, err := n.exportAssetsFor(note.ID)
	if err != nil {
		return false, err
	}
	writes, refs := transfer.ExportAttachmentPlan(note.Title, assets)
	markdown := transfer.ExportNoteMarkdown(note, refs)

	path, err := wailsruntime.SaveFileDialog(n.callContext(), wailsruntime.SaveDialogOptions{
		DefaultDirectory: dialogFolder(),
		Title:            lang.T("Export the note as Markdown"),
		DefaultFilename:  transfer.SanitizeFilename(note.Title) + ".md",
		Filters: []wailsruntime.FileFilter{
			{DisplayName: "Markdown (*.md)", Pattern: "*.md"},
		},
	})
	if err != nil {
		return false, lang.Errorf("save dialog: %w", err)
	}
	if path == "" {
		return false, nil // annulé : ni écriture, ni erreur
	}
	if err := os.WriteFile(path, []byte(markdown), 0o600); err != nil {
		return false, lang.Errorf("writing the export: %w", err)
	}
	if err := writeExportAssets(filepath.Dir(path), writes); err != nil {
		return false, err
	}
	return true, nil
}

// ExportAllNotes archive toutes les notes (Markdown + pièces jointes +
// manifeste).
func (n *NoteCore) ExportAllNotes() (bool, error) {
	list, err := n.svc.ListNotes(n.callContext())
	if err != nil {
		return false, err
	}
	if len(list) == 0 {
		return false, lang.Errorf("no note to export")
	}

	// Contrôle pré-vol : les tailles des pièces jointes sont lues en
	// métadonnées seules, AVANT de charger le moindre octet en mémoire.
	// Sans cette borne, un export de grosses pièces jointes chargerait
	// tout en RAM avant même de découvrir que l'archive est trop grosse.
	if err := checkExportBudgetIDs(n, list); err != nil {
		return false, err
	}

	assetsByNote := make(map[string][]transfer.ExportAsset, len(list))
	for _, note := range list {
		assets, err := n.exportAssetsFor(note.ID)
		if err != nil {
			return false, err
		}
		if len(assets) > 0 {
			assetsByNote[note.ID] = assets
		}
	}

	folders, err := n.svc.ListFolders(n.callContext())
	if err != nil {
		return false, err
	}
	data, err := transfer.ExportAllArchive(list, folders, assetsByNote)
	if err != nil {
		return false, err
	}

	path, err := wailsruntime.SaveFileDialog(n.callContext(), wailsruntime.SaveDialogOptions{
		DefaultDirectory: dialogFolder(),
		Title:            lang.T("Export all notes"),
		DefaultFilename:  transfer.SuggestedExportName(),
		Filters: []wailsruntime.FileFilter{
			{DisplayName: lang.T("Export archive (*.zip)"), Pattern: "*.zip"},
		},
	})
	if err != nil {
		return false, lang.Errorf("save dialog: %w", err)
	}
	if path == "" {
		return false, nil // annulé
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		return false, lang.Errorf("writing the archive: %w", err)
	}
	return true, nil
}

// checkExportBudget refuse l'export d'une note si ses pièces jointes
// dépassent la borne, en lisant les tailles seules (métadonnées) : le pic
// mémoire reste borné au lieu de dépendre du volume stocké en base.
func checkExportBudget(n *NoteCore, noteID string) error {
	atts, err := n.svc.ListAttachments(n.callContext(), noteID)
	if err != nil {
		return err
	}
	var total int64
	for _, a := range atts {
		total += a.Size
	}
	if total > exportBudgetBytes {
		return lang.Errorf("attachments too large for one export (%d MiB at most)", exportBudgetBytes>>20)
	}
	return nil
}

func checkExportBudgetIDs(n *NoteCore, list []notes.Note) error {
	var total int64
	for _, note := range list {
		atts, err := n.svc.ListAttachments(n.callContext(), note.ID)
		if err != nil {
			return err
		}
		for _, a := range atts {
			total += a.Size
			if total > exportBudgetBytes {
				return lang.Errorf("attachments too large for one export (%d MiB at most)", exportBudgetBytes>>20)
			}
		}
	}
	return nil
}

// exportAssetsFor rassemble les octets des pièces jointes d'une note.
func (n *NoteCore) exportAssetsFor(noteID string) ([]transfer.ExportAsset, error) {
	list, err := n.svc.ListAttachments(n.callContext(), noteID)
	if err != nil {
		return nil, err
	}
	assets := make([]transfer.ExportAsset, 0, len(list))
	for _, a := range list {
		data, err := n.svc.GetAttachmentData(n.callContext(), a.ID)
		if err != nil {
			return nil, err
		}
		raw, err := base64.StdEncoding.DecodeString(data.DataBase64)
		if err != nil {
			return nil, lang.Errorf("unreadable attachment %q: %w", a.Filename, err)
		}
		assets = append(assets, transfer.ExportAsset{ID: a.ID, Filename: a.Filename, Data: raw})
	}
	return assets, nil
}

// writeExportAssets écrit les pièces jointes d'un export de note dans le
// dossier de destination (création atomique du dossier au besoin).
func writeExportAssets(baseDir string, writes []transfer.AttachmentWrite) error {
	for _, w := range writes {
		full := filepath.Join(baseDir, filepath.FromSlash(w.Path))
		if err := os.MkdirAll(filepath.Dir(full), 0o700); err != nil {
			return lang.Errorf("creating the attachments folder: %w", err)
		}
		if err := os.WriteFile(full, w.Data, 0o600); err != nil {
			return lang.Errorf("writing the attachment %q: %w", w.Path, err)
		}
	}
	return nil
}

// --- sauvegarde -------------------------------------------------------

// CreateBackup produit une sauvegarde complète vérifiable (VACUUM INTO,
// manifeste, empreinte). Renvoie false si l'utilisateur annule.
func (n *NoteCore) CreateBackup() (bool, error) {
	defaultName := fmt.Sprintf("notecore-backup-%s.zip", time.Now().Format("2006-01-02"))
	path, err := wailsruntime.SaveFileDialog(n.callContext(), wailsruntime.SaveDialogOptions{
		DefaultDirectory: dialogFolder(),
		Title:            lang.T("Back up your data"),
		DefaultFilename:  defaultName,
		Filters: []wailsruntime.FileFilter{
			{DisplayName: lang.T("NoteCore backup (*.zip)"), Pattern: "*.zip"},
		},
	})
	if err != nil {
		return false, lang.Errorf("save dialog: %w", err)
	}
	if path == "" {
		return false, nil // annulé
	}

	schemaVersion, err := storage.SchemaVersion(n.db)
	if err != nil {
		return false, err
	}
	if err := transfer.CreateBackup(n.db, schemaVersion, path); err != nil {
		return false, err
	}
	return true, nil
}

// RestorePreview décrit la sauvegarde choisie par l'utilisateur, avant
// toute écriture (ADR-004) : la confirmation porte sur un fichier
// identifié, daté et compté, jamais sur une action aveugle.
type RestorePreview struct {
	Path          string `json:"path"`
	Name          string `json:"name"`
	CreatedAt     string `json:"createdAt"`
	SchemaVersion int    `json:"schemaVersion"`
	Notes         int    `json:"notes"`
}

// InspectBackup ouvre le sélecteur de fichier et valide la sauvegarde
// choisie SANS rien écrire. Un chemin vide signifie que l'utilisateur a
// annulé. Une archive corrompue, incompatible ou issue d'une version
// plus récente est écartée ici, avant toute confirmation.
func (n *NoteCore) InspectBackup() (RestorePreview, error) {
	path, err := wailsruntime.OpenFileDialog(n.callContext(), wailsruntime.OpenDialogOptions{
		DefaultDirectory: dialogFolder(),
		Title:            lang.T("Restore a NoteCore backup"),
		Filters: []wailsruntime.FileFilter{
			{DisplayName: lang.T("NoteCore backup (*.zip)"), Pattern: "*.zip"},
		},
	})
	if err != nil {
		return RestorePreview{}, lang.Errorf("restore dialog: %w", err)
	}
	if path == "" {
		return RestorePreview{}, nil // annulé
	}

	manifest, err := transfer.ValidateBackup(path)
	if err != nil {
		return RestorePreview{}, err
	}
	schemaVersion, err := storage.SchemaVersion(n.db)
	if err != nil {
		return RestorePreview{}, err
	}
	if err := transfer.CheckRestorable(manifest, schemaVersion); err != nil {
		return RestorePreview{}, err
	}
	return RestorePreview{
		Path:          path,
		Name:          filepath.Base(path),
		CreatedAt:     manifest.CreatedAt,
		SchemaVersion: manifest.SchemaVersion,
		Notes:         manifest.Notes,
	}, nil
}

// RestoreBackup restaure une sauvegarde choisie lors de l'inspection.
// Une copie de sécurité de la base courante est écrite avant tout
// remplacement : une restauration malheureuse reste rattrapable. Son
// chemin est renvoyé pour être annoncé, jamais conservé en silence.
func (n *NoteCore) RestoreBackup(path string) (string, error) {
	if path == "" {
		return "", lang.Errorf("backup not specified")
	}
	safety, err := n.safetyCopy()
	if err != nil {
		return "", err
	}
	schemaVersion, err := storage.SchemaVersion(n.db)
	if err != nil {
		_ = os.Remove(safety)
		return "", err
	}
	if err := transfer.RestoreBackup(n.db, schemaVersion, path); err != nil {
		// Rien n'a été appliqué (validation ou transaction annulée) :
		// la copie de sécurité n'a plus d'objet.
		_ = os.Remove(safety)
		return "", err
	}
	// Une sauvegarde d'avant les cartes n'en contient pas : on les dérive
	// des notes restaurées (sans effet si elles sont déjà là).
	if err := n.rev.Maintain(n.callContext()); err != nil {
		return safety, lang.Errorf("backup restored, but the cards could not be rebuilt: %w", err)
	}
	return safety, nil
}

// safetyCopy écrit une copie cohérente de la base courante à côté d'elle
// (même mécanisme que la sauvegarde : VACUUM INTO), en 0600.
func (n *NoteCore) safetyCopy() (string, error) {
	var (
		seq  int
		name string
		file string
	)
	if err := n.db.QueryRow(
		`SELECT seq, name, file FROM pragma_database_list WHERE name = 'main'`,
	).Scan(&seq, &name, &file); err != nil {
		return "", lang.Errorf("locating the database: %w", err)
	}
	if file == "" {
		return "", lang.Errorf("in-memory database: no safety copy possible")
	}
	dest := fmt.Sprintf("%s.avant-restauration-%s", file, time.Now().UTC().Format("20060102-150405"))
	if _, err := n.db.Exec(`VACUUM INTO ?`, dest); err != nil {
		return "", lang.Errorf("safety copy: %w", err)
	}
	if err := os.Chmod(dest, 0o600); err != nil {
		return "", lang.Errorf("permissions of the safety copy: %w", err)
	}
	return dest, nil
}
