#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

os=$(go env GOOS)
arch=$(go env GOARCH)
case "$arch" in
  amd64) arch=x64 ;;
  arm64) ;;
  *) echo "Unsupported architecture: $arch" >&2; exit 1 ;;
esac
version=$(node -p "require('./frontend/package.json').version")
(
  cd frontend
  manager=$(node -p "require('./package.json').packageManager")
  npx --yes "$manager" install --frozen-lockfile
  npx --yes "$manager" run build
)

out=build/release
mkdir -p "$out"
stage=$(mktemp -d build/package.XXXXXX)
trap 'rm -rf "$stage"' EXIT
case "$os" in
  darwin)
    command -v create-dmg >/dev/null || { echo "Install create-dmg: brew install create-dmg" >&2; exit 1; }
    [[ $(go env CGO_ENABLED) == 1 ]] || { echo 'macOS requires CGO_ENABLED=1' >&2; exit 1; }
    app="$stage/image/MQDesk.app"
    mkdir -p "$app/Contents/"{MacOS,Resources}
    go build -trimpath -ldflags='-s -w' -o "$app/Contents/MacOS/MQDesk" .
    cp LICENSE THIRD_PARTY_NOTICES.md "$app/Contents/Resources/"
    cp packaging/macos/MQDesk.icns "$app/Contents/Resources/"
    cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>MQDesk</string>
  <key>CFBundleExecutable</key><string>MQDesk</string>
  <key>CFBundleIconFile</key><string>MQDesk.icns</string>
  <key>CFBundleIdentifier</key><string>com.github.andyxqq.mqdesk</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
</dict></plist>
EOF
    plutil -lint "$app/Contents/Info.plist"
    codesign --force --sign - "$app"
    codesign --verify --strict "$app"
    file="MQDesk-$version-macOS-$arch.dmg"
    create-dmg \
      --volname MQDesk --volicon packaging/macos/MQDesk.icns \
      --background packaging/macos/background.tiff \
      --window-pos 200 120 --window-size 660 420 --icon-size 120 \
      --icon MQDesk.app 165 205 --hide-extension MQDesk.app \
      --app-drop-link 495 205 \
      "$stage/$file" "$stage/image"
    hdiutil verify "$stage/$file"
    mv "$stage/$file" "$out/$file"
    ;;
  linux)
    mkdir "$stage/MQDesk"
    go build -trimpath -ldflags='-s -w' -o "$stage/MQDesk/MQDesk" .
    cp LICENSE THIRD_PARTY_NOTICES.md packaging/linux/MQDesk.{desktop,png} "$stage/MQDesk/"
    file="MQDesk-$version-Linux-$arch.tar.gz"
    tar -czf "$out/$file" -C "$stage" MQDesk
    if [[ "$arch" == x64 ]] && command -v dpkg-deb >/dev/null; then
      deb="MQDesk-$version-Linux-$arch.deb"
      root="$stage/deb"
      mkdir -p "$root/DEBIAN" "$root/usr/bin" "$root/usr/share/"{applications,icons/hicolor/512x512/apps,doc/mqdesk}
      cat > "$root/DEBIAN/control" <<EOF
Package: mqdesk
Version: $version
Architecture: amd64
Section: net
Priority: optional
Maintainer: andyxqq <andyxqq@users.noreply.github.com>
Homepage: https://github.com/andyxqq/MQDesk
Depends: libgtk-4-1 (>= 4.14), libwebkitgtk-6.0-4
Description: Desktop MQTT client for inspecting, publishing and testing messages
EOF
      install -m755 "$stage/MQDesk/MQDesk" "$root/usr/bin/MQDesk"
      install -m644 packaging/linux/MQDesk.desktop "$root/usr/share/applications/"
      install -m644 packaging/linux/MQDesk.png "$root/usr/share/icons/hicolor/512x512/apps/"
      install -m644 LICENSE "$root/usr/share/doc/mqdesk/copyright"
      install -m644 THIRD_PARTY_NOTICES.md "$root/usr/share/doc/mqdesk/"
      dpkg-deb --root-owner-group --build "$root" "$out/$deb"
      (cd "$out" && shasum -a 256 "$deb" > "$deb.sha256")
    else
      echo "Skipping .deb (requires Linux x64 target and dpkg-deb)" >&2
    fi
    ;;
  *) echo "Unsupported platform: $os" >&2; exit 1 ;;
esac
(cd "$out" && shasum -a 256 "$file" > "$file.sha256")
