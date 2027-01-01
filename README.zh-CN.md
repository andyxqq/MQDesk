<p align="center">
  <img src="branding/mqdesk-logo-horizontal.svg" alt="MQDesk" width="360">
</p>

<p align="center">
  轻量、高效、专为高频调试打造的桌面 MQTT 客户端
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

MQDesk 是一款面向物联网与后端开发者的跨平台桌面 MQTT 调试工具。除了完整的协议与连接管理外，它围绕**变量体系、动态 Payload 模板、键盘工作流、实时统计与高效消息排查**做了深度打磨，让你在多设备、多环境和高流量场景下也能轻松调试。

> MQDesk 目前仍处于早期开发阶段，预构建安装包覆盖 Windows x64、macOS（Apple Silicon 与 Intel x64）以及 Linux x64。

<p align="center">
  <img src="docs/images/workspace.png" alt="MQDesk 主工作区（浅色主题）：置顶连接、彩色订阅、快捷指令栏与右侧消息详情" width="960">
</p>

---

## 核心特色

### 1. 变量体系与动态 Payload 模板

在物联网联调中，同一套指令与主题往往需要频繁切换站点、产线或设备编号，并附带不重复的时间戳、序号和追踪 ID。MQDesk 将**连接级变量**与**内置动态变量**深度整合到发布区、快捷指令、收藏夹和定时任务中，真正做到一次定义、处处复用。

- **连接级自定义变量 `${name}`**：在每个连接中集中管理 `site`、`line`、`deviceId`、`tenant`、`fwVer` 等参数；同时支持在**订阅主题、发布主题和 Payload** 中复用，并在输入时实时预览解析后的真实 Topic。变量随连接备份一同导出，切换环境更省心。
- **动态 Payload 模板（Text / JSON）**：
  - 编辑器输入 `${` 自动弹出**候选补全框**，也可通过「插入变量」菜单一次性查看自定义变量与全部内置动态变量及说明。
  - 自动检测内容中的占位符并给出**一键开启**提示。
  - **实时渲染预览**不消耗自增序号，正式发送时才会重新生成时间、UUID 与随机数；并自动校验 JSON 语法和转义规则（字符串外仅允许数值型变量）。
  - 支持在**快捷指令、收藏夹、定时发布**中直接启用动态模板，轻松模拟连续遥测上报或压测指令。

| 内置变量 | 说明 | 示例输出 |
| --- | --- | --- |
| `${$clientId}` | 当前连接使用的 Client ID | `mqdesk-factory-ops` |
| `${$timestamp}` | 当前 Unix 秒级时间戳（整数） | `1798187936` |
| `${$timestampMs}` | 当前 Unix 毫秒级时间戳（整数） | `1798187936836` |
| `${$datetime}` | 当前 UTC ISO-8601 时间字符串 | `2026-12-25T08:38:56.836Z` |
| `${$uuid}` | 随机 UUID v4 | `631da841-c37b-4300-9390-171fb3110b67` |
| `${$randomInt(min,max)}` | 指定闭区间内的随机整数 | `22` |
| `${$increment}` | 按连接与来源独立递增的序号 | `1`, `2`, `3` … |

<p align="center">
  <img src="docs/images/variables.png" alt="MQDesk 连接变量管理弹窗" width="760">
</p>

<p align="center">
  <img src="docs/images/payload-templates.png" alt="深色主题下动态 Payload 模板与变量插入菜单" width="900">
</p>

<p align="center">
  <img src="docs/images/payload-preview.png" alt="动态 Payload 模板实时渲染预览" width="900">
</p>

### 2. 高效调试工作流与键盘优先

- **快捷指令栏**：把常用指令做成多色按钮，支持拖拽排序、悬停查看完整 Topic 与 Payload、一键发送，也可快速填入发布区、收藏或复制。
- **收藏夹与定时发布**：收藏支持**当前连接**与**全局收藏**两个作用域；定时任务支持自定义发送间隔与手动立即执行，并完整兼容变量和动态 Payload 模板。
- **快速查找弹窗（`Ctrl/⌘ + K`）**：无需离开键盘即可搜索并切换连接，或检索快捷指令直接填入发布区。
- **全局快捷键体系**：内置常用操作快捷键，设置页提供完整速查表。
- **顺手的小细节**：支持粘贴完整 Broker URL（自动解析协议、主机、端口与 WebSocket 路径，支持**撤销**）；支持从实时消息或归档消息一键**填入发布区**（支持**撤销**）。

