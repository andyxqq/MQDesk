# Contributing · 参与贡献

English and Simplified Chinese are welcome. Please follow the [code of conduct](CODE_OF_CONDUCT.md). Report vulnerabilities through [Security](SECURITY.md).

1. [Search existing issues](https://github.com/andyxqq/MQDesk/issues) first. For a large change, describe the MQTT workflow and expected behavior before coding.
2. Fork the repository, branch from `main` and keep each pull request focused. See [build requirements](README.md#build-from-source). Desktop startup lives in `main.go`, broker logic in `internal/mqtt/`, persistence in `internal/storage/` and UI code in `frontend/`.
3. Format changed Go files with `gofmt`. Update both UI languages for new labels, both READMEs for user-facing changes and [third-party notices](THIRD_PARTY_NOTICES.md) when dependencies change.
4. Run the checks below from the repository root. Build the frontend before Go tests because the desktop binary embeds it. On Windows, run `.\build.ps1 -Test` for a desktop build. See [desktop tests](README.md#testing) for local broker coverage.
5. Explain what changed, how to reproduce the original behavior and which checks you ran or skipped. Use synthetic topics and payloads. Remove secrets and private data from screenshots, logs and fixtures.

```powershell
corepack enable
cd frontend
pnpm install --frozen-lockfile
pnpm test
cd ..
go test ./...
go vet ./...
```

## 中文指南

欢迎使用中文或英文参与，请遵守[行为准则](CODE_OF_CONDUCT.md)。漏洞请按[安全指南](SECURITY.md)私下报告。

1. 先[搜索已有 Issue](https://github.com/andyxqq/MQDesk/issues)。较大改动请先说明 MQTT 使用场景和预期行为。
2. Fork 后从 `main` 创建分支，每个 PR 聚焦一个问题。参考[环境要求](README.zh-CN.md#从源码构建)。桌面入口在 `main.go`，MQTT、存储和界面代码分别在 `internal/mqtt/`、`internal/storage/` 和 `frontend/`。
3. 用 `gofmt` 格式化改动的 Go 文件。界面文案同步中英文，用户可见的变化同步两份 README，依赖变化时检查[第三方许可声明](THIRD_PARTY_NOTICES.md)。
4. 从仓库根目录执行上方命令。Go 会嵌入前端产物，因此需先运行前端测试和构建。Windows 下可用 `.\build.ps1 -Test` 构建桌面程序，另见[本地 Broker 测试](README.zh-CN.md#测试)。
5. PR 中说明改动、原问题复现步骤、已执行及跳过的检查。使用模拟主题与消息，清理截图、日志和测试数据中的敏感信息。
