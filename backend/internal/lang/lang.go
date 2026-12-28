// Package lang holds the language of the messages the user reads: errors and
// system dialogs. English is the source text; fr.go gives the French one.
package lang

import (
	"fmt"
	"sync/atomic"
)

var french atomic.Bool

// Set follows the language of the interface. Anything but "fr" means English.
func Set(code string) { french.Store(code == "fr") }

// Code is the current language, for the lang attribute of a page.
func Code() string {
	if french.Load() {
		return "fr"
	}
	return "en"
}

// T returns the text in the current language.
func T(text string) string {
	if french.Load() {
		if fr, ok := fr[text]; ok {
			return fr
		}
	}
	return text
}

// Sprintf formats a text in the current language.
func Sprintf(format string, args ...any) string { return fmt.Sprintf(T(format), args...) }

// Errorf is fmt.Errorf in the current language, %w included.
func Errorf(format string, args ...any) error { return fmt.Errorf(T(format), args...) }

type message struct{ text string }

func (m *message) Error() string { return T(m.text) }

// New is errors.New, translated when it is read: a package variable declared
// before the language is known still speaks the right one.
func New(text string) error { return &message{text} }
