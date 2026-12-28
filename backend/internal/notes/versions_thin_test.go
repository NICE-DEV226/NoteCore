package notes

import (
	"slices"
	"testing"
	"time"
)

// thinned applique l'éclaircissage comme le ferait une sauvegarde.
func thinned(versions []versionStamp, now time.Time) []versionStamp {
	drop := versionsToDrop(versions, now)
	return slices.DeleteFunc(slices.Clone(versions), func(v versionStamp) bool {
		return slices.Contains(drop, v.rowID)
	})
}

func TestHistoriqueCouvreUneLongueSeance(t *testing.T) {
	start := time.Date(2026, 3, 2, 8, 0, 0, 0, time.UTC)
	now := start
	var versions []versionStamp // la plus récente d'abord
	for id := int64(1); now.Sub(start) < 3*time.Hour; id++ {
		versions = slices.Insert(versions, 0, versionStamp{rowID: id, at: now})
		versions = thinned(versions, now)
		now = now.Add(5 * time.Second)
	}

	if last := versions[len(versions)-1]; last.rowID != 1 {
		t.Errorf("texte d'origine perdu : plus ancienne version %d", last.rowID)
	}
	if len(versions) > 200 {
		t.Errorf("%d versions gardées : l'historique n'est pas borné", len(versions))
	}
	// À tout moment de la séance, une version de moins de 20 minutes existe.
	for i := 1; i < len(versions); i++ {
		if gap := versions[i-1].at.Sub(versions[i].at); gap > 20*time.Minute {
			t.Errorf("trou de %s dans l'historique", gap)
		}
	}
}

func TestHistoriqueUneVersionParJour(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	var versions []versionStamp
	id := int64(0)
	for day := range 150 { // trois versions par jour pendant 150 jours
		for h := range 3 {
			id++
			versions = append(versions, versionStamp{rowID: id, at: now.AddDate(0, 0, -day).Add(-time.Duration(h) * time.Hour)})
		}
	}
	got := thinned(versions, now)
	if len(got) < versionKeepDays || len(got) > versionKeepDays+5 {
		t.Errorf("%d versions gardées, environ %d attendues", len(got), versionKeepDays)
	}
	if got[0].rowID != 1 || got[len(got)-1].rowID != id {
		t.Error("la plus récente et la plus ancienne doivent toujours rester")
	}
}

func TestHistoriqueCourtIntact(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	var versions []versionStamp
	for i := range versionsBeforeThinning { // toutes le même jour, il y a un mois
		versions = append(versions, versionStamp{rowID: int64(i), at: now.AddDate(0, -1, 0).Add(-time.Duration(i) * time.Second)})
	}
	if drop := versionsToDrop(versions, now); len(drop) != 0 {
		t.Errorf("%d versions supprimées d'un historique court", len(drop))
	}
}
