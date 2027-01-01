import { useEffect, type RefObject, useState, type ChangeEvent } from "react";
import { Download, ExternalLink, Upload } from "lucide-react";
import i18n, { languages, tr } from "./i18n";
import { useTranslation } from "react-i18next";
import { Modal, dismissModal } from "./Modal";
import {
  encryptedBackup,
  encryptProfiles,
  parseProfileBackup,
  serializeProfiles,
  type BackupExtras,
  type ParsedBackup,
  type SavedProfile,
} from "./profileTransfer";
import {
  MAX_HISTORY_LIMIT,
  MIN_HISTORY_LIMIT,
  desktopCall,
  isDesktop,
  saveFile,
  type Favorite,
  type Preferences,
  type ScheduledPublish,
} from "./desktop";
import {
  loadMessagePolicy,
  saveMessagePolicy,
  type MessagePolicy,
} from "./archive";
import { detectMacPlatform, shortcutCheatSheet } from "./shortcuts";
import "./settings.css";

export type { SavedProfile } from "./profileTransfer";
export type { Preferences } from "./desktop";

export type SettingsProps = {
  picker: RefObject<HTMLInputElement | null>;
  statusBar: boolean;
  onStatusBarChange: (visible: boolean) => void;
  density: string;
  onDensityChange: (value: string) => void;
  tolerant: boolean;
  onToleranceChange: (enabled: boolean) => void;
  preferences: Preferences;
  onPreferencesChange: (preferences: Preferences) => Promise<void>;
  profiles: readonly SavedProfile[];
  groups: string[];
  favorites: readonly Favorite[];
  scheduledTasks: readonly ScheduledPublish[];
  onImport: (backup: ParsedBackup) => Promise<void>;
  tell: (message: string) => void;
  version: string;
  updates: React.ReactNode;
};

const defaultExportOptions = {
  favorites: true,
  scheduledTasks: true,
  preferences: true,
  quickCommands: true,
};
type ExportOptionKey = keyof typeof defaultExportOptions;
const exportOptionKeys = Object.keys(defaultExportOptions) as ExportOptionKey[];

const themes = {
  system: "跟随系统",
  light: "浅色",
  dark: "深色",
} satisfies Record<Preferences["theme"], string>;

