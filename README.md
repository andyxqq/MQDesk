<p align="center">
  <img src="branding/mqdesk-logo-horizontal.svg" alt="MQDesk" width="360">
</p>

<p align="center">
  A lightweight, high-efficiency desktop MQTT client built for everyday debugging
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

MQDesk is a cross-platform desktop MQTT debugging tool for IoT and backend developers. Beyond complete protocol and connection management, it focuses on **reusable variables, dynamic payload templates, keyboard-driven workflows, live traffic statistics, and fast message inspection** so debugging stays effortless across multiple devices, environments, and high-throughput streams.

> MQDesk is currently an early-stage project. Prebuilt packages target Windows x64, macOS (Apple Silicon and Intel x64), and Linux x64.

<p align="center">
  <img src="docs/images/workspace.png" alt="MQDesk workspace (light theme) with pinned connections, color-coded subscriptions, quick commands, and side detail pane" width="960">
</p>

> Note: Screenshots below show the Simplified Chinese interface using mock data. MQDesk supports both English and Simplified Chinese.

---

## Highlights

### 1. Reusable Variables & Dynamic Payload Templates

During IoT integration, the same commands and topics are frequently reused across sites, lines, and devices—often requiring unique timestamps, sequence numbers, and trace IDs. MQDesk deeply integrates **per-connection variables** and **built-in dynamic template variables** across the composer, quick commands, favorites, and scheduled tasks so you define them once and reuse them everywhere.

- **Per-connection variables `${name}`**: Manage parameters such as `site`, `line`, `deviceId`, `tenant`, and `fwVer` in one place. Reuse them in **subscription topics, publish topics, and payloads**, with live topic preview as you type. Variables are exported alongside connection backups for painless environment switching.
- **Dynamic Payload Templates (Text / JSON)**:
  - Typing `${` inside the editor triggers an **autocomplete popup**, or open the **Insert variable** menu to browse custom variables and all built-in dynamic variables with descriptions.
  - Automatically detects dynamic placeholders in your payload and offers a **one-click enable** prompt.
  - **Live render preview** never consumes your sequence counter—timestamps, UUIDs, and random integers are regenerated when actually sent. Syntax and JSON escaping are validated automatically (only numeric variables are permitted outside JSON strings).
  - Works seamlessly inside **quick commands, favorites, and scheduled publishes** to simulate continuous telemetry or repeat test commands.

| Built-in variable | Description | Example output |
| --- | --- | --- |
| `${$clientId}` | Active connection Client ID | `mqdesk-factory-ops` |
| `${$timestamp}` | Current Unix timestamp in seconds (integer) | `1798187936` |
| `${$timestampMs}` | Current Unix timestamp in milliseconds (integer) | `1798187936836` |
| `${$datetime}` | Current UTC ISO-8601 datetime string | `2026-12-25T08:38:56.836Z` |
| `${$uuid}` | Random UUID v4 | `631da841-c37b-4300-9390-171fb3110b67` |
| `${$randomInt(min,max)}` | Random integer within the inclusive range | `22` |
| `${$increment}` | Monotonic counter scoped per connection and source | `1`, `2`, `3` … |

<p align="center">
  <img src="docs/images/variables.png" alt="MQDesk per-connection variables dialog" width="760">
</p>

<p align="center">
  <img src="docs/images/payload-templates.png" alt="Dynamic payload templates and variable insert menu in dark mode" width="900">
</p>

<p align="center">
  <img src="docs/images/payload-preview.png" alt="Live rendered preview of a dynamic payload template" width="900">
</p>

### 2. Fast Debugging Workflow & Keyboard-First Navigation

