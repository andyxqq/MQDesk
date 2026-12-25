<p align="center">
  <img src="branding/mqdesk-logo-horizontal.svg" alt="MQDesk" width="360">
</p>

<p align="center">
  A lightweight desktop MQTT debugging tool
</p>

<p align="center">
  MQTT 3.1.1 · MQTT 5.0 · MQTT · MQTTS · WS · WSS
</p>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://github.com/andyxqq/MQDesk/actions/workflows/ci.yml"><img alt="Desktop CI" src="https://github.com/andyxqq/MQDesk/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <img alt="Windows 10/11 x64" src="https://img.shields.io/badge/Windows-10%2F11%20x64-0078D4">
  <img alt="macOS Apple Silicon &amp; Intel" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-333333">
  <img alt="Linux x64" src="https://img.shields.io/badge/Linux-x64-FCC624">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-238636"></a>
</p>

# MQDesk

MQDesk is a desktop MQTT debugging tool for inspecting, publishing, and testing MQTT messages. It provides a focused workspace for connecting to MQTT brokers, managing subscriptions, reviewing message history, and working with text or binary payloads.

> MQDesk is currently an early-stage project. Builds target Windows x64, macOS (arm64 and x64) and Linux x64.

<p align="center">
  <img src="docs/images/workspace.png" alt="MQDesk message workspace" width="920">
</p>

<p align="center">
  <img src="docs/images/connection.png" alt="MQDesk connection settings" width="720">
</p>

## Features

- MQTT 3.1.1 and MQTT 5.0
- MQTT, MQTTS, WebSocket, and secure WebSocket transports
- Multiple connections, groups, subscriptions, and automatic reconnect
- Persistent MQTT sessions with session recovery status
- Publish and inspect Text, JSON, HEX, and Base64 payloads
- Real-time message list with topic search and receive/send statistics
- Local message history with filtering and JSON or CSV export
- Last Will and Testament configuration
- Scheduled publishing, variables, favorites, and quick commands
- Plain and password-protected connection backups
- Local SQLite storage for profiles and archived messages
- English and Simplified Chinese interface

## Download

