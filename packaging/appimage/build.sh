#!/usr/bin/env bash
# Builds the AppImage: NoteCore with GTK and WebKitGTK inside, for the Linux
# systems that do not have WebKitGTK 4.1 or have no package of ours.
#
#   docker run --rm -v "$PWD:/work" -w /work ubuntu:22.04 \
#     packaging/appimage/build.sh <binary> <output.AppImage>
#
# Meant for a throwaway Ubuntu 22.04: its libraries are old enough to run on
# every distribution released since 2022.
set -euo pipefail

binary="${1:?usage: build.sh <binary> <output.AppImage>}"
output="${2:?usage: build.sh <binary> <output.AppImage>}"
here="$(cd "$(dirname "$0")" && pwd)"
packaging="$(dirname "$here")"
root="$(dirname "$packaging")"

runtime_url=https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
runtime_sha=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d

if [ -z "${NOTECORE_APPIMAGE_READY:-}" ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get -o Acquire::Retries=3 update -qq
  apt-get -o Acquire::Retries=3 install -y -qq --no-install-recommends \
    libwebkit2gtk-4.1-0 libgtk-3-0 libglib2.0-bin libgdk-pixbuf2.0-bin glib-networking librsvg2-common \
    gstreamer1.0-plugins-base gstreamer1.0-plugins-good \
    ca-certificates curl patchelf squashfs-tools >/dev/null
fi

triple=x86_64-linux-gnu
sys="/usr/lib/$triple"
app="$(mktemp -d)/AppDir"
lib="$app/usr/lib"
mkdir -p "$app/usr/bin" "$lib"

# --- the app -----------------------------------------------------------------
install -m755 "$binary" "$app/usr/bin/notecore"
install -m755 "$here/xdg-open" "$app/usr/bin/xdg-open"
install -m755 "$here/AppRun" "$app/AppRun"
install -Dm644 "$packaging/notecore.desktop" "$app/usr/share/applications/notecore.desktop"
install -Dm644 "$packaging/notecore.metainfo.xml" "$app/usr/share/metainfo/notecore.metainfo.xml"
install -Dm644 "$root/backend/assets/notecore.png" "$app/usr/share/icons/hicolor/256x256/apps/notecore.png"
install -Dm644 "$root/LICENSE" "$app/usr/share/licenses/notecore/LICENSE"
cp "$packaging/notecore.desktop" "$app/notecore.desktop"
cp "$root/backend/assets/notecore.png" "$app/notecore.png"
ln -s notecore.png "$app/.DirIcon"

# --- what the libraries load while running -----------------------------------
webkit="$lib/$triple/webkit2gtk-4.1"
mkdir -p "$webkit"
cp -r "$sys"/webkit2gtk-4.1/{WebKitNetworkProcess,WebKitWebProcess,injected-bundle} "$webkit/"
[ ! -e "$sys/webkit2gtk-4.1/WebKitGPUProcess" ] || cp "$sys/webkit2gtk-4.1/WebKitGPUProcess" "$webkit/"

mkdir -p "$lib/gio/modules" "$lib/gdk-pixbuf" "$lib/gtk-3.0" "$lib/gstreamer-1.0"
cp "$sys/gio/modules/libgiognutls.so" "$lib/gio/modules/"
cp "$sys"/gdk-pixbuf-2.0/2.10.0/loaders/libpixbufloader-svg.so "$lib/gdk-pixbuf/"
cp -r "$sys/gtk-3.0/3.0.0/immodules" "$lib/gtk-3.0/"
cp "$sys/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner" "$lib/"
# Sound and video attachments: reading files, common formats, sound output.
for plugin in coreelements typefindfunctions playback app audioconvert audioresample audiofx volume \
  videoconvert videoscale videofilter audioparsers autodetect pulseaudio alsa gio rawparse \
  isomp4 matroska ogg wavparse flac vorbis opus theora vpx mpg123 id3demux apetag icydemux; do
  [ ! -e "$sys/gstreamer-1.0/libgst$plugin.so" ] || cp "$sys/gstreamer-1.0/libgst$plugin.so" "$lib/gstreamer-1.0/"
done
install -Dm644 /usr/share/glib-2.0/schemas/org.gtk.*.xml -t "$app/usr/share/glib-2.0/schemas"
install -Dm644 /usr/share/glib-2.0/schemas/org.gnome.desktop.*.xml -t "$app/usr/share/glib-2.0/schemas" 2>/dev/null || true

# --- the libraries themselves ------------------------------------------------
# Left to the system, which knows its own screen, sound card and fonts; an older
# copy of these breaks the display on a recent system.
# From https://github.com/AppImage/pkg2appimage/blob/master/excludelist
system='^(ld-linux.*|lib(c|m|dl|rt|pthread|util|resolv|anl|nsl|nss_.*|BrokenLocale|cidn|thread_db|stdc\+\+|gcc_s)|lib(GL|EGL|GLX|GLdispatch|OpenGL|GLESv2|GLESv1_CM|glapi|drm|gbm|wayland-(client|server))|lib(X11|X11-xcb|xcb|xcb-dri2|xcb-dri3|ICE|SM)|lib(fontconfig|freetype|harfbuzz|fribidi|expat|z|uuid|com_err|asound|jack|p11-kit|gpg-error|usb-1\.0|thai|gmp))\.so'

# Every program and library of the folder, whatever its name.
elves() {
  find "$app/usr" -type f -print0 | while IFS= read -r -d '' f; do
    [ "$(head -c4 "$f" | tail -c3)" != ELF ] || printf '%s\0' "$f"
  done
}
needed() { { ldd "$1" 2>/dev/null || true; } | awk '$2 == "=>" && $3 ~ /^\// {print $3}'; }
copy_needed() {
  local path name
  while read -r path; do
    name="$(basename "$path")"
    if [[ "$name" =~ $system ]] || [ -e "$lib/$name" ]; then continue; fi
    cp -L "$path" "$lib/$name"
  done
}
# ldd already follows the whole chain: one pass is enough.
elves | while IFS= read -r -d '' f; do needed "$f"; done | sort -u | copy_needed

# WebKit has the place of its helpers written in it. Same length, but counted
# from the current folder, which AppRun sets to usr/.
from="/usr/lib/$triple/webkit2gtk-4.1"
to="././/lib/$triple/webkit2gtk-4.1"
sed -i "s|$from|$to|g" "$lib/libwebkit2gtk-4.1.so.0"
if grep -q "$from" "$lib/libwebkit2gtk-4.1.so.0" || ! grep -q "$to" "$lib/libwebkit2gtk-4.1.so.0"; then
  echo "WebKitGTK: the path of its helpers was not found" >&2
  exit 1
fi

# Each file looks for its neighbours in usr/lib.
elves | while IFS= read -r -d '' f; do
  chmod u+w "$f"
  patchelf --set-rpath "\$ORIGIN/$(realpath --relative-to="$(dirname "$f")" "$lib")" "$f"
done

# --- lists with paths, written from the current folder too --------------------
(
  cd "$app/usr"
  "$sys/gdk-pixbuf-2.0/gdk-pixbuf-query-loaders" "$PWD/lib/gdk-pixbuf/libpixbufloader-svg.so" |
    sed "s|$PWD/||" > lib/gdk-pixbuf/loaders.cache
  "$sys/libgtk-3-0/gtk-query-immodules-3.0" "$PWD"/lib/gtk-3.0/immodules/*.so |
    sed "s|$PWD/||" > lib/gtk-3.0/immodules.cache
  glib-compile-schemas share/glib-2.0/schemas
)

# --- one file ----------------------------------------------------------------
work="$(dirname "$app")"
curl -sfL --retry 3 -o "$work/runtime" "$runtime_url"
echo "$runtime_sha  $work/runtime" | sha256sum --check --quiet
mksquashfs "$app" "$work/image" -root-owned -noappend -comp zstd -Xcompression-level 19 -quiet -no-progress
cat "$work/runtime" "$work/image" > "$output"
chmod 755 "$output"
ls -lh "$output"