- **Quick command bar**: Turn frequent commands into color-coded buttons with drag-and-drop reordering, hover previews for full topic and payload, one-click publishing, and actions to apply to composer, favorite, or copy.
- **Favorites & scheduled publishing**: Save favorites scoped to either the **current connection** or **globally**. Schedule recurring publishes with custom intervals and manual run-now triggers—fully compatible with variables and dynamic payload templates.
- **Quick finder palette (`Ctrl/⌘ + K`)**: Jump to any connection or fill any quick command into the composer without leaving the keyboard.
- **Global shortcuts**: Consistent shortcuts across core actions, with a built-in cheat sheet in Settings.
- **Everyday time-savers**: Paste a full broker URL to auto-fill protocol, host, port, and WebSocket path (with **undo**); fill the composer directly from any live or archived message (with **undo**).

| Shortcut | Action | Scope |
| --- | --- | --- |
| `Ctrl/⌘ + K` | Open quick finder | Switch connections or fill quick commands |
| `Ctrl/⌘ + Enter` | Send current draft | Composer focused and ready to publish |
| `Ctrl/⌘ + F` | Focus message search | Live list on live tab, archive on archive tab |
| `Ctrl/⌘ + Shift + F` | Format JSON | Composer focused in JSON format |
| `Ctrl/⌘ + S` | Save favorite | Draft in composer, or selected row in list/detail |
| `Ctrl/⌘ + N` | New connection | No blocking dialog open |
| `Alt/⌥ + ↑ / ↓` | Previous / next message | Step through the currently filtered list |
| `Esc` | Layered dismiss | Menus/dialogs first, then search, detail pane, or expanded rows |

<p align="center">
  <img src="docs/images/quick-palette.png" alt="MQDesk quick finder palette (Ctrl/⌘ + K)" width="760">
</p>

### 3. Powerful Message Inspection & Filtering

- **Multi-format publishing & multi-encoding viewing**: Publish **Text / JSON / HEX / Base64** (with JSON formatting). Inspect received and sent payloads as **UTF-8 / GBK / ASCII / HEX / Base64**.
- **Resizable side detail pane & message snapshots**: Inspect formatted payloads in an adjustable side panel (automatically switches to an overlay on narrow windows) and keep message snapshots for comparison.
- **Advanced filtering & saved presets**: Filter by subscription, direction, keyword, **body exclusion**, case sensitivity, and **abortable regular expressions**, with live match highlighting. Save and manage filter presets **per connection**.
- **Built for busy streams**: Millisecond timestamps preserve exact send/receive ordering; scrolling up auto-pauses follow mode and counts incoming messages; switch between **three display densities** (compact / standard / relaxed) without losing your reading position; long topics preserve trailing path segments so device IDs remain visible.

### 4. Live Traffic Statistics & Troubleshooting

- **Per-connection statistics panel**: Track uptime, total received/sent counts and bytes, unexpected disconnects/reconnects, **5-second rolling message and byte rates**, and a sortable per-topic breakdown table.
- **Guided connection diagnostics**: Failure summaries explain what went wrong by stage and offer **redacted technical details**. Rejected subscriptions are isolated and can be **retried individually** without reconnecting everything.
- **Dedicated connection log**: Records connect, reconnect, subscription changes, and publish errors with level filtering (info / warning / error), search, and one-click copy.

<p align="center">
  <img src="docs/images/stats-panel.png" alt="MQDesk live message statistics panel with 5-second rolling rates and topic breakdown" width="780">
</p>

### 5. Local Archiving, Export & Security

- **Local SQLite storage**: Persists profiles, drafts, publish history, and archived messages locally, with configurable global archiving toggle, per-connection row limits, and retention days.
- **Advanced archive search & export**: Filter archived messages by topic, exclusion, case sensitivity, regex, time range, and direction, then export all or filtered results as **JSON / CSV** (binary payloads encoded as Base64).
- **Plain & encrypted backups**: Connection backups can include groups, subscriptions, variables, Last Will settings, favorites, scheduled tasks, preferences, and quick commands. Encrypted exports protect connection passwords with an independent backup password.
- **Credential & transport security**: Windows passwords are protected via **Windows DPAPI**; macOS and Linux store an **AES-256-GCM** key file (`profile.key`, mode `0600`) beside the database. TLS requires TLS 1.2+, verifies certificate chains and host names, and supports per-connection private CAs.

