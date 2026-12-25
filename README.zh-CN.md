<p align="center">
  <img src="branding/mqdesk-logo-horizontal.svg" alt="MQDesk" width="360">
</p>

<p align="center">
  轻量级桌面 MQTT 调试工具
</p>

<p align="center">
  MQTT 3.1.1 · MQTT 5.0 · MQTT · MQTTS · WS · WSS
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a> ·
  <a href="SECURITY.md">安全报告</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

<p align="center">
  <a href="https://github.com/andyxqq/MQDesk/actions/workflows/ci.yml"><img alt="Desktop CI" src="https://github.com/andyxqq/MQDesk/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <img alt="Windows 10/11 x64" src="https://img.shields.io/badge/Windows-10%2F11%20x64-0078D4">
  <img alt="macOS Apple Silicon &amp; Intel" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-333333">
  <img alt="Linux x64" src="https://img.shields.io/badge/Linux-x64-FCC624">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-238636"></a>
</p>

# MQDesk

MQDesk 是一款桌面 MQTT 调试工具，用于连接 MQTT Broker、管理订阅、查看和发布消息、检查文本或二进制 Payload，并保留本地消息记录。

> MQDesk 目前仍处于早期开发阶段，打包目标为 Windows x64、macOS（arm64 和 x64） 和 Linux x64。

<p align="center">
  <img src="docs/images/workspace.png" alt="MQDesk 消息工作区" width="920">
</p>

<p align="center">
  <img src="docs/images/connection.png" alt="MQDesk 连接设置" width="720">
</p>

## 功能

- 支持 MQTT 3.1.1 和 MQTT 5.0
- 支持 MQTT、MQTTS、WebSocket 和安全 WebSocket
- 支持多个连接、分组、订阅和自动重连
- 支持持久会话和会话恢复状态查看
- 支持 Text、JSON、HEX 和 Base64 Payload
- 支持实时消息列表、Topic 搜索和收发统计
- 支持本地消息历史、筛选以及 JSON / CSV 导出
- 支持遗嘱消息配置
- 支持定时发布、变量、收藏和快捷指令
- 支持明文连接备份和加密连接备份
- 使用本地 SQLite 保存连接配置和归档消息
- 支持简体中文和英文界面

## 下载

