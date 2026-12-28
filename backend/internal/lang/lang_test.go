package lang

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// Every message of the backend exists in French, with the same verbs in the
// same order: a wrong verb would print "%!d(string=…)" to the user.
func TestEveryMessageIsTranslated(t *testing.T) {
	verb := regexp.MustCompile(`%[.0-9]*[a-z%]`)
	for en, text := range fr {
		if !slices.Equal(verb.FindAllString(en, -1), verb.FindAllString(text, -1)) {
			t.Errorf("different verbs: %q / %q", en, text)
		}
	}

	call := regexp.MustCompile(`lang\.(?:T|New|Errorf|Sprintf)\(\s*("(?:[^"\\]|\\.)*")`)
	// Read through a variable, or by the test below.
	used := map[string]bool{" (imported)": true, "no note to share": true, "reading: %w": true}
	err := filepath.WalkDir("../..", func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		src, err := os.ReadFile(path)
		for _, m := range call.FindAllStringSubmatch(string(src), -1) {
			text, err := strconv.Unquote(m[1])
			if err != nil {
				return err
			}
			used[text] = true
			if _, ok := fr[text]; !ok {
				t.Errorf("%s: not translated: %q", path, text)
			}
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	for en := range fr {
		if !used[en] {
			t.Errorf("unused translation: %q", en)
		}
	}
}

func TestErrorsFollowTheLanguage(t *testing.T) {
	t.Cleanup(func() { Set("en") })
	sentinel := New("no note to share")
	Set("fr")
	if got := sentinel.Error(); got != "aucune note à partager" {
		t.Errorf("sentinel = %q", got)
	}
	if err := Errorf("reading: %w", io.EOF); err.Error() != "lecture : EOF" || !errors.Is(err, io.EOF) {
		t.Errorf("wrapped = %v", err)
	}
	Set("de")
	if got := sentinel.Error(); got != "no note to share" {
		t.Errorf("fallback = %q", got)
	}
}