<p align="center">
  <img src="docs/images/archive.png" alt="MQDesk local message archive with filtering and JSON/CSV export" width="940">
</p>

### 6. Multi-Connection Management & Cross-Platform Polish

- **Multiple connections in parallel**: Organize with collapsible groups, sidebar search, and **local pinning**. Background online connections show **unread message badges (capped at `999+`)**. Subscriptions support **aliases, color labels**, and individual enable toggles.
- **Full MQTT support**: MQTT 3.1.1 and 5.0 over MQTT, MQTTS, WS, and WSS, with Last Will and Testament (LWT), Clean Session / Clean Start and Session Expiry (with session recovery status), and automatic reconnect.
- **Lightweight native desktop experience**: Go backend with single-file embedded React frontend, **Light / Dark / System** themes, **English / Simplified Chinese** UI, and close-to-tray support.
- **Signed in-app updates on Windows, macOS and Linux**: Verified with **Ed25519** signatures, supporting background downloads, resume after interruption, automatic rollback except for Debian packages (with `mqdesk.sqlite3.pre-update` snapshot), environment proxy variables, and Windows system proxies (PAC, manual, WPAD).

<p align="center">
  <img src="docs/images/connection.png" alt="MQDesk connection settings with MQTT 5.0, MQTTS, private CA, and session expiry" width="760">
</p>

---

## Download

Choose a package from [GitHub Releases](https://github.com/andyxqq/MQDesk/releases). If none is available, [build from source](#build-from-source).

- On macOS, choose the file ending in `macOS-arm64.dmg` for Apple Silicon or `macOS-x64.dmg` for Intel. Open the disk image, drag MQDesk to Applications, then eject the disk image. The app is ad hoc signed and has not been notarized by Apple. If Gatekeeper blocks first launch, verify the download and its source before choosing **System Settings → Privacy & Security → Open Anyway**.
- On Ubuntu 24.04 or compatible Debian-based x64 systems, run `sudo apt install ./MQDesk-*-Linux-x64.deb` in the download directory to install dependencies and the application menu entry. Specify the new file to upgrade. Uninstall with `sudo apt remove mqdesk`.
- For the portable Linux x64 build, extract `.tar.gz` and run `./MQDesk/MQDesk`. Requires GTK 4.14+ and WebKitGTK 6.0 (`libgtk-4-1 libwebkitgtk-6.0-4` on Ubuntu 24.04).
- On macOS, run the app from a writable folder and check for updates in Settings. Linux x64 portable updates require a writable folder. Debian installations use `pkexec` and APT with administrator approval. If unavailable, install manually. Compare `shasum -a 256 <file>` with `SHA256SUMS.txt`.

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
2. Enter your broker host, port and a unique client ID (or paste a full URL such as `wss://broker.example.com:8084/mqtt`), then connect.
3. Subscribe to `mqdesk/demo/your-id`, replacing `your-id` with a random string. Wait for the subscription to succeed.
4. Publish `{"hello":"MQDesk","ts":${$timestampMs},"id":"${$uuid}"}` to that same topic with **Dynamic variables** enabled to preview and auto-populate values. With default subscription options, you should see both a sent message and a received copy in the message list.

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

On macOS, run these commands from `frontend` in a graphical session. Each run builds the frontend and a temporary Go binary with the `desktoptest` tag, isolated SQLite data and an ephemeral WKWebView session. Screenshots go to `build/screenshots/`.

```sh
pnpm run test:desktop                 # sample and 100/1000 replay
pnpm run test:desktop -- --mqtt       # local Aedes loopback, SQLite and 390 px archive dialog
pnpm run test:desktop -- --debug      # interactive window for Safari Web Inspector
```

Combine `--debug --mqtt` for a local test profile. Quit the client to finish. On Windows, use a built EXE and WebView2. Public broker and idle metrics tests are Windows-only.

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