在 [GitHub Releases](https://github.com/andyxqq/MQDesk/releases) 选择对应平台的安装包。若暂无可用版本，请[从源码构建](#从源码构建)。

- macOS 用户请按芯片选择安装包。Apple Silicon 下载 `macOS-arm64.dmg`，Intel 下载 `macOS-x64.dmg`。打开磁盘映像，将 MQDesk 拖入「应用程序」，然后推出磁盘映像。应用仅使用临时签名，未经 Apple 公证。如果系统阻止首次启动，请先验证下载来源和文件完整性，确认可信后再前往「系统设置 → 隐私与安全性」选择「仍要打开」。
- Linux x64 安装版（Ubuntu 24.04 或满足依赖的 Debian 系统）在下载目录执行 `sudo apt install ./MQDesk-*-Linux-x64.deb`，自动安装依赖和应用菜单入口。升级时指定新版文件，卸载用 `sudo apt remove mqdesk`。
- Linux x64 便携版用户解压 `.tar.gz` 后运行 `./MQDesk/MQDesk`。需要 GTK 4.14+ 和 WebKitGTK 6.0（Ubuntu 24.04 可安装 `libgtk-4-1 libwebkitgtk-6.0-4`）。
- 两个平台均需手动更新，可用 `shasum -a 256 文件名` 对照 `SHA256SUMS.txt`。

如需在 Linux 应用菜单中显示 MQDesk，解压后执行以下命令，并确保桌面会话的 `PATH` 包含 `~/.local/bin`。

```sh
cd MQDesk
install -Dm755 MQDesk ~/.local/bin/MQDesk
install -Dm644 MQDesk.png "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps/MQDesk.png"
install -Dm644 MQDesk.desktop "${XDG_DATA_HOME:-$HOME/.local/share}/applications/MQDesk.desktop"
```

### macOS 首次打开

如果系统提示无法验证开发者，请先核对下载来源和校验值。确认可信后，在 Finder 中尝试打开 MQDesk，再到「系统设置 → 隐私与安全性」找到 MQDesk，点「仍要打开」并按提示验证身份。如果系统提示应用有恶意软件或已损坏，请停止运行。

### Windows

Windows 10/11 x64 的安装版和免安装版都需要 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。

- **Setup-x64.exe** 安装到当前用户目录。手动安装前从托盘退出 MQDesk。
- **Standalone-x64.zip** 解压后运行 `MQDesk.exe`。两种版本默认共用 `%LOCALAPPDATA%\MQDesk` 中的数据库。跨设备迁移请使用加密备份。

两种版本都可在设置中检查更新，优先遵循环境变量代理（`HTTPS_PROXY`/`HTTP_PROXY`），未设置时自动读取 Windows 系统代理（PAC、手动代理或 WPAD）。下载时关闭弹窗即可转到后台，点击标题栏进度可重新打开。临时网络错误最多重试三次。中断或重启后再次下载同一版本可续传。验证成功后可选立即安装或退出时安装。最小化到托盘不会触发安装。安装会断开 MQTT 并重启应用，免安装版目录需可写。

请预留更新包、程序备份及数据库快照所需空间。安装前保留 `mqdesk.sqlite3.pre-update`。新版启动期间退出或 60 秒内未就绪时尝试恢复旧程序和数据库。若文件被占用，先关闭其他实例并按错误提示检查备份。
- 下载后用 PowerShell 的 `Get-FileHash <文件路径> -Algorithm SHA256` 与 `SHA256SUMS.txt` 比对。未签名的程序可能触发 SmartScreen 提示。

卸载默认保留数据。若两次确认删除默认数据库，免安装版也会失去其中的连接、密码及消息。自定义数据目录和导出的备份不在清理范围内。

## 快速开始

1. 启动 `MQDesk.exe`，点击「新建连接」。
2. 填写自己的 Broker 地址、端口和唯一的客户端 ID，建立连接。
3. 订阅 `mqdesk/demo/your-id`，将 `your-id` 换成随机字符串，等待订阅成功。
4. 向同一主题发布 `{"hello":"MQDesk"}`，保持默认订阅选项。消息列表中应出现一条发送记录和一条内容相同的接收记录。

没有自己的 Broker 时，可用 `broker.emqx.io:1883` 测试。该公共服务使用明文 TCP，其他人可以读取或发布消息。仅使用模拟数据，不要发送凭据或隐私信息。

## 连接方式

| 方式 | 常见默认端口 |
| --- | ---: |
| MQTT | 1883 |
| MQTTS | 8883 |
| WS | 8083 |
| WSS | 8084 |

TLS 连接要求 TLS 1.2 或更高版本，并始终验证证书链和主机名。单个连接可以配置私有 CA。请勿在连接设置中粘贴私钥。

MQTT 3.1.1 使用 Clean Session 控制会话行为。MQTT 5.0 使用 Clean Start 和会话过期时间。测试会话恢复时，应保持 Broker 地址、Client ID 和会话配置一致。

## 消息和历史记录

发布编辑器支持 Text、JSON、HEX 和 Base64。收到和发布的 Payload 可以使用 UTF-8、ASCII、HEX 或 Base64 查看。消息历史支持按 Topic、时间和方向筛选，并可导出为 JSON 或 CSV。导出文件中的二进制 Payload 使用 Base64 表示。

桌面端使用本地 SQLite 保存连接配置和消息历史。可以设置全局归档规则，也可以按保留策略或删除连接清理归档消息。

## 连接备份

连接备份可以包含分组、订阅、变量、遗嘱消息、收藏、定时任务、偏好设置和快捷指令。

- 明文导出不包含连接密码，但其他配置值仍然可读取。
- 加密导出包含连接密码，需要单独设置备份密码。
- 分享文件前，请检查主机地址、查询参数、证书、遗嘱内容和导出的消息。

## 从源码构建

### macOS 和 Linux

安装下方列出的 Go 和 Node.js，在仓库根目录运行 `./build.sh`，按当前架构打包到 `build/release/`。macOS 需要 Xcode 命令行工具、启用 CGO 并安装 `create-dmg`（`brew install create-dmg`）。若系统提示终端请求控制 Finder，请允许，以便设置 DMG 窗口布局。Linux 需要 `shasum`（Ubuntu 的 `libdigest-sha-perl`）。Linux x64 安装 `dpkg` 后会同时生成 `.deb` 和 `.tar.gz`，缺少 `dpkg-deb` 时仅生成便携包。

### Windows 环境要求

- Windows 桌面构建和运行环境
- Go 1.27.5
- Node.js 24 或更高版本，需安装 Corepack
- pnpm 10.34.10
- Windows WebView2 Runtime

在仓库根目录执行：

```powershell
corepack enable
powershell -NoProfile -File build.ps1
```

可执行文件输出到 `build/MQDesk.exe`。

使用 [Inno Setup 7.1.1](https://github.com/jrsoftware/issrc/releases/tag/is-7_1_1) 打包。将 `ISCC.exe` 加入 PATH，或用 `-Compiler` 指定其完整路径。

```powershell
.\build.ps1 -Test -Package
```

产物位于 `build/release/`。版本取自 `frontend/package.json` 的 `version`（三段数字）。推送匹配的 `vX.Y.Z` 标签会运行三个平台的 CI，测试通过后自动发布 GitHub Release。

### 配置升级签名

客户端和发布任务共用 `packaging/update-public-key.pem`。维护者只需在 GitHub Actions 仓库 Secrets 中配置 `MQDESK_UPDATE_PRIVATE_KEY`，值为匹配的完整 Ed25519 PEM 私钥。限制发布标签创建权限，离线备份私钥。已发布版本依赖原公钥，后续升级请沿用同一密钥对。

仅在独立分支项目首次建立自己的签名密钥时，从仓库根目录使用 OpenSSL 3 执行以下命令。只提交公钥。

```sh
( set -C; umask 077; mkdir -p ~/.config/mqdesk &&
  openssl genpkey -algorithm ED25519 > ~/.config/mqdesk/mqdesk-update.pem ) &&
openssl pkey -in ~/.config/mqdesk/mqdesk-update.pem -pubout -out packaging/update-public-key.pem
```

发布任务签署并验证 `SHA256SUMS.txt`，密钥缺失或不匹配会阻止发布。此签名与 Windows Authenticode 独立。未签名版本仅支持手动下载。自动安装使用 Windows PowerShell 5.1。

单独构建前端：

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm run build
```

## 测试

从仓库根目录执行。`pnpm test` 先运行单元测试，再构建前端并执行浏览器测试（Windows 需要 Edge，macOS 需要 Chrome）。Go 会嵌入 `frontend/dist/index.html`，所以请先完成前端构建。

```powershell
cd frontend
pnpm install --frozen-lockfile
pnpm test
cd ..
go test ./...
go vet ./...
```

以下命令在 `frontend/` 目录执行。仅运行单元测试可用 `pnpm run test:unit`。

桌面回归测试使用已构建的 EXE 和 WebView2。部分场景使用本地 MQTT Broker 或 EMQX 公共 Broker：

```powershell
pnpm run test:desktop
pnpm run test:desktop -- --mqtt
pnpm run test:desktop -- --public
pnpm run test:desktop -- --measure
```

浏览器测试截图保存在 `build/screenshots/`。Windows 升级测试见[验证清单](docs/testing/update-verification.md)。

## 数据和安全

- Windows 连接密码使用 Windows DPAPI 保护。
- macOS 和 Linux 将 AES-256-GCM 密钥保存在 `mqdesk.sqlite3` 同目录的 `profile.key`（权限 `0600`）。macOS 迁移旧密码时可能需要一次钥匙串授权。请妥善备份这两个文件，能读取两者的人可以解密已保存的密码。
- TLS 连接验证证书链和主机名。
- 连接备份和消息导出可能包含敏感信息。
- 请勿提交凭据、私钥、真实 Broker 数据、数据库文件或连接备份。

## 项目状态

MQDesk 仍在积极开发中。首个稳定版本发布前，接口、备份格式和平台支持范围可能发生变化。详见[更新日志](CHANGELOG.md)。

欢迎[反馈问题或提出建议](https://github.com/andyxqq/MQDesk/issues/new/choose)。提交代码前请阅读[贡献指南](CONTRIBUTING.md)。发现漏洞请按[安全指南](SECURITY.md)私下报告。

## License

MQDesk 使用 [MIT License](LICENSE)。

分发 MQDesk 时请附上[第三方许可证声明](THIRD_PARTY_NOTICES.md)。
