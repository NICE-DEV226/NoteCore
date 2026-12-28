#!/bin/sh
# Installs NoteCore without administrator rights (or for the whole system).
#
#   ./install.sh              install for the current user (~/.local)
#   ./install.sh --system     install for everyone (/usr/local, asks for sudo)
#   ./install.sh --uninstall  uninstall (add --system if installed that way)
#
# Your notes (~/.config/NoteCore) are never touched: not when installing, not
# when updating, not when uninstalling.
set -eu

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
MODE=install
SCOPE=user

for arg in "$@"; do
  case "$arg" in
    --system) SCOPE=system ;;
    --uninstall) MODE=uninstall ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (see --help)" >&2; exit 2 ;;
  esac
done

if [ "$SCOPE" = system ]; then
  PREFIX=/usr/local
  SUDO=
  [ "$(id -u)" -eq 0 ] || SUDO=sudo
else
  PREFIX="$HOME/.local"
  SUDO=
fi

BIN="$PREFIX/bin"
APPS="$PREFIX/share/applications"
ICONS="$PREFIX/share/icons/hicolor/256x256/apps"
META="$PREFIX/share/metainfo"

if [ "$MODE" = uninstall ]; then
  $SUDO rm -f "$BIN/notecore" "$APPS/notecore.desktop" "$ICONS/notecore.png" \
    "$META/notecore.metainfo.xml"
  echo "NoteCore is uninstalled. Your notes are kept in ~/.config/NoteCore."
  exit 0
fi

# NoteCore s'affiche avec WebKitGTK 4.1 et GTK 3 : on le vérifie avant de
# copier quoi que ce soit, pour donner une consigne précise plutôt qu'une
# erreur de bibliothèque au premier lancement.
have_lib() { ldconfig -p 2>/dev/null | grep -q "$1"; }
if ! have_lib libwebkit2gtk-4.1 || ! have_lib libgtk-3; then
  echo "Missing libraries: WebKitGTK 4.1 and GTK 3 are required." >&2
  if [ -r /etc/os-release ]; then . /etc/os-release; fi
  case "${ID:-} ${ID_LIKE:-}" in
    *arch*)            echo "  sudo pacman -S webkit2gtk-4.1 gtk3" >&2 ;;
    *debian*|*ubuntu*) echo "  sudo apt install libwebkit2gtk-4.1-0 libgtk-3-0" >&2 ;;
    *fedora*|*rhel*)   echo "  sudo dnf install webkit2gtk4.1 gtk3" >&2 ;;
    *suse*)            echo "  sudo zypper install libwebkit2gtk-4_1-0 gtk3" >&2 ;;
    *)                 echo "  Install the WebKitGTK 4.1 and GTK 3 packages of your distribution." >&2 ;;
  esac
  echo "Then run ./install.sh again." >&2
  exit 1
fi

for f in notecore notecore.png notecore.desktop; do
  [ -f "$HERE/$f" ] || { echo "File missing from the archive: $f" >&2; exit 1; }
done

$SUDO install -Dm755 "$HERE/notecore" "$BIN/notecore"
$SUDO install -Dm644 "$HERE/notecore.png" "$ICONS/notecore.png"
[ -f "$HERE/notecore.metainfo.xml" ] && $SUDO install -Dm644 "$HERE/notecore.metainfo.xml" "$META/notecore.metainfo.xml"

# Le lanceur pointe vers le binaire installé (chemin absolu : fonctionne même
# si ~/.local/bin n'est pas dans le PATH).
TMP=$(mktemp)
sed "s|^Exec=.*|Exec=$BIN/notecore|" "$HERE/notecore.desktop" > "$TMP"
$SUDO install -Dm644 "$TMP" "$APPS/notecore.desktop"
rm -f "$TMP"

command -v update-desktop-database >/dev/null 2>&1 && $SUDO update-desktop-database "$APPS" >/dev/null 2>&1 || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && $SUDO gtk-update-icon-cache -q -t "$PREFIX/share/icons/hicolor" >/dev/null 2>&1 || true

echo "NoteCore is installed: $BIN/notecore"
case ":$PATH:" in
  *":$BIN:"*) ;;
  *) echo "Note: $BIN is not in your PATH; the menu launcher works anyway." ;;
esac
echo "Your notes are in ~/.config/NoteCore (this script never changes them)."
