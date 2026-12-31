//go:build !linux

package bindings

// ReleaseAppImage does nothing: AppImages only exist on Linux.
func ReleaseAppImage() {}
