# MQDesk 第二阶段升级验证交接

下次会话先运行 `git status --short`。第一阶段提交为 `457684f`。第二阶段代码与本清单一同提交。运行 `git log -1 --diff-filter=A -- UPDATE-VERIFICATION.md` 可找到该提交。确认待测提交包含这些改动，避免误用旧版 CI 结果。

macOS 已通过 Go 47 项测试、`go vet ./...`、前端测试与构建、Windows x64 交叉编译。首次运行 `TestV5OperationTimeout` 失败，报 `expected timeout, got connection lost after request transmitted`，随后全量复跑通过。以下项目尚未在 Windows 验证。

## 1. 优先检查 Windows CI

- [ ] 在 GitHub Actions 找到包含第二阶段改动的 `Windows CI` 运行记录。核对提交 SHA。若尚无记录，待代码推送后运行 `.github/workflows/ci.yml`。使用 GitHub 托管的 `windows-2025`，不要在日常使用的电脑上运行安装卸载脚本。
- [ ] 检查 `Verify standalone package, upgrade and uninstall` 步骤。`packaging/windows/test-install.ps1` 应通过安装版静默升级、免安装版替换、异常 ZIP 拒绝、启动失败回滚、数据库占用保护及卸载保留数据测试。失败时保留首个错误和步骤日志。

## 2. 在隔离的 Windows x64 环境验证真实升级

使用一次性虚拟机、独立的 `MQDESK_DATA_DIR` 和测试连接。准备两个版本，旧版需包含第二阶段代码并嵌入能验证新版的公钥。CI 直接调用安装脚本，仍需验证从应用发起的完整流程。

- [ ] **发布签名**。按 `README.zh-CN.md` 核对 仓库公钥 `packaging/update-public-key.pem` 和 Secret `MQDESK_UPDATE_PRIVATE_KEY` 是否已配置且匹配。核对发布物包含 Setup、Standalone ZIP、`SHA256SUMS.txt` 和 `SHA256SUMS.txt.sig`。用测试包验证签名或哈希不匹配时安装被阻止。不要记录私钥。
- [ ] **后台下载与续传**。保持 MQTT 收发，关闭弹窗后检查标题栏进度和重新打开功能。制造临时断网，检查最多重试 3 次。中途退出并重启，再次下载同一版本。服务端支持 Range 时从断点继续，返回 200 时从头下载。验证取消后不会安装。
- [ ] **两种安装方式**。安装版和免安装版分别验证立即安装、退出时安装。最小化到托盘不能触发升级，真正退出后应备份数据库、安装并重启。核对版本号、启动路径、连接、草稿、消息和免安装目录中的无关文件。
- [ ] **启动失败与超时**。在测试构建中分别模拟新版启动即退出、持续 60 秒不写入 `MQDESK_READY_FILE`。检查旧程序恢复并只重启一次，数据库与 `mqdesk.sqlite3.pre-update` 内容一致，旧 WAL 未混入。安装版另查卸载项版本与实际程序是否一致。
- [ ] **文件锁与并发**。另开实例或占用数据库、程序文件，确认升级或恢复能安全停止，未覆盖正在使用的数据，必要备份可找回。检查错误提示和备份路径。

## 3. 回填结果

逐项勾选，记录测试日期、提交 SHA、CI 链接、Windows 版本、升级前后版本、失败日志及修复提交。未跑的项目保持未勾选。

排查入口见 `update.go`、`update_download.go`、`main.go`、`update_windows.go`、`packaging/windows/update.ps1`、`internal/storage/update.go` 和 `frontend/useUpdates.tsx`。
