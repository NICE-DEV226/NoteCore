// Package bindings expose le service métier à Wails. Ils restent
// minces (ARCHITECTURE.md §2) : validation des entrées de transport,
// appel du service applicatif, conversion des erreurs en erreurs
// lisibles par l'interface.
//
// Wails v2 n'injecte pas de contexte par appel : la méthode Startup
// est appelée par le runtime avec le contexte applicatif, que le
// service réutilise ensuite (doc Wails v2, hooks de cycle de vie).
package bindings

import (
	"context"
	"database/sql"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/options"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"

	"notecore/backend/internal/exporter"
	"notecore/backend/internal/lang"
	"notecore/backend/internal/notes"
	"notecore/backend/internal/preferences"
	"notecore/backend/internal/review"
	"notecore/backend/internal/share"
)

// NoteCore est la facade unique exposée à l'interface.
type NoteCore struct {
	svc   *notes.Service
	prefs *preferences.Store
	rev   *review.Service
	db    *sql.DB
	ctx   context.Context
	// Copie de la base conservée avant une migration de schéma : annoncée
	// à l'interface, jamais un fichier silencieux sur le disque.
	startupReport string
	// Partage hors connexion (ADR-008) : un seul envoi à la fois, un seul import
	// en attente de mot de passe, et les copies temporaires à supprimer.
	shares   *share.Manager
	exporter *exporter.Service
	// exportMu/exportTimer : debounce de la synchro Markdown, voir export.go.
	exportMu    sync.Mutex
	exportTimer *time.Timer
	mu          sync.Mutex
	pending     *pendingImport
	tempDirs    []string
	// Commande à lancer une fois l'application fermée (mise à jour).
	afterExit *exec.Cmd
	// Retient la fermeture jusqu'à la dernière écriture, voir closing.go.
	closing *closeGuard
	// Dossier des données de l'utilisateur, montré dans le guide de prise en main.
	dataDir string
}

// languageSetting is written by the interface with the language it shows, so
// that errors and system dialogs speak the same one.
const languageSetting = "language.active"

func New(svc *notes.Service, db *sql.DB) *NoteCore {
	if db == nil {
		panic("bindings : base absente")
	}
	n := &NoteCore{svc: svc, prefs: preferences.New(db), rev: review.New(db), db: db, shares: share.NewManager(), exporter: exporter.New(svc)}
	n.closing = n.newCloseGuard()
	if code, err := n.prefs.Get(context.Background(), languageSetting); err == nil {
		lang.Set(code)
	}
	return n
}

// Startup reçoit le contexte du runtime Wails (appelé automatiquement).
func (n *NoteCore) Startup(ctx context.Context) {
	if ctx == nil {
		panic("startup sans contexte")
	}
	n.ctx = ctx
	go n.reviewNotifier(ctx)
	// Le miroir Markdown reflete l'état final : une passe au démarrage
	// rattrape ce qui a changé pendant que l'application était fermée.
	n.scheduleExportSync()
}

// ShowWindow ramène la fenêtre au premier plan quand l'utilisateur lance
// l'application une seconde fois.
func (n *NoteCore) ShowWindow(options.SecondInstanceData) {
	wailsruntime.WindowUnminimise(n.callContext())
	wailsruntime.WindowShow(n.callContext())
}

// SetStartupReport conserve le chemin de la copie de la base écrite avant
// une migration de schéma, pour que l'application puisse l'annoncer.
func (n *NoteCore) SetStartupReport(safetyCopy string) {
	n.startupReport = safetyCopy
}

// SetDataDir mémorise le dossier où vivent les notes, pour le guide.
func (n *NoteCore) SetDataDir(dir string) {
	n.dataDir = dir
}

// AppInfo décrit où l'application range les données de l'utilisateur et sur
// quel système elle tourne : le guide de prise en main l'affiche, pour que
// chacun sache quoi sauvegarder et où chercher.
type AppInfo struct {
	OS           string `json:"os"` // « linux », « windows », « darwin »
	DataDir      string `json:"dataDir"`
	DatabasePath string `json:"databasePath"`
}

func (n *NoteCore) AppInfo() (AppInfo, error) {
	return AppInfo{
		OS:           runtime.GOOS,
		DataDir:      n.dataDir,
		DatabasePath: filepath.Join(n.dataDir, "notecore.db"),
	}, nil
}

// StartupReport renvoie le chemin de la base conservée avant la migration
// appliquée à ce lancement. Chaîne vide : rien n'a bougé, les données de
// la version précédente sont directement celles en service.
func (n *NoteCore) StartupReport() (string, error) {
	return n.startupReport, nil
}

func (n *NoteCore) callContext() context.Context {
	if n.ctx == nil {
		// Ne jamais passer context.Background() aux appels runtime Wails :
		// ils exigent le contexte spécifique fourni par les hooks de cycle
		// de vie. L'échec est explicite plutôt que silencieusement rejeté.
		panic("bindings : contexte runtime Wails non initialisé (Startup non appelé)")
	}
	return n.ctx
}

