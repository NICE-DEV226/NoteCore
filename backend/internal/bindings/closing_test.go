package bindings

import (
	"testing"
	"time"
)

func newGuard(timeout time.Duration) (g *closeGuard, asked, quit chan struct{}) {
	asked, quit = make(chan struct{}, 10), make(chan struct{}, 10)
	return &closeGuard{
		timeout: timeout,
		ask:     func() { asked <- struct{}{} },
		quit:    func() { quit <- struct{}{} },
	}, asked, quit
}

func waitFor(t *testing.T, ch chan struct{}, what string) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(5 * time.Second):
		t.Fatalf("%s : rien reçu", what)
	}
}

func TestFermetureAttendLInterface(t *testing.T) {
	g, asked, quit := newGuard(time.Hour)
	if !g.hold() || !g.hold() {
		t.Fatal("la fermeture doit attendre l'interface")
	}
	waitFor(t, asked, "demande à l'interface")
	if len(asked) != 0 {
		t.Error("un second clic ne doit pas redemander")
	}
	g.accept()
	waitFor(t, quit, "fermeture")
	if g.hold() {
		t.Error("une fois acceptée, la fermeture ne doit plus être retenue")
	}
}

func TestFermetureAnnuleePuisRedemandee(t *testing.T) {
	g, asked, quit := newGuard(50 * time.Millisecond)
	g.hold()
	waitFor(t, asked, "première demande")
	g.cancel()
	time.Sleep(150 * time.Millisecond)
	if len(quit) != 0 {
		t.Fatal("fermeture malgré l'annulation")
	}
	if !g.hold() {
		t.Error("une nouvelle demande doit à nouveau attendre")
	}
	waitFor(t, asked, "seconde demande")
}

func TestFermetureSansReponseDeLInterface(t *testing.T) {
	g, _, quit := newGuard(20 * time.Millisecond)
	g.hold()
	waitFor(t, quit, "fermeture après le délai")
	if g.hold() {
		t.Error("le délai écoulé, la fermeture doit passer")
	}
}
