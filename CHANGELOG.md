# Changelog · 更新日志

## Unreleased · 未发布

## v0.5.0

[v0.5.0 release notes · 发布说明](releases/v0.5.0.md)

- Find JSON fragments in mixed payloads, copy field paths and values, and preview timestamps.
- Right-click a message to filter by topic or JSON field. Compare raw text or JSON with the previous message or a message you choose, and inspect MQTT 5 properties.
- Switch connections without losing your filters, selection, pause state or scroll position during the session.
- Press `Ctrl/⌘ + Shift + M` to focus on live messages or history. Press `Esc` to restore the layout.
- On macOS, MQDesk checks whether the app is in use before installing an update.

### 中文

- 识别混合消息中的 JSON 片段，支持复制字段路径和值、预览时间戳。
- 右键按主题或 JSON 字段筛选消息。在详情栏查看 MQTT 5 属性，与上一条或指定消息对比原文和 JSON。
- 同一次运行中切换连接，保留各自的筛选条件、选中消息、暂停状态和滚动位置。
- 按 `Ctrl/⌘ + Shift + M` 进入实时或历史消息专注模式，按 `Esc` 恢复原布局。
- macOS 安装更新前检查应用占用情况。

## v0.4.0

[v0.4.0 release notes · 发布说明](releases/v0.4.0.md)

- Restore message history on demand and limit cached messages across connections. Pausing keeps the visible list stable.
- See archive backlog and write failures in the status bar. Filter history by exact topic or preset time range and cancel searches or exports.
- Keep connection controls on one line and check connection details and traffic in the bottom bar.
- Sort messages with millisecond precision to keep rapid requests and replies in order.
- Install signed updates from within MQDesk on macOS and Linux.

### 中文

- 按需恢复各连接的历史消息，限制缓存用量。暂停时保持当前消息列表不变。
- 底栏显示归档积压和写入失败。历史记录支持精确主题、快捷时间范围筛选，可取消搜索和导出。
- 连接操作集中在一行，底栏可查看连接信息与收发速率。
- 按毫秒时间排序，修复跨主题回复可能排在发送记录之前的问题。
- macOS 和 Linux 支持在应用内安装签名更新。

## v0.3.0

[v0.3.0 release notes · 发布说明](releases/v0.3.0.md)

- Inspect messages in the right pane by default. Double-click a row to expand the pane, search the payload, or fold JSON nodes. You can still switch to inline details.
- Collapse or maximize the publisher without losing your draft. MQDesk remembers your preferred height and collapsed state.
- Search subscriptions by topic or alias and switch between one-line and two-line rows. The connection header adapts to available space.
- Limit live message retention per topic, reduce contention between archive queries and writes, and export desktop history in batches to reduce memory use.
- Read formatted Markdown release notes in the update dialog.

### 中文

- 消息默认在右侧显示详情，双击消息可放大面板。支持搜索正文、折叠 JSON 节点，也可切回行内展开。
- 发送区可折叠或最大化，切换时保留草稿，并记住面板高度和折叠状态。
- 可按主题或别名搜索订阅，切换单行或双行显示。顶部连接信息会根据可用宽度自动换行。
- 限制单个主题的实时消息缓存，减少历史查询对写入的阻塞。桌面端分批导出历史记录，降低内存占用。
- 更新弹窗支持显示带格式的 Markdown 发布说明。

## v0.2.0

[v0.2.0 release notes · 发布说明](releases/v0.2.0.md) — Windows x64, macOS Apple Silicon & Intel x64, Linux x64

- Add global keyboard shortcuts, a quick command/connection palette, and a shortcut cheat sheet in Settings.
- Add a per-connection message statistics panel with 5-second rolling throughput and per-topic breakdowns.
- Add dynamic payload template variables with autocomplete suggestions and one-click enable prompts.
- Upgrade message inspection with millisecond timestamp ordering, resizable side detail pane, message snapshots, three density modes, keyword highlighting, abortable regex and body exclusion filters, saved per-connection filter presets, auto-pause on scroll up with new-message count, and history search improvements.
- Add unread message badges for background connections, sidebar connection search and pinning, full broker URL paste with undo, fill-to-publish from live/archived messages with undo, and guided connection failure troubleshooting with isolated rejected-subscription retries.
- Support detecting and using the system proxy when checking and downloading updates.
- Add macOS Intel x64 (`MQDesk-0.2.0-macOS-x64.dmg`) builds and releases.

### 中文

- 新增全局快捷键体系、快速查找弹窗以及设置页快捷键速查表。
- 新增连接消息统计面板，支持 5 秒滑动窗口速率与 Topic 明细统计。
- 新增动态 Payload 模板变量、输入候选框及一键开启提示。
- 全面升级消息查看体验：统一毫秒时间戳并修复收发顺序颠倒、支持可调宽度右侧详情和消息快照、三档显示密度并保持阅读位置、关键词高亮、可中止正则筛选与正文排除、按连接保存筛选方案、上滚自动暂停跟随并提示新增消息数，以及历史高级搜索和展开动画优化。
- 新增后台连接未读消息数提示（上限 999+）、侧栏连接搜索与本地置顶、粘贴完整连接地址并撤销、从实时/归档消息填入发布区并撤销、连接失败排查引导及被拒订阅单独重试。
- 支持检测并经由系统代理检查和下载应用更新。
- 新增 macOS Intel x64（`MQDesk-0.2.0-macOS-x64.dmg`）安装包构建与发布。

## v0.1.0

- Connect with MQTT 3.1.1 or 5.0 over TCP, TLS, WS or WSS. Manage multiple connections, subscriptions and persistent sessions.
- Publish text, JSON, HEX or Base64 payloads. Schedule messages and filter local history for CSV or JSON export.
- Switch between English and Simplified Chinese. Back up connection profiles with optional password protection.
- Distribute Windows installers and standalone ZIPs, macOS DMGs, and Linux DEB and tar.gz packages with a signed SHA256 checksum list.

### 中文

- 支持 MQTT 3.1.1 和 5.0，可通过 TCP、TLS、WS 或 WSS 连接，管理多个连接、订阅和持久会话。
- 支持文本、JSON、HEX 和 Base64 消息发布，可定时发送，筛选本地历史后导出 CSV 或 JSON。
- 支持中英文切换，连接配置可选择加密备份。
- 提供 Windows 安装版和免安装 ZIP、macOS DMG、Linux DEB 和 tar.gz 便携包，附带签名的 SHA256 校验清单。