export function Settings({
  density,
  statusBar,
  onStatusBarChange,
  onDensityChange,
  tolerant,
  onToleranceChange,
  preferences,
  onPreferencesChange,
  profiles,
  groups,
  favorites,
  scheduledTasks,
  onImport,
  tell,
  picker,
  version,
  updates,
}: SettingsProps) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<
    "preferences" | "import" | "export" | null
  >(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [encrypted, setEncrypted] = useState(false);
  const [exportOptions, setExportOptions] = useState({
    ...defaultExportOptions,
  });
  const [unlock, setUnlock] =
    useState<ReturnType<typeof encryptedBackup>>(null);
  const [password, setPassword] = useState("");
  function resetBackup() {
    setUnlock(null);
    setPassword("");
    setFeedback("");
  }
  function closeExport() {
    if (pending) return;
    setExportOpen(false);
    setEncrypted(false);
    setPassword("");
    setExportOptions({ ...defaultExportOptions });
  }
  const [feedback, setFeedback] = useState("");
  const [historyLimit, setHistoryLimit] = useState(
    String(preferences.historyLimit),
  );
  const [policy, setPolicy] = useState<MessagePolicy | null>();
  const [policyBusy, setPolicyBusy] = useState(false);

  useEffect(() => {
    setHistoryLimit(String(preferences.historyLimit));
  }, [preferences.historyLimit]);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    loadMessagePolicy().then(
      (value) => {
        if (active) setPolicy(value);
      },
      (reason) => {
        if (active) {
          setPolicy(null);
          tell(tr("读取归档设置失败：{{error}}", { error: String(reason) }));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [tell]);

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
        error instanceof Error
          ? tr("无法保存设置：{{message}}", { message: error.message })
          : tr("无法保存设置"),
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
      await onImport(backup);
      resetBackup();
      const unsupported = imported.filter(
        ({ version }) => version !== "3.1.1" && version !== "5.0",
      ).length;
      const extras: string[] = [];
      if (backup.favorites?.length)
        extras.push(
          tr("{{count}} 个收藏", { count: backup.favorites.length }),
        );
      if (backup.scheduledTasks?.length)
        extras.push(
          tr("{{count}} 个定时任务", {
            count: backup.scheduledTasks.length,
          }),
        );
      if (backup.preferences) extras.push(tr("偏好设置"));
      const quickCount = imported.reduce(
        (count, profile) => count + profile.quickCommands.length,
        0,
      );
      if (quickCount)
        extras.push(tr("{{count}} 个快捷指令", { count: quickCount }));
      let summary = tr("已导入 {{profiles}} 个连接、{{groups}} 个分组", {
        profiles: imported.length,
        groups: importedGroups.length,
      });
      if (extras.length)
        summary += tr("，并恢复{{items}}", {
          items: extras.join(tr("、")),
        });
      if (unsupported)
        summary += tr(
          "，其中 {{count}} 个使用当前桌面端不支持的协议或 MQTT 版本",
          { count: unsupported },
        );
      report(summary + tr("。"));
    } catch (error) {
      report(
        error instanceof Error
          ? tr("无法导入：{{message}}", { message: error.message })
          : tr("无法导入"),
      );
    } finally {
      setPending(null);
    }
  }

  async function exportFile() {
    setPending("export");
    try {
      const extras: BackupExtras = {
        quickCommands: exportOptions.quickCommands,
      };
      if (exportOptions.favorites) extras.favorites = favorites;
      if (exportOptions.scheduledTasks) extras.scheduledTasks = scheduledTasks;
      if (exportOptions.preferences) extras.preferences = preferences;
      const text = encrypted
        ? await encryptProfiles(profiles, groups, password, extras)
        : serializeProfiles(profiles, groups, extras);
      const filename = encrypted
        ? "mqdesk-encrypted.json"
        : "mqdesk-connections.json";
      const saved = await saveFile(filename, text, "application/json");
      if (saved.canceled)
        return report(tr("已取消导出"));
      setExportOpen(false);
      setEncrypted(false);
      setPassword("");
      setExportOptions({ ...defaultExportOptions });
      report(
        isDesktop
          ? tr("已保存到 {{path}}", { path: saved.path })
          : tr("已请求下载连接备份。"),
      );
    } catch (error) {
      report(
        error instanceof Error
          ? tr("无法导出：{{message}}", { message: error.message })
          : tr("无法导出"),
      );
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="settings-panel">
      <section className="settings-section">
        <h3>{t("preferences")}</h3>
        <label className="settings-row">
          <span>{t("appearance")}</span>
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
                {tr(label)}
              </option>
            ))}
          </select>
        </label>
        <label className="settings-row">
          <span>{t("statusBar")}</span>
          <input type="checkbox" checked={statusBar} onChange={event => onStatusBarChange(event.currentTarget.checked)} />
        </label>
        <label className="settings-row">
          <span>{tr("消息显示密度")}</span>
          <select value={density} onChange={event => onDensityChange(event.currentTarget.value)}>
            <option value="compact">{tr("紧凑")}</option>
            <option value="standard">{tr("标准")}</option>
            <option value="relaxed">{tr("宽松")}</option>
          </select>
        </label>
        <label className="settings-row">
          <span>{t("language")}</span>
          <select
            value={preferences.language}
            aria-label={tr("语言")}
            onChange={(event) => {
              const language = event.currentTarget
                .value as Preferences["language"];
              void i18n.changeLanguage(language);
              void update({ ...preferences, language });
            }}
          >
            {Object.entries(languages).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label
          className="settings-row"
          title={tr(
            "在编辑器和展开的消息中格式化完整的 JSON 片段，保留其余文本。发送仍严格校验。",
          )}
        >
          <span>{t("tolerantJson")}</span>
          <input
            type="checkbox"
            role="switch"
            checked={tolerant}
            onChange={(event) => onToleranceChange(event.currentTarget.checked)}
          />
        </label>
        <label
          className="settings-row"
          title={tr("保存最近 {{min}}–{{max}} 条发送记录", {
            min: MIN_HISTORY_LIMIT,
            max: MAX_HISTORY_LIMIT,
          })}
        >
          <span>{t("historyLimit")}</span>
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
          <span>{t("closeToTray")}</span>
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
      {isDesktop && (
        <section className="settings-section">
          <h3 id="archive-policy" tabIndex={-1}>{tr("全局归档设置")}</h3>
          <p>
            {tr("条数按连接计算。缩短保留期限或减少条数会删除超出限制的历史消息。")}{" "}
            {t("archiveDisabledHint")}
          </p>
          {policy ? (
            <form
              className="settings-archive-form"
              onSubmit={async (event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                const next: MessagePolicy = {
                  enabled: fields.has("enabled"),
                  limit: Number(fields.get("limit")),
                  days: Number(fields.get("days")),
                };
                setPolicyBusy(true);
                try {
                  await saveMessagePolicy(next);
                  setPolicy(next);
                  tell(tr("归档设置已保存"));
                } catch (reason) {
                  tell(tr("操作失败：{{error}}", { error: String(reason) }));
                } finally {
                  setPolicyBusy(false);
                }
              }}
            >
              <label className="settings-row">
                <span>{tr("启用消息归档")}</span>
                <input
                  type="checkbox"
                  role="switch"
                  name="enabled"
                  defaultChecked={policy.enabled}
                />
              </label>
              <label className="settings-row">
                <span>{tr("保留条数")}</span>
                <input
                  type="number"
                  name="limit"
                  required
                  min={1}
                  max={100000}
                  defaultValue={policy.limit}
                />
              </label>
              <label className="settings-row">
                <span>{tr("保留天数（0 为不限）")}</span>
                <input
                  type="number"
                  name="days"
                  required
                  min={0}
                  max={3650}
                  defaultValue={policy.days}
                />
              </label>
              <div className="settings-actions">
                <button className="btn primary" disabled={policyBusy}>
                  {tr("保存设置")}
                </button>
              </div>
            </form>
          ) : (
            <p>
              {policy === null
                ? tr("读取设置失败，请重新打开消息历史")
                : tr("正在读取设置…")}
            </p>
          )}
        </section>
      )}
      <section className="settings-section">
        <h3>{t("backup.title")}</h3>
        <p>
          {unlock ? t("backup.encryptedHint") : t("backup.plainHint")}
        </p>
        {unlock && (
          <input
            type="password"
            aria-label={t("backup.password")}
            placeholder={t("backup.password")}
            autoComplete="off"
            disabled={!!pending}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
        {unlock ? (
          <div className="settings-actions">
            <button className="btn" disabled={!!pending} onClick={resetBackup}>
              {tr("取消")}
            </button>
            <button
              className="btn primary"
              disabled={!!pending || !password}
              onClick={() => importBackup(() => unlock(password))}
            >
              {pending === "import" ? t("backup.importing") : t("backup.decryptImport")}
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
              <Download aria-hidden="true" />
              {pending === "import" ? t("backup.importing") : t("backup.import")}
            </button>
            <button
              type="button"
              className="btn"
              disabled={
                pending !== null || (!profiles.length && !groups.length)
              }
              onClick={() => {
                resetBackup();
                setEncrypted(false);
                setExportOptions({ ...defaultExportOptions });
                setExportOpen(true);
              }}
            >
              <Upload aria-hidden="true" />
              {t("backup.export")}
            </button>
          </div>
        )}
        <p className="settings-feedback" role="status">
          {feedback}
        </p>
      </section>
      {exportOpen && (
        <Modal title={t("backup.exportTitle")} className="backup-dialog" close={closeExport}>
          <form
            aria-label={t("backup.exportTitle")}
            onSubmit={(event) => {
              event.preventDefault();
              void exportFile();
            }}
          >
            <fieldset disabled={pending !== null}>
              <label>
                {t("backup.plain")}
                <input
                  type="radio"
                  name="backup-export-mode"
                  checked={!encrypted}
                  onChange={() => {
                    setEncrypted(false);
                    setPassword("");
                  }}
                />
              </label>
              <label>
                {t("backup.encrypted")}
                <input
                  type="radio"
                  name="backup-export-mode"
                  checked={encrypted}
                  onChange={() => setEncrypted(true)}
                />
              </label>
              {encrypted && (
                <input
                  type="password"
                  aria-label={tr("备份密码")}
                  placeholder={tr("设置备份密码（至少 8 个字符）")}
                  autoComplete="new-password"
                  autoFocus
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              )}
              <fieldset className="backup-extras">
                <legend>
                  {tr("附加内容")}
                </legend>
                <label>
                  {tr("全部")}
                  <input
                    type="checkbox"
                    checked={exportOptionKeys.every(
                      (key) => exportOptions[key],
                    )}
                    ref={(element) => {
                      if (element)
                        element.indeterminate =
                          exportOptionKeys.some((key) => exportOptions[key]) &&
                          !exportOptionKeys.every((key) => exportOptions[key]);
                    }}
                    onChange={(event) =>
                      setExportOptions({
                        favorites: event.target.checked,
                        scheduledTasks: event.target.checked,
                        preferences: event.target.checked,
                        quickCommands: event.target.checked,
                      })
                    }
                  />
                </label>
                {(
                  [
                    ["favorites", "收藏"],
                    ["scheduledTasks", "定时任务"],
                    ["preferences", "偏好设置"],
                    ["quickCommands", "快捷指令"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key}>
                    {tr(label)}
                    <input
                      type="checkbox"
                      checked={exportOptions[key]}
                      onChange={(event) =>
                        setExportOptions((current) => ({
                          ...current,
                          [key]: event.target.checked,
                        }))
                      }
                    />
                  </label>
                ))}
              </fieldset>
              <p>
                {encrypted
                  ? tr(
                      "整个文件将加密，仅供 MQDesk 导入。请妥善保存备份密码，遗忘后无法恢复。",
                    )
                  : tr(
                      "导出为未加密的 JSON，不含登录密码。连接和分组始终全部导出；未勾选收藏、定时任务或偏好设置时保持 MQTTX JSON 格式，否则使用 MQDesk 扩展备份格式。",
                    )}
              </p>
              <footer>
                <button type="button" className="btn" onClick={dismissModal}>
                  {tr("取消")}
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={encrypted && password.trim().length < 8}
                >
                  {pending === "export" ? tr("导出中…") : tr("导出")}
                </button>
              </footer>
            </fieldset>
          </form>
        </Modal>
      )}
      <section className="settings-section" aria-labelledby="shortcuts-heading">
        <h3 id="shortcuts-heading">{tr("快捷键")}</h3>
        <div className="shortcut-table" role="list">
          {shortcutCheatSheet.map((item) => {
            const mac = detectMacPlatform();
            return (
              <div key={item.id} className="shortcut-row" role="listitem">
                <kbd>{item.keys(mac)}</kbd>
                <span>{item.label()}</span>
                <small>{item.scope()}</small>
              </div>
            );
          })}
        </div>
      </section>
      <div className="settings-row">
        <span>GitHub</span>
        <a
          className="settings-repository"
          href="https://github.com/andyxqq/MQDesk"
          target="_blank"
          rel="noopener noreferrer"
          onClick={(event) => {
            if (!isDesktop) return;
            event.preventDefault();
            void desktopCall<void>("OpenRepository").catch((error) => tell(String(error)));
          }}
        >
          andyxqq/MQDesk <ExternalLink size={14} aria-hidden="true" />
        </a>
      </div>
      {updates}
      <div className="settings-row settings-version">
        <span>{tr("版本")}</span>
        <span>{version}</span>
      </div>
    </div>
  );
}
