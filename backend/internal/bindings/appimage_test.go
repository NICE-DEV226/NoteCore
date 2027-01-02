package bindings

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAppImage(t *testing.T) {
	exe := "/tmp/.mount_noteXYZ/usr/bin/notecore"
	if got := appImage(exe); got != "" {
		t.Errorf("without the variables: %q", got)
	}
	t.Setenv("APPDIR", "/tmp/.mount_noteXYZ")
	t.Setenv("APPIMAGE", "/home/test/Apps/NoteCore.AppImage")
	if got := appImage(exe); got != "/home/test/Apps/NoteCore.AppImage" {
		t.Errorf("inside the AppImage: %q", got)
	}
	// Started from the terminal of another AppImage.
	for _, other := range []string{"/usr/bin/notecore", "/tmp/.mount_noteXYZ2/usr/bin/notecore"} {
		if got := appImage(other); got != "" {
			t.Errorf("%s is not in this AppImage: %q", other, got)
		}
	}
}

func TestPlanUpdateAppImage(t *testing.T) {
	t.Setenv("APPDIR", "/tmp/.mount_noteXYZ")
	t.Setenv("APPIMAGE", "/home/test/NoteCore.AppImage")
	rel := releaseWithAssets("notecore-v0.6.0-linux-x64.tar.gz", "notecore-v0.6.0-linux-x86_64.AppImage")
	plan, err := planUpdate("linux", "/tmp/.mount_noteXYZ/usr/bin/notecore", "/home/test", rel)
	if err != nil || plan.method != "appimage" || !strings.HasSuffix(plan.assetName, ".AppImage") {
		t.Fatalf("plan = %+v, err = %v", plan, err)
	}
}

// The file keeps the name and place the user gave it, and can be started.
func TestReplaceAppImage(t *testing.T) {
	dir := t.TempDir()
	pkg, current := filepath.Join(dir, "new"), filepath.Join(dir, "My notes.AppImage")
	for path, text := range map[string]string{pkg: "0.8.4", current: "0.8.3"} {
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := installFile(pkg, current, 0o755); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(current)
	info, statErr := os.Stat(current)
	if err != nil || statErr != nil || string(got) != "0.8.4" || info.Mode().Perm() != 0o755 {
		t.Errorf("after the update: %q %v %v %v", got, info, err, statErr)
	}
}
