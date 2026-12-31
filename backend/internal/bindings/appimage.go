package bindings

import (
	"os"
	"path/filepath"
	"strings"
)

// An AppImage runs from a read-only folder mounted for the occasion: the file
// to update and the folder to offer when saving are elsewhere.

// appImage returns the AppImage this program runs from, or "". A terminal that
// is itself an AppImage passes its variables on to what it starts, so the
// program must also be inside the mounted folder.
func appImage(exe string) string {
	dir, file := os.Getenv("APPDIR"), os.Getenv("APPIMAGE")
	if dir == "" || !filepath.IsAbs(file) || !strings.HasPrefix(exe, filepath.Clean(dir)+string(filepath.Separator)) {
		return ""
	}
	return file
}

// dialogFolder is where a file dialog opens. Empty lets the system decide,
// which it does well except in an AppImage: it would offer the read-only folder.
func dialogFolder() string {
	exe, err := os.Executable()
	if err != nil || appImage(exe) == "" {
		return ""
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return home
}
