package review

import (
	"strings"
	"time"
)

// A question is identified by its text (ADR-007): correcting it makes one card
// disappear and another one appear. When both look alike, it is the same card,
// and it keeps its progress.

const (
	// editWindow: a note is saved while it is being typed. A question that is
	// rewritten may be gone for a few saves before it is complete again.
	editWindow = 10 * time.Minute
	// maxPairs bounds the comparisons: beyond that, the note was not corrected
	// but replaced.
	maxPairs = 400

	// How much of the question must remain, from 0 to 1. Less is needed when
	// the answer did not change.
	likeSameAnswer  = 0.3
	likeOtherAnswer = 0.95
)

// learned is a question that has been answered and is no longer in the note.
type learned struct{ key, front, back string }

// matchEdited returns, for each new question, the key of the card it comes from.
func matchEdited(gone []learned, added []Draft) map[string]string {
	out := map[string]string{}
	if len(gone)*len(added) > maxPairs {
		return out
	}
	used := map[string]bool{}
	for _, d := range added {
		best, from := 0.0, ""
		for _, g := range gone {
			if used[g.key] {
				continue
			}
			need := likeOtherAnswer
			if normalize(g.back) == normalize(d.Back) {
				need = likeSameAnswer
			}
			if like := likeness(g.front, d.Front); like >= need && like > best {
				best, from = like, g.key
			}
		}
		if from != "" {
			used[from] = true
			out[d.Key] = from
		}
	}
	return out
}

func normalize(s string) string { return strings.Join(strings.Fields(strings.ToLower(s)), " ") }

// likeness is 1 for the same text, 0 when nothing remains: the share of
// characters that need no change (Levenshtein).
func likeness(a, b string) float64 {
	const most = 300 // runes; the rest of a very long question does not matter
	x, y := []rune(normalize(a)), []rune(normalize(b))
	x, y = x[:min(len(x), most)], y[:min(len(y), most)]
	if len(x) == 0 || len(y) == 0 {
		return 0
	}
	row := make([]int, len(y)+1)
	for j := range row {
		row[j] = j
	}
	for i, r := range x {
		diagonal := row[0]
		row[0] = i + 1
		for j, s := range y {
			change := diagonal
			if r != s {
				change++
			}
			diagonal = row[j+1]
			row[j+1] = min(change, row[j]+1, row[j+1]+1)
		}
	}
	return 1 - float64(row[len(y)])/float64(max(len(x), len(y)))
}
