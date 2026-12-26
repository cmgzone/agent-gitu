#!/usr/bin/env bash
# Builds Linux x64 desktop installers (with bundled local-server/) inside Linux/WSL:
#   1. Pikpam-<version>-amd64.deb (+ .sha256)          — Debian, Ubuntu, Mint, Pop!_OS
#   2. Pikpam-<version>-x86_64.rpm (+ .sha256)         — Fedora, RHEL, CentOS, openSUSE
#   3. Pikpam-<version>-x86_64.AppImage (+ .sha256)    — Universal Linux AppImage
#
# Expects:
#   - PIKPAM_LINUX_BIN: path to release `pikpam` ELF binary
#   - PIKPAM_LINUX_SERVER_DIR: path to staged `agent-gitu-<version>-linux-x64` dir
#   - PIKPAM_OUT_DIR: output `.release` directory
set -euo pipefail

ROOT_DIR="${PIKPAM_REPO_DIR:-$(pwd)}"
VERSION="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).version" "$ROOT_DIR/package.json")"
BIN_PATH="${PIKPAM_LINUX_BIN:?PIKPAM_LINUX_BIN must point to built Linux pikpam binary}"
SERVER_DIR="${PIKPAM_LINUX_SERVER_DIR:?PIKPAM_LINUX_SERVER_DIR must point to staged Linux local-server directory}"
OUT_DIR="${PIKPAM_OUT_DIR:-$ROOT_DIR/.release}"
ICON_PNG="$ROOT_DIR/assets/agent-gitu-icon.png"

if [ ! -x "$BIN_PATH" ]; then
  echo "Missing executable Linux binary at $BIN_PATH" >&2
  exit 1
fi
if [ ! -f "$SERVER_DIR/app/dist/bundle/cli.js" ] && [ ! -f "$SERVER_DIR/app/dist/cli.js" ]; then
  echo "Missing staged Linux local server at $SERVER_DIR" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
WORK="$(mktemp -d /tmp/pikpam-linux-pkg-XXXXXX)"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

write_sha() {
  local file="$1"
  local base
  base="$(basename "$file")"
  local sum
  sum="$(sha256sum "$file" | awk '{print $1}')"
  printf '%s  %s\n' "$sum" "$base" > "${file}.sha256"
  echo "Built $base ($(stat -c%s "$file") bytes, sha256: $sum)"
}

DESKTOP_FILE_CONTENT="[Desktop Entry]
Type=Application
Name=Pikpam
GenericName=AI Coding & Cowork Assistant
Comment=Pikpam native desktop app with built-in local and cloud AI workspace
Exec=/usr/bin/pikpam %U
Icon=pikpam
Terminal=false
Categories=Development;Utility;Office;
StartupWMClass=pikpam
"

# ─── 1. Debian/Ubuntu .deb ───────────────────────────────────────────────────
echo "=== [1/3] Packaging Pikpam-${VERSION}-amd64.deb ==="
DEB_ROOT="$WORK/deb"
mkdir -p "$DEB_ROOT/DEBIAN" \
  "$DEB_ROOT/opt/pikpam" \
  "$DEB_ROOT/usr/bin" \
  "$DEB_ROOT/usr/share/applications" \
  "$DEB_ROOT/usr/share/icons/hicolor/256x256/apps"

cp "$BIN_PATH" "$DEB_ROOT/opt/pikpam/pikpam"
chmod 0755 "$DEB_ROOT/opt/pikpam/pikpam"
cp -a "$SERVER_DIR" "$DEB_ROOT/opt/pikpam/local-server"
ln -sf /opt/pikpam/pikpam "$DEB_ROOT/usr/bin/pikpam"
printf '%s' "$DESKTOP_FILE_CONTENT" > "$DEB_ROOT/usr/share/applications/pikpam.desktop"
cp "$ICON_PNG" "$DEB_ROOT/usr/share/icons/hicolor/256x256/apps/pikpam.png"

INSTALLED_KB="$(du -sk "$DEB_ROOT/opt" | awk '{print $1}')"
cat > "$DEB_ROOT/DEBIAN/control" << EOF
Package: pikpam
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: amd64
Installed-Size: ${INSTALLED_KB}
Maintainer: Pikpam <support@pikpam.com>
Homepage: https://pikpam.com
Depends: libc6, libgtk-3-0t64 | libgtk-3-0, libssl3t64 | libssl3 | libssl1.1, libx11-6
Description: Pikpam native desktop app for AI cowork and coding
 Native Rust desktop workspace for Pikpam / Agent Gitu with bundled local server,
 instant Local/Cloud switching, and automatic updates.
EOF

cat > "$DEB_ROOT/DEBIAN/postinst" << 'EOF'
#!/bin/sh
set -e
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database /usr/share/applications || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q /usr/share/icons/hicolor || true
exit 0
EOF
chmod 0755 "$DEB_ROOT/DEBIAN/postinst"

DEB_OUT="$OUT_DIR/Pikpam-${VERSION}-amd64.deb"
dpkg-deb --root-owner-group -Zgzip -b "$DEB_ROOT" "$DEB_OUT"
write_sha "$DEB_OUT"

