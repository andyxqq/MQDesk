import i18n from "i18next";
import { enMessages } from "./i18nMessages";

export function textKey(source: string) {
  return (
    "z_" +
    Array.from(source, (char) => char.codePointAt(0)!.toString(36)).join("_")
  );
}

export const languages = {
  "zh-CN": "简体中文",
  "en-US": "English",
} as const;

export type Language = keyof typeof languages;

export const resources = {
  "zh-CN": {
    translation: {
      settings: "设置",
      update: {
        auto: "启动时检查更新（每天一次）",
        check: "检查更新",
        checking: "正在检查…",
        current: "已是最新版本",
        failed: "检查失败，请稍后重试或前往 GitHub Releases。",
        available: "发现新版本",
        downloading: "正在下载更新",
        ready: "更新已就绪",
        scheduled: "将在退出时安装",
        background: "后台下载",
        backgroundHint: "下载期间可继续使用。验证完成后再选择安装时间。",
        retrying: "正在重试（{{count}}/3）",
        failedShort: "下载失败",
        discard: "取消更新",
        onExit: "退出时安装",
        install: "立即安装",
        warning: "安装会断开 MQTT 连接、备份数据并重启应用。最小化到托盘不会触发安装。",
        debHint: "安装时需系统授权。取消授权后可从 GitHub Releases 手动安装。Debian 软件包不支持自动回滚。",
        macHint: "请从可写的「应用程序」目录运行。若 macOS 拦截已验证的新版，请在「系统设置 → 隐私与安全性」中选择「仍要打开」。",
        manual: "此版本需手动更新。请前往 GitHub Releases 下载。",
        installFailed: "更新失败，未启动安装。请重试或手动下载。",
        cancelFailed: "取消失败，请重试。",
        openFailed: "无法打开浏览器。",
        cancel: "取消下载",
        skip: "跳过此版本",
        later: "稍后提醒",
        now: "下载更新",
        retry: "重试",
      },
      language: "语言",
      chinese: "简体中文",
      english: "English",
      preferences: "偏好设置",
      appearance: "外观主题",
      tolerantJson: "JSON 容错格式化",
      historyLimit: "发送历史上限",
      closeToTray: "关闭窗口时最小化到托盘",
      connections: "连接",
      newConnection: "新建连接",
      newGroup: "新建分组",
      connected: "已连接",
      connecting: "连接中",
      connectionFailed: "连接失败",
      disconnected: "未连接",
      connect: "连接",
      connectionLog: "连接日志",
      retryRestore: "重试恢复消息",
      archiveDisabledHint: "关闭归档后，新消息一旦从实时列表淘汰，将无法恢复。",
      welcome: "欢迎使用 MQDesk",
      welcomeHint: "新建 MQTT 连接，或从备份导入已有连接。",
      receiveEncoding: "接收消息默认编码",
      ui: { subscriptions: "订阅", variables: "变量", messageHistory: "消息记录", publishMessage: "发布消息", history: "历史消息", clearRecords: "清空记录", time: "时间", direction: "方向", size: "大小", save: "保存", create: "创建", send: "发送", received: "接收" },
            backup: { title: "连接备份", encryptedHint: "检测到加密备份。输入导出时设置的密码，解密后将新增连接。", plainHint: "使用 MQTTX JSON 格式导入或导出分组、连接和订阅。导入时新增连接。", password: "备份密码", decryptImport: "解密并导入", importing: "导入中…", import: "导入连接", export: "导出连接", exportTitle: "导出连接", plain: "明文导出（不含密码）", encrypted: "加密导出（包含连接密码）", passwordPlaceholder: "设置备份密码（至少 8 个字符）", extras: "附加内容", all: "全部", favorites: "收藏", scheduledTasks: "定时任务", preferences: "偏好设置", quickCommands: "快捷指令", encryptedNotice: "整个文件将加密，仅供 MQDesk 导入。请妥善保存备份密码，遗忘后无法恢复。", plainNotice: "导出为未加密的 JSON，不含登录密码。连接和分组始终全部导出。", cancel: "取消", exporting: "导出中…", version: "版本" },
      log: {
        all: "全部",
        info: "信息",
        warning: "警告",
        error: "错误",
        copyAll: "复制全部日志",
        copyFiltered: "复制筛选结果",
        back: "返回消息记录",
        level: "日志级别",
        search: "搜索日志",
        clear: "清空连接日志",
        noMatch: "没有匹配的日志",
        empty: "暂无连接日志",
        copyOne: "复制单条日志",
        window: {
          operationFailed: "窗口操作失败",
          controls: "窗口控制",
          close: "关闭窗口",
          minimize: "最小化",
          fullscreen: "切换全屏",
          restore: "还原",
          maximize: "最大化",
        },
        editor: { messageContent: "消息内容" },
      },
    },
  },
  "en-US": {
    translation: {
      ...enMessages,
      settings: "Settings",
      update: {
        auto: "Check at startup (once a day)",
        check: "Check for updates",
        checking: "Checking…",
        current: "You’re up to date",
        failed: "Check failed. Retry later or visit GitHub Releases.",
        available: "Update available",
        downloading: "Downloading update",
        ready: "Update ready",
        scheduled: "Installing on exit",
        background: "Download in background",
        backgroundHint: "Keep working during download. Choose when to install after verification.",
        retrying: "Retrying ({{count}}/3)",
        failedShort: "Download failed",
        discard: "Cancel update",
        onExit: "Install on exit",
        install: "Install now",
        warning: "Installation disconnects MQTT, backs up data and restarts MQDesk. Minimizing to the tray won’t start installation.",
        debHint: "Installation requires administrator approval. If cancelled, install manually from GitHub Releases. Debian packages do not roll back automatically.",
        macHint: "Run from a writable Applications folder. If macOS blocks the verified update, choose Open Anyway in System Settings → Privacy & Security.",
        manual: "Manual update required. Download from GitHub Releases.",
        installFailed: "Update failed before installation. Retry or download manually.",
        cancelFailed: "Could not cancel. Try again.",
        openFailed: "Could not open browser.",
        cancel: "Cancel download",
        skip: "Skip this version",
        later: "Later",
        now: "Download update",
        retry: "Retry",
      },
      language: "Language",
      chinese: "Simplified Chinese",
      english: "English",
      preferences: "Preferences",
      appearance: "Appearance",
      tolerantJson: "Tolerant JSON formatting",
      historyLimit: "Send history limit",
      closeToTray: "Minimize to tray when closing",
      connections: "Connections",
      newConnection: "New connection",
      newGroup: "New group",
      connected: "Connected",
      connecting: "Connecting",
      connectionFailed: "Connection failed",
      disconnected: "Disconnected",
      connect: "Connect",
      connectionLog: "Connection log",
      retryRestore: "Retry message restore",
      archiveDisabledHint: "With archiving off, new messages cannot be recovered once evicted from the live list.",
      welcome: "Welcome to MQDesk",
      welcomeHint: "Create an MQTT connection or import connections from a backup.",
      receiveEncoding: "Default receive encoding",
      ui: { subscriptions: "Subscriptions", variables: "Variables", messageHistory: "Messages", publishMessage: "Publish message", history: "Message history", clearRecords: "Clear records", time: "Time", direction: "Direction", size: "Size", save: "Save", create: "Create", send: "Send", received: "Received" },
      backup: { title: "Connection backup", encryptedHint: "Encrypted backup detected. Enter the export password to decrypt it and add the connections.", plainHint: "Import or export groups, connections, and subscriptions in MQTTX JSON format. Imported connections are added.", password: "Backup password", decryptImport: "Decrypt and import", importing: "Importing…", import: "Import connections", export: "Export connections", exportTitle: "Export connections", plain: "Plain export (without passwords)", encrypted: "Encrypted export (with connection passwords)", passwordPlaceholder: "Set backup password (at least 8 characters)", extras: "Additional content", all: "All", favorites: "Favorites", scheduledTasks: "Scheduled tasks", preferences: "Preferences", quickCommands: "Quick commands", encryptedNotice: "The entire file will be encrypted for import by MQDesk only. Keep the backup password safe because it cannot be recovered.", plainNotice: "The file will be exported as unencrypted JSON without login passwords. Connections and groups are always exported.", cancel: "Cancel", exporting: "Exporting…", version: "Version" },
      log: {
        all: "All",
        info: "Info",
        warning: "Warning",
        error: "Error",
        copyAll: "Copy all logs",
        copyFiltered: "Copy filtered results",
        back: "Back to messages",
        level: "Log level",
        search: "Search logs",
        clear: "Clear connection log",
        noMatch: "No matching logs",
        empty: "No connection logs",
        copyOne: "Copy log entry",
        window: {
          operationFailed: "Window operation failed",
          controls: "Window controls",
          close: "Close window",
          minimize: "Minimize",
          fullscreen: "Toggle fullscreen",
          restore: "Restore",
          maximize: "Maximize",
        },
        editor: { messageContent: "Message content" },
      },
    },
  },
};

const stored =
  typeof localStorage === "undefined"
    ? null
    : localStorage.getItem("mqdesk.language");
const language: Language = stored === "en-US" ? "en-US" : "zh-CN";

void i18n.init({
  resources,
  lng: language,
  fallbackLng: "zh-CN",
  initAsync: false,
  interpolation: { escapeValue: false },
});

export function tr(source: string, options: Record<string, unknown> = {}) {
  return i18n.t(textKey(source), {
    defaultValue: source,
    ...options,
  }) as string;
}

export default i18n;
