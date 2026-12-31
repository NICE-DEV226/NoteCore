#!/usr/bin/env bash
# Starts an AppImage on a system without GTK or WebKitGTK, and checks that its
# window draws something:
#
#   docker run --rm --init -v "$PWD:/work" -w /work debian:12 \
#     packaging/appimage/test.sh <file.AppImage>
set -euo pipefail
file="$(realpath "${1:?usage: test.sh <file.AppImage>}")"

# A bare desktop: a screen, its drivers and fonts.
export DEBIAN_FRONTEND=noninteractive
apt-get -o Acquire::Retries=3 update -qq
apt-get -o Acquire::Retries=3 install -y -qq --no-install-recommends xvfb dbus imagemagick procps \
  libgl1 libegl1 libgles2 libgl1-mesa-dri libgbm1 fontconfig fonts-dejavu-core libharfbuzz0b libfribidi0 libthai0 >/dev/null

HOME="$(mktemp -d)"
export HOME DISPLAY=:9 LANG=C.UTF-8 XDG_RUNTIME_DIR="$HOME/run"
mkdir -m700 "$XDG_RUNTIME_DIR"
Xvfb :9 -screen 0 1280x800x24 >/dev/null 2>&1 &

# No FUSE in a container: the image is unpacked instead of mounted.
cd "$HOME"
"$file" --appimage-extract >/dev/null
missing="$(find squashfs-root/usr -type f -exec ldd {} \; 2>/dev/null | grep 'not found' | sort -u || true)"
if [ -n "$missing" ]; then echo "Missing libraries:"; echo "$missing"; exit 1; fi

dbus-run-session -- squashfs-root/AppRun >app.log 2>&1 &
for _ in $(seq 60); do
  sleep 1
  import -window root screen.png 2>/dev/null || continue
  # An empty screen has one or two colors; the welcome window has hundreds.
  colors="$(identify -format %k screen.png)"
  if pgrep -f WebKitWebProcess >/dev/null && [ "$colors" -gt 100 ]; then
    echo "The window is drawn ($colors colors)."
    exit 0
  fi
done
echo "Nothing drawn after a minute."
cat app.log
exit 1