# ─── 2. Fedora/RHEL/SUSE .rpm ────────────────────────────────────────────────
echo "=== [2/3] Packaging Pikpam-${VERSION}-x86_64.rpm ==="
RPM_TOP="$WORK/rpmbuild"
mkdir -p "$RPM_TOP"/{BUILD,RPMS,SOURCES,SPECS,SRPMS}
RPM_VER="${VERSION//-/.}"
cat > "$RPM_TOP/SPECS/pikpam.spec" << EOF
%global debug_package %{nil}
%define _build_id_links none
AutoReqProv: no

Name: pikpam
Version: ${RPM_VER}
Release: 1
Summary: Pikpam native desktop app for AI cowork and coding
License: Apache-2.0
URL: https://pikpam.com
ExclusiveArch: x86_64

%description
Native Rust desktop workspace for Pikpam / Agent Gitu with bundled local server,
instant Local/Cloud switching, and automatic updates.

%install
mkdir -p %{buildroot}/opt/pikpam %{buildroot}/usr/bin %{buildroot}/usr/share/applications %{buildroot}/usr/share/icons/hicolor/256x256/apps
cp -a ${DEB_ROOT}/opt/pikpam/. %{buildroot}/opt/pikpam/
ln -sf /opt/pikpam/pikpam %{buildroot}/usr/bin/pikpam
cp ${DEB_ROOT}/usr/share/applications/pikpam.desktop %{buildroot}/usr/share/applications/pikpam.desktop
cp ${DEB_ROOT}/usr/share/icons/hicolor/256x256/apps/pikpam.png %{buildroot}/usr/share/icons/hicolor/256x256/apps/pikpam.png

%files
/opt/pikpam
/usr/bin/pikpam
/usr/share/applications/pikpam.desktop
/usr/share/icons/hicolor/256x256/apps/pikpam.png

%post
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database /usr/share/applications || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q /usr/share/icons/hicolor || true
EOF

rpmbuild --define "_topdir $RPM_TOP" --define "_binary_payload w2.xzdio" -bb "$RPM_TOP/SPECS/pikpam.spec" >/dev/null
BUILT_RPM="$(find "$RPM_TOP/RPMS" -name '*.rpm' | head -n 1)"
if [ -z "$BUILT_RPM" ] || [ ! -f "$BUILT_RPM" ]; then
  echo "rpmbuild failed to produce an RPM file" >&2
  exit 1
fi
RPM_OUT="$OUT_DIR/Pikpam-${VERSION}-x86_64.rpm"
cp -f "$BUILT_RPM" "$RPM_OUT"
write_sha "$RPM_OUT"

# ─── 3. Universal .AppImage ──────────────────────────────────────────────────
echo "=== [3/3] Packaging Pikpam-${VERSION}-x86_64.AppImage ==="
APPDIR="$WORK/Pikpam.AppDir"
mkdir -p "$APPDIR/usr/bin" "$APPDIR/usr/share/applications" "$APPDIR/usr/share/icons/hicolor/256x256/apps"
cp "$BIN_PATH" "$APPDIR/usr/bin/pikpam"
chmod 0755 "$APPDIR/usr/bin/pikpam"
cp -a "$SERVER_DIR" "$APPDIR/usr/bin/local-server"
cp "$ICON_PNG" "$APPDIR/pikpam.png"
cp "$ICON_PNG" "$APPDIR/.DirIcon"
cp "$ICON_PNG" "$APPDIR/usr/share/icons/hicolor/256x256/apps/pikpam.png"

cat > "$APPDIR/pikpam.desktop" << 'EOF'
[Desktop Entry]
Type=Application
Name=Pikpam
GenericName=AI Coding & Cowork Assistant
Comment=Pikpam native desktop app with built-in local and cloud AI workspace
Exec=pikpam %U
Icon=pikpam
Terminal=false
Categories=Development;Utility;Office;
StartupWMClass=pikpam
EOF
cp "$APPDIR/pikpam.desktop" "$APPDIR/usr/share/applications/pikpam.desktop"

cat > "$APPDIR/AppRun" << 'EOF'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
export PATH="$HERE/usr/bin:$PATH"
exec "$HERE/usr/bin/pikpam" "$@"
EOF
chmod 0755 "$APPDIR/AppRun"

APPIMAGETOOL_CACHE="/tmp/appimagetool-x86_64.AppImage"
if [ ! -x "$APPIMAGETOOL_CACHE" ]; then
  echo "Downloading appimagetool-x86_64.AppImage..."
  curl -fSL --retry 3 -o "$APPIMAGETOOL_CACHE" \
    "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage"
  chmod +x "$APPIMAGETOOL_CACHE"
fi

APPIMAGE_TOOL_DIR="$WORK/appimagetool-extracted"
mkdir -p "$APPIMAGE_TOOL_DIR"
(cd "$APPIMAGE_TOOL_DIR" && "$APPIMAGETOOL_CACHE" --appimage-extract >/dev/null 2>&1)

APPIMAGE_OUT="$OUT_DIR/Pikpam-${VERSION}-x86_64.AppImage"
ARCH=x86_64 "$APPIMAGE_TOOL_DIR/squashfs-root/AppRun" --no-appstream "$APPDIR" "$APPIMAGE_OUT"
chmod 0755 "$APPIMAGE_OUT"
write_sha "$APPIMAGE_OUT"

echo "All 3 Linux installers (.deb, .rpm, .AppImage) built successfully in $OUT_DIR!"