| 快捷键 | 功能 | 说明 |
| --- | --- | --- |
| `Ctrl/⌘ + K` | 打开快速查找 | 搜连接仅切换，搜快捷指令仅填入 |
| `Ctrl/⌘ + Enter` | 发送当前草稿 | 焦点在发布区且满足发送条件 |
| `Ctrl/⌘ + F` | 聚焦消息搜索框 | 实时页搜实时列表，归档页搜归档 |
| `Ctrl/⌘ + Shift + F` | 格式化 JSON | 焦点在发布编辑器且为 JSON 格式 |
| `Ctrl/⌘ + S` | 收藏当前消息 | 发布区收藏草稿，列表/详情收藏选中项 |
| `Ctrl/⌘ + N` | 新建连接 | 无阻塞弹窗且配置加载完成 |
| `Alt/⌥ + ↑ / ↓` | 上一条 / 下一条消息 | 按当前筛选结果快速浏览 |
| `Esc` | 逐层退出 | 依次关闭菜单/弹窗，退出搜索/详情/展开行 |

<p align="center">
  <img src="docs/images/quick-palette.png" alt="MQDesk 快速查找弹窗（Ctrl/⌘ + K）" width="760">
</p>

### 3. 专业的消息查看与筛选体验

- **多格式发布与多编码查看**：发布编辑器支持 **Text / JSON / HEX / Base64**（含 JSON 格式化）；接收与发送消息支持 **UTF-8 / GBK / ASCII / HEX / Base64** 切换查看（针对国内串口透传、工控设备调试尤其友好）。
- **右侧详情面板与消息快照**：支持可拖拽调宽的右侧详情分栏（窄屏自动切为浮层），并可保留消息快照方便对照排查。
- **强力筛选与方案保存**：支持按订阅、方向、关键词、**正文排除**、区分大小写和**可中止的正则筛选**，并实时高亮命中关键词；筛选条件可**按连接保存为方案**，随时一键切换。
- **大流量依然从容**：统一毫秒级时间戳保证收发顺序准确；上滚自动暂停滚动跟随并提示新增消息数；支持**三档显示密度**（紧凑 / 标准 / 宽松）且切换时保持阅读位置；长主题智能保留末级路径，关键设备名一眼可见。

### 4. 实时流量统计与连接排障

- **连接消息统计面板**：实时展示在线时长、累计收发条数与字节、异常断线与重连记录、**5 秒滑动窗口**收发速率与字节速率，以及按 Topic 拆解的可排序明细表。
- **连接失败诊断引导**：按连接阶段给出清晰的排查建议与**脱敏技术详情**；当部分订阅被 Broker 拒绝时自动隔离，支持**单个订阅重试**而无需整条重连。
- **独立连接日志**：记录连接、重连、订阅变更与发布错误，支持按级别（信息 / 警告 / 错误）筛选、搜索与一键复制。

<p align="center">
  <img src="docs/images/stats-panel.png" alt="MQDesk 实时消息统计面板：5 秒滑动窗口速率与 Topic 明细" width="780">
</p>

### 5. 本地消息归档、导出与数据安全

- **本地 SQLite 归档**：自动保存连接配置、草稿、发送历史与归档消息，可配置全局归档开关、单连接最大条数与保留天数。
- **高级历史搜索与导出**：支持按 Topic、排除词、区分大小写、正则、时间范围与方向筛选归档消息，一键导出全部或筛选结果为 **JSON / CSV**（二进制 Payload 以 Base64 保存）。
- **明文与加密备份**：连接备份可包含分组、订阅、变量、遗嘱消息、收藏、定时任务、偏好设置和快捷指令；加密备份采用独立备份密码，安全迁移连接密码。
- **本地凭据与传输安全**：Windows 连接密码使用 **Windows DPAPI** 保护；macOS 与 Linux 使用独立的 **AES-256-GCM** 密钥文件（`profile.key`，权限 `0600`）；TLS 连接强制 TLS 1.2+ 并验证证书链与主机名，支持为单个连接配置私有 CA。

<p align="center">
  <img src="docs/images/archive.png" alt="MQDesk 本地消息历史归档与高级筛选导出" width="940">
</p>

### 6. 多连接管理、跨平台与细节打磨

- **多连接并行管理**：支持多级分组与折叠、侧栏连接搜索、**本地置顶**；后台在线连接显示**未读消息数角标（上限 `999+`）**；订阅支持**别名、颜色标签**与单独启停开关。
- **完整 MQTT 支持**：MQTT 3.1.1 / 5.0，支持 MQTT、MQTTS、WS、WSS 四种传输方式、遗嘱消息（LWT）、Clean Session / Clean Start 与会话过期时间（可查看会话恢复状态）以及自动重连。
- **原生轻量体验**：Go 后端 + React 前端单文件嵌入，支持**浅色 / 深色 / 跟随系统**主题、**简体中文 / English** 界面切换以及关闭到系统托盘。
- **Windows、macOS 和 Linux 应用内安全更新**：基于 **Ed25519** 签名校验，支持后台下载、断点续传、失败自动回滚（`.deb` 除外，保留 `mqdesk.sqlite3.pre-update`），并自动适配环境变量代理及 Windows 系统代理（PAC / 手动代理 / WPAD）。

