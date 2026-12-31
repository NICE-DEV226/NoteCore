package bindings

import (
	"os"
	"strconv"
	"syscall"
)

// ReleaseAppImage lets an AppImage be unmounted as soon as this program ends.
// The launcher leaves files open in it (the mounted folder, and a pipe that
// tells the image is in use), which a browser, or the new version after an
// update, would inherit: the old image would stay mounted until they end.
// To call first, while the only open files are those received at the start.
func ReleaseAppImage() {
	exe, err := os.Executable()
	if err != nil || appImage(exe) == "" {
		return
	}
	entries, err := os.ReadDir("/proc/self/fd")
	if err != nil {
		return
	}
	for _, e := range entries {
		// 0, 1 and 2 are the standard streams: they are meant to be passed on.
		if fd, err := strconv.Atoi(e.Name()); err == nil && fd > 2 {
			syscall.CloseOnExec(fd)
		}
	}
}