// NotePatch est le patch de transport : champs optionnels, en
// camelCase JSON pour l'interface.
type NotePatch struct {
	Title    *string   `json:"title,omitempty"`
	Content  *string   `json:"content,omitempty"`
	FolderID *string   `json:"folderId,omitempty"`
	IsPinned *bool     `json:"isPinned,omitempty"`
	Tags     *[]string `json:"tags,omitempty"`
	KeepDate bool      `json:"keepDate,omitempty"`
}

func makePatch(j NotePatch) notes.Patch {
	return notes.Patch{
		Title:    j.Title,
		Content:  j.Content,
		FolderID: j.FolderID,
		IsPinned: j.IsPinned,
		Tags:     j.Tags,
		KeepDate: j.KeepDate,
	}
}

// --- notes ----------------------------------------------------------

func (n *NoteCore) ListNotes() ([]notes.Note, error) {
	return n.svc.ListNotes(n.callContext())
}

func (n *NoteCore) CreateNote(title, folderID string) (notes.Note, error) {
	defer n.scheduleExportSync()
	return n.svc.CreateNote(n.callContext(), title, folderID)
}

func (n *NoteCore) UpdateNote(id string, patch NotePatch) (notes.Note, error) {
	defer n.scheduleExportSync()
	if id == "" {
		return notes.Note{}, lang.Errorf("note to update not specified")
	}
	return n.svc.UpdateNote(n.callContext(), id, makePatch(patch))
}

func (n *NoteCore) DeleteNote(id string) error {
	defer n.scheduleExportSync()
	if id == "" {
		return lang.Errorf("note to delete not specified")
	}
	return n.svc.DeleteNote(n.callContext(), id)
}

// --- corbeille ------------------------------------------------------------

// ListTrashedNotes renvoie les notes mises de côté, jamais détruites
// sans action explicite (restauration ou suppression définitive).
func (n *NoteCore) ListTrashedNotes() ([]notes.Note, error) {
	out, err := n.svc.ListTrashed(n.callContext())
	if out == nil {
		out = []notes.Note{}
	}
	return out, err
}

// RestoreNote sort une note de la corbeille, avec ses pièces jointes et
// ses cartes de révision telles qu'elles étaient.
func (n *NoteCore) RestoreNote(id string) (notes.Note, error) {
	defer n.scheduleExportSync()
	if id == "" {
		return notes.Note{}, lang.Errorf("note to restore not specified")
	}
	return n.svc.RestoreNote(n.callContext(), id)
}

// DeleteNoteForever détruit définitivement une note de la corbeille :
// c'est le seul chemin où ses pièces jointes et ses cartes sont effacées.
func (n *NoteCore) DeleteNoteForever(id string) error {
	defer n.scheduleExportSync()
	if id == "" {
		return lang.Errorf("note to delete forever not specified")
	}
	return n.svc.DeleteNoteForever(n.callContext(), id)
}

// EmptyTrash vide la corbeille et renvoie le nombre de notes détruites.
func (n *NoteCore) EmptyTrash() (int, error) {
	defer n.scheduleExportSync()
	return n.svc.EmptyTrash(n.callContext())
}

// PurgeTrash libère les notes à la corbeille depuis plus de la durée
// donnée — appelé une fois au démarrage (rétention de 30 jours). Le
// contexte est passé en paramètre, comme MaintainReview : au lancement,
// le contexte runtime Wails n'existe pas encore.
func (n *NoteCore) PurgeTrash(ctx context.Context) (int, error) {
	return n.svc.PurgeTrash(ctx, 30*24*time.Hour)
}

// --- historique de versions ------------------------------------------------

// ListNoteVersions renvoie l'historique des états sauvegardés d'une note,
// le plus récent d'abord (métadonnées seules).
func (n *NoteCore) ListNoteVersions(noteID string) ([]notes.VersionInfo, error) {
	if noteID == "" {
		return nil, lang.Errorf("note not specified")
	}
	out, err := n.svc.ListVersions(n.callContext(), noteID)
	if out == nil {
		out = []notes.VersionInfo{}
	}
	return out, err
}

// GetNoteVersion renvoie le contenu complet d'une version, pour
// prévisualisation ou restauration.
func (n *NoteCore) GetNoteVersion(versionID string) (notes.Version, error) {
	if versionID == "" {
		return notes.Version{}, lang.Errorf("version not specified")
	}
	return n.svc.GetVersion(n.callContext(), versionID)
}

// RestoreNoteVersion rétablit une version : réversible, l'état courant
// devient lui-même une version.
func (n *NoteCore) RestoreNoteVersion(noteID, versionID string) (notes.Note, error) {
	if noteID == "" || versionID == "" {
		return notes.Note{}, lang.Errorf("note or version not specified")
	}
	return n.svc.RestoreVersion(n.callContext(), noteID, versionID)
}

