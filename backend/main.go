// main.go — point d'entrée NoteCore V1, phase 2 (cahier des charges §5).
// Monolithe modulaire : bindings Wails mince devant le service métier ;
// SQLite est la source de vérité (ADR-002/005).
package main

import (
	"context"
	"embed"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"

	wails "github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"

	"notecore/backend/internal/bindings"
	"notecore/backend/internal/notes"
	"notecore/backend/internal/storage"
)

//go:embed frontenddist
var dist embed.FS

//go:embed assets/notecore.png
var appIcon []byte

//go:embed wails.json
var wailsJSON []byte

// appProductVersion lit info.productVersion de wails.json : la version
// réellement embarquée dans le binaire, pour le vérificateur de mise à
// jour — jamais une constante dupliquée.
func appProductVersion() string {
	var cfg struct {
		Info struct {
			ProductVersion string `json:"productVersion"`
		} `json:"info"`
	}
	if err := json.Unmarshal(wailsJSON, &cfg); err != nil {
		return ""
	}
	return cfg.Info.ProductVersion
}

// userDataDirectory place la base dans le répertoire de données de
// l'utilisateur — jamais dans le répertoire d'installation
// (ARCHITECTURE.md §3).
func userDataDirectory() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("répertoire utilisateur : %w", err)
	}
	return filepath.Join(base, "NoteCore"), nil
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	dir, err := userDataDirectory()
	if err != nil {
		return err
	}

	db, report, err := storage.OpenWithReport(filepath.Join(dir, "notecore.db"))
	if err != nil {
		return fmt.Errorf("ouverture de la base : %w", err)
	}
	defer db.Close()

	// Une installation plus récente migre le schéma : la base telle
	// qu'elle était chez l'utilisateur précédemment est conservée à côté,
	// et le chemin en est annoncé dans l'application (aucun perdu, §11).
	if report.SafetyCopy != "" {
		log.Printf(
			"migration du schéma (versions %v) : base précédente conservée dans %s",
			report.Applied, report.SafetyCopy,
		)
	}

	service := notes.New(db)
	bindings.SetAppVersion(appProductVersion())
	api := bindings.New(service, db)
	api.SetStartupReport(report.SafetyCopy)
	api.SetDataDir(dir)
	bindings.SweepTemp()

	// Cartes de révision : indexe les notes d'une installation qui monte en
	// version et purge les cartes mises de côté depuis trop longtemps. Une
	// panne ici ne doit jamais empêcher d'ouvrir ses notes.
	if err := api.MaintainReview(context.Background()); err != nil {
		log.Printf("révision : maintenance impossible : %v", err)
	}

	// Corbeille : les notes mises de côté depuis plus de 30 jours sont
	// détruites définitivement. Jamais bloquant : une panne est journalisée.
	if n, err := api.PurgeTrash(context.Background()); err != nil {
		log.Printf("corbeille : purge impossible : %v", err)
	} else if n > 0 {
		log.Printf("corbeille : %d note(s) conservée(s) depuis plus de 30 jours, détruite(s)", n)
	}

	// Pièces jointes texte : indexe celles ajoutées avant la v7. La table
	// est dérivée et reconstruisible — une panne est journalisée, jamais
	// bloquante.
	if err := api.IndexAttachmentTexts(context.Background()); err != nil {
		log.Printf("pièces jointes : indexation impossible : %v", err)
	}

	err = wails.Run(&options.App{
		Title:  "NoteCore",
		Width:  1024,
		Height: 720,
		// Seuil d'éditabilité (cahier des charges §8, critère 11) : assez
		// étroit pour une fenêtre à demi-écran sur un portable ou sous
		// gestionnaire de fenêtres en mosaïque, assez large pour garder
		// les trois zones lisibles (Workbench.svelte).
		MinWidth:  720,
		MinHeight: 560,
		OnStartup: api.Startup,
		// La dernière saisie est écrite avant que la fenêtre disparaisse.
		OnBeforeClose: api.BeforeClose,
		OnShutdown:    func(context.Context) { api.Shutdown() },
		// Deux fenêtres sur la même base garderaient chacune leur copie des
		// notes et s'écraseraient l'une l'autre : un second lancement
		// ramène la première au premier plan.
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId:               "com.notecore.app",
			OnSecondInstanceLaunch: api.ShowWindow,
		},
		Linux: &linux.Options{
			Icon:        appIcon,
			ProgramName: "notecore",
		},
		AssetServer: &assetserver.Options{Assets: dist},
		Bind:        []interface{}{api},
	})
	if err != nil {
		return err
	}
	// La nouvelle version ouvre la même base : elle ne démarre qu'une fois
	// celle-ci refermée.
	if err := db.Close(); err != nil {
		log.Printf("fermeture de la base : %v", err)
	}
	return api.RunAfterExit()
}
