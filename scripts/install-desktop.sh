#!/bin/sh
# Agent Gitu desktop installer for Linux (x64).
#
#   curl -fsSL https://github.com/cmgzone/agent-gitu/releases/latest/download/install-desktop.sh | sh
#
# Downloads the latest published package from GitHub, verifies its SHA-256,
# then installs the .deb through the system package manager when available
# (Debian/Ubuntu) or drops the AppImage in ~/.local/bin (any distro).
set -eu

REPO=${AGENT_GITU_RELEASE_REPO:-cmgzone/agent-gitu}
VERSION=${AGENT_GITU_VERSION:-}

case "$(uname -s)" in
  Linux) ;;
  *) echo 'This installer is for Linux. On Windows, run the Agent-Gitu-Setup installer from the release page.' >&2; exit 1 ;;
esac
case "$(uname -m)" in
  x86_64|amd64) ;;
  *) echo 'Unsupported processor architecture: only x86_64 Linux builds are published.' >&2; exit 1 ;;
esac

command -v curl >/dev/null
if [ -z "$VERSION" ]; then
  VERSION=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p' | head -n 1)
fi
case "$VERSION" in
  ''|*[!0-9a-zA-Z.-]*) echo 'Invalid release version.' >&2; exit 1 ;;
esac
BASE="https://github.com/$REPO/releases/download/v$VERSION"
TEMP=$(mktemp -d)
trap 'rm -rf "$TEMP"' EXIT HUP INT TERM

fetch() {
  curl -fsSL "$BASE/$1" -o "$TEMP/$1"
  curl -fsSL "$BASE/$1.sha256" -o "$TEMP/$1.sha256"
  if command -v sha256sum >/dev/null; then
    (cd "$TEMP" && sha256sum -c "$1.sha256")
  else
    (cd "$TEMP" && shasum -a 256 -c "$1.sha256")
  fi
}

if command -v dpkg >/dev/null 2>&1; then
  NAME="Agent-Gitu-$VERSION-amd64.deb"
  fetch "$NAME"
  echo "Installing $NAME - the package manager may ask for your password."
  if command -v apt-get >/dev/null 2>&1; then
    sudo apt-get install -y "$TEMP/$NAME"
  else
    sudo dpkg -i "$TEMP/$NAME"
  fi
  printf 'Installed Agent Gitu %s. Launch "Agent Gitu" from your applications menu.\n' "$VERSION"
else
  NAME="Agent-Gitu-$VERSION-x86_64.AppImage"
  fetch "$NAME"
  mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
  cp "$TEMP/$NAME" "$HOME/.local/bin/agent-gitu"
  chmod 755 "$HOME/.local/bin/agent-gitu"
  cat > "$HOME/.local/share/applications/agent-gitu.desktop" <<EOF
[Desktop Entry]
Name=Agent Gitu
Comment=Autonomous engineering agent
Exec=$HOME/.local/bin/agent-gitu
Type=Application
Categories=Development;
Terminal=false
EOF
  printf 'Installed Agent Gitu %s to %s/.local/bin/agent-gitu\n' "$VERSION" "$HOME"
  printf 'If the launcher is missing, add %s/.local/bin to PATH and run agent-gitu.\n' "$HOME"
fi
