import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Download, Upload } from "lucide-react";
import {
  encryptedBackup,
  encryptProfiles,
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
  profiles: readonly SavedProfile[];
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
  const [pending, setPending] = useState<
    "preferences" | "import" | "export" | null
  >(null);
  const [encrypted, setEncrypted] = useState(false);
  const [unlock, setUnlock] =
    useState<ReturnType<typeof encryptedBackup>>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  function resetBackup() {
    setUnlock(null);
    setPassword("");
    setConfirm("");
    setFeedback("");
  }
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
    await importBackup(async () => {
      const text = await file.text();
      const decrypt = encryptedBackup(text);
      if (!decrypt) return parseProfileBackup(text);
      resetBackup();
      setUnlock(() => decrypt);
      return null;
    });
  }

  async function importBackup(
    read: () => Promise<ReturnType<typeof parseProfileBackup> | null>,
  ) {
    setPending("import");
    setFeedback("");
    try {
      const backup = await read();
      if (!backup) return;
      const { profiles: imported, groups: importedGroups } = backup;
      await onImport(imported, importedGroups);
      resetBackup();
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

  async function exportFile() {
    if (encrypted && password !== confirm)
      return report("两次输入的备份密码不一致");
    setPending("export");
    try {
      const text = encrypted
        ? await encryptProfiles(profiles, groups, password)
        : serializeProfiles(profiles, groups);
      const contents = new Blob([text], {
        type: "application/json",
      });
      const url = URL.createObjectURL(contents);
      const link = document.createElement("a");
      link.href = url;
      link.download = encrypted
        ? "mqdesk-encrypted.json"
        : "mqdesk-connections.json";
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      resetBackup();
      report("已请求下载连接备份。");
    } catch (error) {
      report(`无法导出${error instanceof Error ? `：${error.message}` : ""}`);
    } finally {
      setPending(null);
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
        <label
          className="settings-row"
          title="在编辑器和展开的消息中格式化完整的 JSON 片段，保留其余文本。发送仍严格校验。"
        >
          <span>JSON 容错格式化</span>
          <input
            type="checkbox"
            role="switch"
            checked={tolerant}
            onChange={(event) => onToleranceChange(event.currentTarget.checked)}
          />
        </label>
        <label
          className="settings-row"
          title={`保存最近 ${MIN_HISTORY_LIMIT}–${MAX_HISTORY_LIMIT} 条发送记录`}
        >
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
        {!unlock && (
          <label className="settings-row">
            加密导出（包含连接密码）
            <input
              type="checkbox"
              role="switch"
              checked={encrypted}
              disabled={!!pending}
              onChange={(event) => {
                resetBackup();
                setEncrypted(event.target.checked);
              }}
            />
          </label>
        )}
        <p>
          {unlock
            ? "检测到加密备份。输入导出时设置的密码，解密后将新增连接。"
            : encrypted
              ? "整个文件将加密，仅供 MQDesk 导入。请妥善保存备份密码，遗忘后无法恢复。"
              : "导出为未加密的 MQTTX JSON，不含登录密码。分组、订阅、变量、自定义 CA 和遗嘱内容均可直接查看。"}
        </p>
        {(encrypted || unlock) && (
          <input
            type="password"
            aria-label="备份密码"
            placeholder={unlock ? "备份密码" : "设置备份密码（至少 8 个字符）"}
            autoComplete="off"
            disabled={!!pending}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
        {encrypted && !unlock && (
          <input
            type="password"
            aria-label="确认备份密码"
            placeholder="再次输入备份密码"
            autoComplete="new-password"
            disabled={!!pending}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        )}
        {unlock ? (
          <div className="settings-actions">
            <button className="btn" disabled={!!pending} onClick={resetBackup}>
              取消
            </button>
            <button
              className="btn primary"
              disabled={!!pending || !password}
              onClick={() => importBackup(() => unlock(password))}
            >
              {pending === "import" ? "导入中…" : "解密并导入"}
            </button>
          </div>
        ) : (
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
              disabled={
                pending !== null || (!profiles.length && !groups.length)
              }
              onClick={exportFile}
            >
              <Download aria-hidden="true" />
              {pending === "export" ? "导出中…" : "导出连接"}
            </button>
          </div>
        )}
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
