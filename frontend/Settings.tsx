import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Download, Upload } from "lucide-react";
import {
  parseProfileBackup,
  serializeProfiles,
  type SavedProfile,
} from "./profileTransfer";
import {
  MAX_HISTORY_LIMIT,
  MIN_HISTORY_LIMIT,
  type Preferences,
} from "./desktop";
import "./settings.css";

export type { SavedProfile } from "./profileTransfer";
export type { Preferences } from "./desktop";

export type SettingsProps = {
  tolerant: boolean;
  onToleranceChange: (enabled: boolean) => void;
  preferences: Preferences;
  onPreferencesChange: (preferences: Preferences) => Promise<void>;
  profiles: readonly Omit<SavedProfile, "password">[];
  groups: string[];
  onImport: (profiles: SavedProfile[], groups: string[]) => Promise<void>;
  tell: (message: string) => void;
  version: string;
};

const themes = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
} satisfies Record<Preferences["theme"], string>;

export function Settings({
  tolerant,
  onToleranceChange,
  preferences,
  onPreferencesChange,
  profiles,
  groups,
  onImport,
  tell,
  version,
}: SettingsProps) {
  const picker = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<"preferences" | "import" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [historyLimit, setHistoryLimit] = useState(
    String(preferences.historyLimit),
  );

  useEffect(() => {
    setHistoryLimit(String(preferences.historyLimit));
  }, [preferences.historyLimit]);

  async function commitHistoryLimit() {
    const parsed = Math.round(Number(historyLimit));
    const next = Number.isFinite(parsed)
      ? Math.min(MAX_HISTORY_LIMIT, Math.max(MIN_HISTORY_LIMIT, parsed))
      : preferences.historyLimit;
    setHistoryLimit(String(next));
    if (next !== preferences.historyLimit)
      await update({ ...preferences, historyLimit: next });
  }

  function report(message: string) {
    setFeedback(message);
    tell(message);
  }

  async function update(next: Preferences) {
    if (pending) return;
    setPending("preferences");
    setFeedback("");
    try {
      await onPreferencesChange(next);
    } catch (error) {
      report(
        `无法保存设置${error instanceof Error ? `：${error.message}` : ""}`,
      );
    } finally {
      setPending(null);
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setPending("import");
    setFeedback("");
    try {
      const { profiles: imported, groups: importedGroups } = parseProfileBackup(
        await file.text(),
      );
      await onImport(imported, importedGroups);
      const unsupported = imported.filter(
        ({ version }) => version !== "3.1.1" && version !== "5.0",
      ).length;
      report(
        `已导入 ${imported.length} 个连接、${importedGroups.length} 个分组${unsupported ? `，其中 ${unsupported} 个使用当前桌面端不支持的协议或 MQTT 版本` : ""}。`,
      );
    } catch (error) {
      report(`无法导入${error instanceof Error ? `：${error.message}` : ""}`);
    } finally {
      setPending(null);
    }
  }

  function exportFile() {
    try {
      const contents = new Blob([serializeProfiles(profiles, groups)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(contents);
      const link = document.createElement("a");
      link.href = url;
      link.download = "mqdesk-connections.json";
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      report("已请求下载连接备份。");
    } catch (error) {
      report(`无法导出${error instanceof Error ? `：${error.message}` : ""}`);
    }
  }

  return (
    <div className="settings-panel">
      <section className="settings-section">
        <h3>偏好设置</h3>
        <label className="settings-row">
          <span>外观主题</span>
          <select
            value={preferences.theme}
            aria-disabled={pending !== null}
            onChange={(event) =>
              void update({
                ...preferences,
                theme: event.currentTarget.value as Preferences["theme"],
              })
            }
          >
            {Object.entries(themes).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="settings-row" title="在编辑器和展开的消息中格式化完整的 JSON 片段，保留其余文本。发送仍严格校验。">
          <span>JSON 容错格式化</span>
          <input
            type="checkbox"
            role="switch"
            checked={tolerant}
            onChange={(event) => onToleranceChange(event.currentTarget.checked)}
          />
        </label>
        <label className="settings-row" title={`保存最近 ${MIN_HISTORY_LIMIT}–${MAX_HISTORY_LIMIT} 条发送记录`}>
          <span>发送历史上限</span>
          <input
            type="number"
            min={MIN_HISTORY_LIMIT}
            max={MAX_HISTORY_LIMIT}
            step={1}
            value={historyLimit}
            aria-disabled={pending !== null}
            onChange={(event) => setHistoryLimit(event.currentTarget.value)}
            onBlur={() => void commitHistoryLimit()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
        </label>
        <label className="settings-row">
          <span>关闭窗口时最小化到托盘</span>
          <input
            type="checkbox"
            role="switch"
            checked={preferences.closeToTray}
            aria-disabled={pending !== null}
            onChange={(event) =>
              void update({
                ...preferences,
                closeToTray: event.currentTarget.checked,
              })
            }
          />
        </label>
      </section>
      <section className="settings-section">
        <h3>连接备份</h3>
        <p>
          使用 MQTTX JSON
          格式导入或导出分组、连接和订阅。导入时新增连接。导出文件包含自定义
          CA 和遗嘱内容，不含登录密码。
        </p>
        <div className="settings-actions">
          <input
            ref={picker}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(event) => void importFile(event)}
          />
          <button
            type="button"
            className="btn"
            disabled={pending !== null}
            onClick={() => picker.current?.click()}
          >
            <Upload aria-hidden="true" />
            {pending === "import" ? "导入中…" : "导入连接"}
          </button>
          <button
            type="button"
            className="btn"
            disabled={pending !== null || (!profiles.length && !groups.length)}
            onClick={exportFile}
          >
            <Download aria-hidden="true" />
            导出连接
          </button>
        </div>
        <p className="settings-feedback" role="status">
          {feedback}
        </p>
      </section>
      <div className="settings-row settings-version">
        <span>版本</span>
        <span>{version}</span>
      </div>
    </div>
  );
}
