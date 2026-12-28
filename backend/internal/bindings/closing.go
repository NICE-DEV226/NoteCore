package bindings

import (
	"context"
	"sync"
	"time"

	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

const (
	closeRequestEvent = "notecore:close-request"
	// Filet pour une interface muette. CloseGuard.svelte répond toujours avant
	// (6 s), même si une écriture est encore bloquée.
	closeTimeout = 8 * time.Second
)

// BeforeClose est le hook Wails de fermeture. true = la fenêtre reste.
func (n *NoteCore) BeforeClose(context.Context) bool {
	return n.closing.hold()
}

// ConfirmClose ferme l'application : l'interface a tout écrit, ou
// l'utilisateur accepte de perdre ce qui n'a pas pu l'être.
func (n *NoteCore) ConfirmClose() {
	n.closing.accept()
}

// CancelClose garde l'application ouverte, et abandonne le lancement prévu
// après la fermeture : l'utilisateur continue d'écrire.
func (n *NoteCore) CancelClose() {
	n.mu.Lock()
	n.afterExit = nil
	n.mu.Unlock()
	n.closing.cancel()
}

func (n *NoteCore) newCloseGuard() *closeGuard {
	return &closeGuard{
		timeout: closeTimeout,
		ask:     func() { wailsruntime.EventsEmit(n.callContext(), closeRequestEvent) },
		quit:    func() { wailsruntime.Quit(n.callContext()) },
	}
}

// closeGuard retient la fermeture de la fenêtre le temps que l'interface
// écrive la dernière saisie : l'autosauvegarde vit côté interface, et Wails
// ferme la fenêtre sans déclencher `beforeunload`.
//
// Si l'interface ne répond pas dans le délai, l'application se ferme quand
// même : une page bloquée ne doit pas rendre la fenêtre impossible à quitter.
type closeGuard struct {
	timeout time.Duration
	ask     func() // prévient l'interface
	quit    func() // redemande la fermeture, acceptée cette fois

	mu       sync.Mutex
	accepted bool
	timer    *time.Timer
}

// hold répond à « la fenêtre peut-elle se fermer ? ». true = pas encore.
func (g *closeGuard) hold() bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.accepted {
		return false
	}
	if g.timer == nil {
		g.timer = time.AfterFunc(g.timeout, g.accept)
		go g.ask()
	}
	return true
}

// accept laisse la fermeture se faire : tout est écrit, ou l'utilisateur a
// choisi de quitter malgré tout.
func (g *closeGuard) accept() {
	g.mu.Lock()
	g.accepted = true
	g.stopTimer()
	g.mu.Unlock()
	g.quit()
}

// cancel garde la fenêtre ouverte ; la prochaine demande repart de zéro.
func (g *closeGuard) cancel() {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.stopTimer()
}

func (g *closeGuard) stopTimer() {
	if g.timer != nil {
		g.timer.Stop()
		g.timer = nil
	}
}
