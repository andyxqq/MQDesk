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
    [[ $(go env CGO_ENABLED) == 1 ]] || { echo 'macOS requires CGO_ENABLED=1' >&2; exit 1; }
    app="$stage/MQDesk.app"
    mkdir -p "$app/Contents/"{MacOS,Resources}
    go build -trimpath -ldflags='-s -w' -o "$app/Contents/MacOS/MQDesk" .
    cp LICENSE THIRD_PARTY_NOTICES.md "$app/Contents/Resources/"
    mkdir "$stage/MQDesk.iconset"
    for size in 16 32 128 256; do
      sips -s format png -z "$size" "$size" packaging/windows/MQDesk.ico \
        --out "$stage/MQDesk.iconset/icon_${size}x${size}.png" >/dev/null
    done
    iconutil -c icns "$stage/MQDesk.iconset" -o "$app/Contents/Resources/MQDesk.icns"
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
    file="MQDesk-$version-macOS-$arch.app.zip"
    ditto -c -k --keepParent "$app" "$out/$file"
    ;;
  linux)
    mkdir "$stage/MQDesk"
    go build -trimpath -ldflags='-s -w' -o "$stage/MQDesk/MQDesk" .
    cp LICENSE THIRD_PARTY_NOTICES.md "$stage/MQDesk/"
    file="MQDesk-$version-Linux-$arch.tar.gz"
    tar -czf "$out/$file" -C "$stage" MQDesk
    ;;
  *) echo "Unsupported platform: $os" >&2; exit 1 ;;
esac
(cd "$out" && shasum -a 256 "$file" > "$file.sha256")
