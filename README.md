# MQDesk

MQDesk 是 Windows MQTT 调试工具，使用 MyGo WebView2、Go 和 React。桌面端支持通过 MQTT、MQTTS、WS 和 WSS 连接真实 MQTT 3.1.1 Broker。内置示例连接和浏览器原型使用模拟数据。

## 运行

双击 [MQDesk.exe](./build/MQDesk.exe)。前端已经嵌入 EXE，运行需要 Windows WebView2 Runtime。

源码构建需要 Go 1.27.3、Node.js 和 npm。在项目根目录执行 `powershell -NoProfile -File build.ps1`，产物位于 `build/MQDesk.exe`。

## 连接 Broker

在桌面端点击「新建连接」，填写 Broker 主机、端口和独立的 Client ID，再点击「连接」。连接支持用户名、密码、会话、Keep Alive、超时及自动重连配置。

真实连接和订阅保存在 `%LOCALAPPDATA%\MQDesk\mqdesk.sqlite3`。密码进入数据库前由 Windows DPAPI 加密。重启后加载保存的配置，连接保持离线，消息记录保留在当前进程内存中。

应用内容延伸到标题栏。macOS 保留左侧红黄绿按钮，Windows 使用右侧自绘窗口按钮。拖动标题栏空白处可移动窗口。

可用 EMQX 公共 Broker `broker.emqx.io:1883` 验证收发。为测试主题加上独有前缀，并使用合成消息。公共 Broker 的 TCP 连接不加密。

## 连接与遗嘱

选择 MQTT、MQTTS、WS、WSS 时，默认端口分别为 1883、8883、8083、8084。按 Broker 的监听配置修改端口。WS 和 WSS 的路径默认 `/mqtt`，支持查询参数。

MQTTS 和 WSS 要求 TLS 1.2 或更高版本，始终验证证书链和主机名。默认使用系统信任库。使用私有 CA 时，在连接设置中粘贴 PEM 证书，当前连接将只信任所填证书。请勿粘贴私钥。

开启遗嘱消息后，填写主题、内容、QoS 和 Retain。支持 Text、JSON、HEX 和 Base64，解码后最多 65535 字节。Broker 检测到异常断开后发布遗嘱，正常断开不会触发。可用另一客户端订阅遗嘱主题，再中断测试客户端网络验证。

MQDesk 备份在 `path`、`mqdeskCaPem`、`mqdeskWill` 中保留路径、CA 和遗嘱配置。分享前检查查询参数和遗嘱内容是否包含敏感信息。

## 二进制消息与统计

发布区可选 JSON、Text、HEX 或 Base64。HEX 支持连续输入或用空白分隔，Base64 使用标准字母表并按需补齐 `=`。例如 `00 FF 41` 和 `AP9B` 都会发送 3 个字节。草稿、发送历史、收藏、快捷指令和定时任务保留输入格式。

展开消息可切换 UTF-8、ASCII、HEX 和 Base64。ASCII 用 `.` 表示不可打印字节。复制内容使用当前显示格式，切换显示不改变原始数据。每个连接分别累计收发条数和 Payload 字节数，不含 MQTT 报文头。列表淘汰旧消息不影响统计，清空消息或重启应用会重置统计。

## 验证

在 `frontend` 目录运行以下命令。桌面测试使用已构建的 EXE。

```powershell
npm test
npm run test:desktop
npm run test:desktop -- --mqtt
npm run test:desktop -- --public
npm run test:desktop -- --measure
```

浏览器回归测试使用安装在本机的 Edge。桌面回归测试使用 WebView2，覆盖 Go 推送启停、中文文本提交和 10 万条模拟历史的虚拟渲染、展开、暂停与恢复跟随。性能测试另外采样进程树空闲内存，并按每秒 100 条及 1,000 条分别持续回放 60 秒。

`--mqtt` 使用本地回环 Broker 验证双客户端收发、强制断线后的订阅恢复与手动断开，并通过关闭后再次启动验证连接和订阅恢复。`--public` 使用 EMQX 公共 Broker 验证双客户端收发。

正常模式每个连接在内存中保留最近 500 条消息。性能测试通过 `MQDESK_BENCHMARK` 载入 10 万条合成历史，测试中的回放消息由 Go 生成。

## M0-2 性能记录

测试环境为 Windows 11、Core i5-8500、32 GB 内存。Windows x64 Release EXE 约 10.7 MiB。

| 指标 | 实测 |
| --- | --- |
| 新 WebView2 配置首次启动 | 0.84–0.95 秒，三组样本 |
| 同一配置后续启动 | 常规样本 0.69–1.23 秒。三组的第二次启动均出现 5.81–7.06 秒长尾 |
| 长尾阶段 | 分段采样时，原生窗口在 61 毫秒出现，前端渲染并完成 Go 就绪回报在 5.81 秒 |
| 空闲 30 秒进程树私有工作集 | 默认工作台 105.2 MiB，10 万条合成历史 128.7 MiB。两次 CPU 采样均为 0% |
| 持续回放 | 100 条/秒和 1,000 条/秒各跑 60 秒，消息序号分别前进 6,000 和 60,000，虚拟列表挂载行数低于 60 |

启动采样关闭了 WebView2 调试端口，并从临时工作目录启动 EXE。首次启动时间以新 WebView2 配置为条件，未进行系统重启后的冷启动采样。内存和回放数据由 WebView2 自动化测试采集。
