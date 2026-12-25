# Changelog · 更新日志

## Unreleased · 未发布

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