<p align="center">
  <img src="docs/images/connection.png" alt="MQDesk 连接设置：MQTT 5.0、MQTTS、私有 CA 与会话过期配置" width="760">
</p>

---

## 下载

在 [GitHub Releases](https://github.com/andyxqq/MQDesk/releases) 选择对应平台的安装包。若暂无可用版本，请[从源码构建](#从源码构建)。

- macOS 用户请按芯片选择安装包。Apple Silicon 下载 `macOS-arm64.dmg`，Intel 下载 `macOS-x64.dmg`。打开磁盘映像，将 MQDesk 拖入「应用程序」，然后推出磁盘映像。应用仅使用临时签名，未经 Apple 公证。如果系统阻止首次启动，请先验证下载来源和文件完整性，确认可信后再前往「系统设置 → 隐私与安全性」选择「仍要打开」。
- Linux x64 安装版（Ubuntu 24.04 或满足依赖的 Debian 系统）在下载目录执行 `sudo apt install ./MQDesk-*-Linux-x64.deb`，自动安装依赖和应用菜单入口。升级时指定新版文件，卸载用 `sudo apt remove mqdesk`。
- Linux x64 便携版用户解压 `.tar.gz` 后运行 `./MQDesk/MQDesk`。需要 GTK 4.14+ 和 WebKitGTK 6.0（Ubuntu 24.04 可安装 `libgtk-4-1 libwebkitgtk-6.0-4`）。
- macOS 从可写目录运行时支持在设置中检查并安装更新。Linux x64 便携版升级需要目录可写，`.deb` 版通过 `pkexec` 授权后由 APT 安装，不支持自动回滚。无法授权时请手动安装，可用 `shasum -a 256 文件名` 对照 `SHA256SUMS.txt`。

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
2. 填写自己的 Broker 地址、端口和唯一的客户端 ID（或直接粘贴完整地址如 `wss://broker.example.com:8084/mqtt` 自动填充），建立连接。
3. 订阅 `mqdesk/demo/your-id`，将 `your-id` 换成随机字符串，等待订阅成功。
4. 向同一主题发布 `{"hello":"MQDesk","ts":${$timestampMs},"id":"${$uuid}"}`，开启「动态变量」后即可体验变量预览与自动替换。消息列表中应出现一条发送记录和一条内容相同的接收记录。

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

## 连接备份

连接备份可以包含分组、订阅、变量、遗嘱消息、收藏、定时任务、偏好设置和快捷指令。

- 明文导出不包含连接密码，但其他配置值仍然可读取。
- 加密导出包含连接密码，需要单独设置备份密码。
- 分享文件前，请检查主机地址、查询参数、证书、遗嘱内容和导出的消息。

## 从源码构建

### macOS 和 Linux

安装下方列出的 Go 和 Node.js，在仓库根目录运行 `./build.sh`，按当前架构打包到 `build/release/`。macOS 需要 Xcode Command Line Tools、启用 CGO 并安装 `create-dmg`（`brew install create-dmg`）。若系统提示终端请求控制 Finder，请允许，以便设置 DMG 窗口布局。Linux 需要 `shasum`（Ubuntu 的 `libdigest-sha-perl`）。Linux x64 安装 `dpkg` 后会同时生成 `.deb` 和 `.tar.gz`，缺少 `dpkg-deb` 时仅生成便携包。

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

macOS 在图形桌面下进入 `frontend` 执行以下命令。脚本自动构建前端和带 `desktoptest` 标签的临时 Go 程序，使用独立 SQLite 和临时 WKWebView 会话。截图保存在 `build/screenshots/`。

```sh
pnpm run test:desktop                 # 示例和 100、1000 两档回放
pnpm run test:desktop -- --mqtt       # 本地 Aedes 回环、SQLite 和 390 px 归档弹窗
pnpm run test:desktop -- --debug      # 保留交互窗口，可用 Safari 网页检查器调试
```

组合使用 `--debug --mqtt` 可加载本地测试连接。退出客户端即可结束调试。Windows 使用已构建的 EXE 和 WebView2，公网 Broker 和空闲性能测试仅支持 Windows。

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