// IndexAttachmentTexts indexe les pièces jointes texte existantes qui
// ne le sont pas encore (premier démarrage après la migration v7).
// Idempotent, appelé une fois au lancement comme PurgeTrash.
func (n *NoteCore) IndexAttachmentTexts(ctx context.Context) error {
	return n.svc.IndexAttachmentTexts(ctx)
}

func (n *NoteCore) SearchNotes(query string) ([]notes.SearchResult, error) {
	return n.svc.SearchNotes(n.callContext(), query)
}

// --- dossiers --------------------------------------------------------

func (n *NoteCore) ListFolders() ([]notes.Folder, error) {
	return n.svc.ListFolders(n.callContext())
}

// CreateFolder crée un dossier dans parentID ("" = racine).
func (n *NoteCore) CreateFolder(name, parentID string) (notes.Folder, error) {
	defer n.scheduleExportSync()
	return n.svc.CreateFolderIn(n.callContext(), name, parentID)
}

// CreateFolderTree applique un modèle de matière : crée une structure de
// dossiers sous parentID ("" = racine), tout ou rien ; un dossier déjà présent
// au même endroit est réutilisé.
func (n *NoteCore) CreateFolderTree(parentID string, tree []notes.FolderSpec) (notes.TreeResult, error) {
	defer n.scheduleExportSync()
	res, err := n.svc.CreateFolderTree(n.callContext(), parentID, tree)
	if res.Created == nil {
		res.Created = []notes.Folder{}
	}
	if res.RootIDs == nil {
		res.RootIDs = []string{}
	}
	return res, err
}

// MoveFolder déplace un dossier (avec tout ce qu'il contient) sous un autre
// dossier ("" = racine). Refusé s'il se retrouverait dans l'un de ses descendants.
func (n *NoteCore) MoveFolder(id, newParentID string) error {
	defer n.scheduleExportSync()
	if id == "" {
		return lang.Errorf("folder to move not specified")
	}
	return n.svc.MoveFolder(n.callContext(), id, newParentID)
}

// MoveNotes range plusieurs notes dans un dossier ("" = sans dossier), tout ou rien.
func (n *NoteCore) MoveNotes(noteIDs []string, folderID string) error {
	defer n.scheduleExportSync()
	return n.svc.MoveNotes(n.callContext(), noteIDs, folderID)
}

// SuggestFolders propose des dossiers pour une note, d'après ce qui est déjà
// rangé (vocabulaire et étiquettes). Une estimation, jamais un rangement automatique.
func (n *NoteCore) SuggestFolders(noteID string) ([]notes.Suggestion, error) {
	if noteID == "" {
		return nil, lang.Errorf("note not specified")
	}
	out, err := n.svc.SuggestFolders(n.callContext(), noteID, 3)
	if out == nil {
		out = []notes.Suggestion{}
	}
	return out, err
}

// Inbox liste les notes sans dossier avec leurs meilleures propositions.
func (n *NoteCore) Inbox() ([]notes.InboxItem, error) {
	return n.svc.Inbox(n.callContext())
}

func (n *NoteCore) RenameFolder(id, name string) error {
	defer n.scheduleExportSync()
	if id == "" {
		return lang.Errorf("folder to rename not specified")
	}
	return n.svc.RenameFolder(n.callContext(), id, name)
}

// SetFolderColor change la couleur d'une matière ("" = celle du parent).
func (n *NoteCore) SetFolderColor(id, color string) error {
	return n.svc.SetFolderColor(n.callContext(), id, color)
}

// DeleteFolder renvoie les notes déplacées à la racine — l'interface
// les affiche sans perte silencieuse (cahier des charges §3.2).
func (n *NoteCore) DeleteFolder(id string) ([]notes.Note, error) {
	defer n.scheduleExportSync()
	if id == "" {
		return nil, lang.Errorf("folder to delete not specified")
	}
	return n.svc.DeleteFolder(n.callContext(), id)
}

// RenameTag renomme une étiquette partout ; un nom déjà pris fusionne les deux.
func (n *NoteCore) RenameTag(from, to string) error {
	defer n.scheduleExportSync()
	return n.svc.RenameTag(n.callContext(), from, to)
}

// DeleteTag retire une étiquette de toutes les notes.
func (n *NoteCore) DeleteTag(name string) error {
	defer n.scheduleExportSync()
	return n.svc.DeleteTag(n.callContext(), name)
}

// --- préférences (cahier des charges §3.6) ---------------------------------------

// GetSettings renvoie tous les réglages locaux (table `settings`).
func (n *NoteCore) GetSettings() (map[string]string, error) {
	return n.prefs.All(n.callContext())
}

// SetSetting enregistre un réglage local. La validation des bornes est
// faite par le paquet preferences.
func (n *NoteCore) SetSetting(key, value string) error {
	if err := n.prefs.Set(n.callContext(), key, value); err != nil {
		return err
	}
	if key == languageSetting {
		lang.Set(value)
	}
	return nil
}
