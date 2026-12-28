package bindings

import (
	"sync"
	"time"
)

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