Choose a package from [GitHub Releases](https://github.com/andyxqq/MQDesk/releases). If none is available, [build from source](#build-from-source).

- On macOS, choose the file ending in `macOS-arm64.dmg` for Apple Silicon or `macOS-x64.dmg` for Intel. Open the disk image, drag MQDesk to Applications, then eject the disk image. The app is ad hoc signed and has not been notarized by Apple. If Gatekeeper blocks first launch, verify the download and its source before choosing **System Settings → Privacy & Security → Open Anyway**.
- On Ubuntu 24.04 or compatible Debian-based x64 systems, run `sudo apt install ./MQDesk-*-Linux-x64.deb` in the download directory to install dependencies and the application menu entry. Specify the new file to upgrade. Uninstall with `sudo apt remove mqdesk`.
- For the portable Linux x64 build, extract `.tar.gz` and run `./MQDesk/MQDesk`. Requires GTK 4.14+ and WebKitGTK 6.0 (`libgtk-4-1 libwebkitgtk-6.0-4` on Ubuntu 24.04).
- Update manually on both platforms. Compare `shasum -a 256 <file>` with `SHA256SUMS.txt`.

For an optional Linux application menu entry, run these commands after extraction. Ensure `~/.local/bin` is on your desktop session’s `PATH`.

```sh
cd MQDesk
install -Dm755 MQDesk ~/.local/bin/MQDesk
install -Dm644 MQDesk.png "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps/MQDesk.png"
install -Dm644 MQDesk.desktop "${XDG_DATA_HOME:-$HOME/.local/share}/applications/MQDesk.desktop"
```

### First launch on macOS

If macOS cannot verify the developer, check the download source and checksum first. If you trust the app, try opening MQDesk in Finder, then go to System Settings → Privacy & Security, select Open Anyway for MQDesk and authenticate. Stop if macOS reports malware or a damaged app.

### Windows

Both Windows 10/11 x64 packages require [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

- **Setup-x64.exe** installs for the current user. Exit from the tray before manual upgrades.
- **Standalone-x64.zip** runs after extraction. Both editions share the database in `%LOCALAPPDATA%\MQDesk` by default. Use encrypted backups to migrate between devices.

Both editions support updates in Settings, using environment proxy variables (`HTTPS_PROXY`/`HTTP_PROXY`) or Windows system proxy settings (PAC, manual proxy, or WPAD). Close the download dialog to continue in the background and click progress in the title bar to reopen it. Transient network errors trigger up to three retries. Download the same release again to resume after interruption or restart. After verification, choose Install now or Install on exit. Minimizing to the tray does not trigger installation. Installation disconnects MQTT and restarts MQDesk. Standalone requires a writable application directory.

Allow space for the package, previous application files and database snapshot (mqdesk.sqlite3.pre-update). If the new process exits before readiness or fails to become ready within 60 seconds, the updater attempts to restore the previous files and database. If files are busy, close other instances and check the backup location in the error dialog.
- Compare the output of `Get-FileHash <path> -Algorithm SHA256` with `SHA256SUMS.txt`. Unsigned builds may trigger SmartScreen warnings.

Uninstall keeps data by default. Confirming deletion twice removes the default database including connections, passwords and history for both editions. Custom data directories and exported backups are left intact.

## Quick start

1. Start `MQDesk.exe` and select **New connection**.
2. Enter your broker host, port and a unique client ID, then connect.
3. Subscribe to `mqdesk/demo/your-id`, replacing `your-id` with a random string. Wait for the subscription to succeed.
4. Publish `{"hello":"MQDesk"}` to that same topic. With default subscription options, you should see both a sent message and a received copy in the message list.

For a quick test without your own broker, try `broker.emqx.io:1883`. This public broker uses unencrypted TCP. Others can read and publish messages. Use synthetic data and never send credentials or private information.

## Connection support

| Transport | Typical default port |
| --- | ---: |
| MQTT | 1883 |
| MQTTS | 8883 |
| WS | 8083 |
| WSS | 8084 |

TLS connections require TLS 1.2 or later and validate the certificate chain and host name. A private CA can be supplied for an individual connection. Never paste a private key into the connection settings.

MQTT 3.1.1 uses Clean Session for session behavior. MQTT 5.0 uses Clean Start and session expiry. Keep the broker address, client ID, and session settings consistent when testing session recovery.

## Messages and history

The message editor supports Text, JSON, HEX, and Base64 input. Received and published payloads can be viewed as UTF-8, ASCII, HEX, or Base64. Message history can be filtered by topic, time, and direction, then exported as JSON or CSV. Binary payloads are stored as Base64 in exports.

The desktop application stores profiles and message history in a local SQLite database. Message archiving can be configured globally, and archived messages can be removed by retention policy or connection deletion.

## Backups

Connection backups can include groups, subscriptions, variables, Last Will settings, favorites, scheduled tasks, preferences, and quick commands.

- Plain exports omit connection passwords, but other configuration values remain readable.
- Encrypted exports include connection passwords and use an independent backup password.
- Review host names, query parameters, certificates, Last Will content, and exported messages before sharing a file.

## Build from source

### macOS and Linux

Install Go and Node.js as listed below. Run `./build.sh` from the repository root to package the host architecture in `build/release/`. macOS requires Xcode Command Line Tools, CGO enabled and `create-dmg` (`brew install create-dmg`). Allow Terminal to control Finder if prompted to arrange the DMG window. Linux requires `shasum` (`libdigest-sha-perl` on Ubuntu). On Linux x64, install `dpkg` to build both `.deb` and `.tar.gz`. Without `dpkg-deb`, only the portable archive is built.

### Windows requirements

- Windows for the desktop build and runtime
- Go 1.27.5
- Node.js 24 or later with Corepack installed
- pnpm 10.34.10
- Windows WebView2 Runtime for desktop execution

Build the frontend and desktop application from the repository root:

```powershell
corepack enable
powershell -NoProfile -File build.ps1
```

The executable is written to `build/MQDesk.exe`.

Use [Inno Setup 7.1.1](https://github.com/jrsoftware/issrc/releases/tag/is-7_1_1) for packaging. Add `ISCC.exe` to PATH or pass its full path with `-Compiler`.

```powershell
.\build.ps1 -Test -Package
```

Packages are written to `build/release/`. The three-part numeric version comes from `frontend/package.json`. Pushing a matching `vX.Y.Z` tag runs CI on all three platforms and automatically publishes a GitHub Release after the checks pass.

### Update signing

The client and release workflow share `packaging/update-public-key.pem`. Set the GitHub Actions repository secret `MQDESK_UPDATE_PRIVATE_KEY` to the matching complete Ed25519 PEM private key. Protect release tags, back up the private key offline and reuse the pair so existing clients can verify updates.

Only for a fork establishing its own signing identity, run these commands once from the repository root with OpenSSL 3. Commit only the public key.

```sh
( set -C; umask 077; mkdir -p ~/.config/mqdesk &&
  openssl genpkey -algorithm ED25519 > ~/.config/mqdesk/mqdesk-update.pem ) &&
openssl pkey -in ~/.config/mqdesk/mqdesk-update.pem -pubout -out packaging/update-public-key.pem
```

The release job signs and verifies `SHA256SUMS.txt`. Missing or mismatched keys block publication. This signature is independent of Windows Authenticode. Unsigned releases offer manual downloads only. Automatic installation requires Windows PowerShell 5.1.

To build the frontend separately:

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm run build
```

## Testing

Start at the repository root. `pnpm test` runs unit tests, builds the frontend, then runs browser tests using Edge on Windows or Chrome on macOS. Build the frontend before running Go tests because Go embeds `frontend/dist/index.html`.

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm test
cd ..
go test ./...
go vet ./...
```

Run the following commands from `frontend/`. Use `pnpm run test:unit` for unit tests alone.

Desktop regression tests use a built executable and WebView2. Some scenarios use a local MQTT broker or the public EMQX broker:

```powershell
pnpm run test:desktop
pnpm run test:desktop -- --mqtt
pnpm run test:desktop -- --public
pnpm run test:desktop -- --measure
```

Browser tests save screenshots in `build/screenshots/`. See the [Windows upgrade checklist (Chinese)](docs/testing/update-verification.md).

## Data and security

- Windows connection passwords are protected with Windows DPAPI.
- On macOS and Linux, MQDesk stores its AES-256-GCM key in `profile.key` (mode `0600`) beside `mqdesk.sqlite3`. Migration on macOS may require one Keychain approval. Back up both files securely. Anyone who can read both can decrypt saved passwords.
- TLS connections validate certificate chains and host names.
- Connection backups and message exports may contain sensitive information.
- Never commit credentials, private keys, real broker data, database files, or connection backups.

## Project status

MQDesk is under active development. APIs, backup formats, and platform support may change before the first stable release. See the [changelog](CHANGELOG.md).

[Report a bug or suggest a feature](https://github.com/andyxqq/MQDesk/issues/new/choose), or read the [contribution guide](CONTRIBUTING.md) to submit a patch. Follow the [security policy](SECURITY.md) to report vulnerabilities privately.

## License

MQDesk is licensed under the [MIT License](LICENSE).

Include the [third-party notices](THIRD_PARTY_NOTICES.md) with all distributions.
