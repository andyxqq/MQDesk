import { useTranslation } from "react-i18next";
import { useState, type ReactNode } from "react";
import { Modal, dismissModal } from "./Modal";
import type { Favorite } from "./desktop";
import {
  quickColors,
  validateCommand,
  type QuickCommand,
} from "./quickCommands";
import { previewTopic, type Variables } from "./topicVariables";
import "./quickDialogs.css";

const colors = {
  default: ["默认", "transparent"],
  blue: ["蓝色", "#387deb"],
  green: ["绿色", "#16855c"],
  orange: ["橙色", "#e48122"],
  red: ["红色", "#d84144"],
  purple: ["紫色", "#8954cf"],
  gray: ["灰色", "#768292"],
};

function QuickForm({
  title,
  action,
  disabled,
  save,
  close,
  children,
}: {
  title: string;
  action: string;
  disabled?: boolean;
  save: () => Promise<void>;
  close: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    setError("");
    try {
      await save();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={title}
      className="quick-dialog"
      close={() => !busy && close()}
    >
      <form aria-label={title} onSubmit={submit} onChange={() => setError("")}>
        <fieldset disabled={busy}>
          {children}
          {error && (
            <p role="alert" className="variable-error">
              {error}
            </p>
          )}
          <footer>
            <button type="button" className="btn" onClick={dismissModal}>
              {t("auto.4d0b4688c7", { defaultValue: '取消' })}
            </button>
            <button type="submit" className="btn primary" disabled={disabled}>
              {busy ? "保存中…" : action}
            </button>
          </footer>
        </fieldset>
      </form>
    </Modal>
  );
}

export function QuickEditor({
  initial,
  variables,
  title,
  save,
  close,
}: {
  initial: QuickCommand;
  variables: Variables;
  title: string;
  save: (value: QuickCommand) => Promise<void>;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  const [formatError, setFormatError] = useState("");
  const preview = previewTopic(value.topic.trim(), variables);
  function update(change: Partial<QuickCommand>) {
    setValue({ ...value, ...change });
    setFormatError("");
  }
  function formatJson() {
    try {
      update({ payload: JSON.stringify(JSON.parse(value.payload), null, 2) });
    } catch {
      setFormatError("JSON 格式有误，请检查消息内容");
    }
  }
  function submit() {
    const command = {
      ...value,
      name: value.name.trim(),
      topic: value.topic.trim(),
    };
    validateCommand(command);
    return save(command);
  }
  return (
    <QuickForm title={title} action="保存" save={submit} close={close}>
      <label>
        {t("auto.1be7ae4fc2", { defaultValue: '名称' })}
        <input
          autoFocus
          value={value.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className="quick-swatches" role="radiogroup" aria-label={t("auto.8ef4886033", { defaultValue: '颜色' })}>
        {t("auto.8ef4886033", { defaultValue: '颜色' })}
        {quickColors.map((color) => (
          <input
            key={color}
            type="radio"
            name="color"
            aria-label={colors[color][0]}
            title={colors[color][0]}
            style={{ backgroundColor: colors[color][1] }}
            checked={value.color === color}
            onChange={() => update({ color })}
          />
        ))}
        {colors[value.color][0]}
      </div>
      <label>
        {t("auto.e848ddd482", { defaultValue: '主题' })}
        <input
          name="topic"
          value={value.topic}
          onChange={(e) => update({ topic: e.target.value })}
        />
      </label>
      <p
        aria-live="polite"
        className={preview.error && value.topic ? "variable-error" : ""}
      >
        实际主题：{value.topic ? preview.error || preview.topic : "—"}
      </p>
      <div className="quick-options">
        <label>
          QoS
          <select
            value={value.qos}
            onChange={(e) => update({ qos: Number(e.target.value) })}
          >
            {[0, 1, 2].map((qos) => (
              <option key={qos}>{qos}</option>
            ))}
          </select>
        </label>
        <label>
          {t("auto.9d2601c843", { defaultValue: '格式' })}
          <select
            value={value.format}
            onChange={(e) =>
              update({ format: e.target.value as QuickCommand["format"] })
            }
          >
            <option>JSON</option>
            <option value="Text">文本</option>
            <option value="Hex">HEX</option>
            <option>Base64</option>
          </select>
        </label>
        <label className="quick-check">
          <input
            type="checkbox"
            checked={value.retain}
            onChange={(e) => update({ retain: e.target.checked })}
          />
          {t("auto.440c3ba3b8", { defaultValue: '保留消息' })}
        </label>
      </div>
      <div className="quick-bar">
        <label htmlFor="quick-payload">Payload（可空）</label>
        <button
          type="button"
          disabled={value.format !== "JSON" || !value.payload}
          onClick={formatJson}
        >
          格式化 JSON
        </button>
      </div>
      <textarea
        id="quick-payload"
        spellCheck={false}
        value={value.payload}
        onChange={(e) => update({ payload: e.target.value })}
      />
      {formatError && (
        <p className="variable-error" role="alert">
          {formatError}
        </p>
      )}
    </QuickForm>
  );
}

export function QuickPicker({
  favorites,
  save,
  close,
}: {
  favorites: Favorite[];
  save: (items: Favorite[]) => Promise<void>;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(new Set<string>());
  const keyword = query.trim().toLowerCase();
  const shown = favorites.filter((item) =>
    [item.name, item.topic].some((text) =>
      text.toLowerCase().includes(keyword),
    ),
  );
  const items = favorites.filter((item) => selected.has(item.id));
  const all = shown.length > 0 && shown.every((item) => selected.has(item.id));
  function select(rows: Favorite[], checked: boolean) {
    const next = new Set(selected);
    for (const row of rows) {
      if (checked) next.add(row.id);
      else next.delete(row.id);
    }
    setSelected(next);
  }
  return (
    <QuickForm
      title={t("auto.61fb58b99b", { defaultValue: '从收藏添加快捷指令' })}
      action="添加"
      disabled={!items.length}
      save={() => save(items)}
      close={close}
    >
      <input
        autoFocus
        type="search"
        aria-label={t("auto.777aeb68d1", { defaultValue: '搜索名称或主题' })}
        placeholder={t("auto.777aeb68d1", { defaultValue: '搜索名称或主题' })}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="quick-bar">
        <label className="quick-check">
          <input
            type="checkbox"
            disabled={!shown.length}
            checked={all}
            onChange={(e) => select(shown, e.target.checked)}
          />
          {t("auto.f9320a2ffe", { defaultValue: '全选当前结果' })}
        </label>
        <span role="status">已选 {items.length} 项</span>
      </div>
      <div className="quick-results">
        {shown.map((item) => (
          <label className="quick-check" key={item.id}>
            <input
              type="checkbox"
              checked={selected.has(item.id)}
              onChange={(e) => select([item], e.target.checked)}
            />
            <span>
              {item.name}
              <code>{item.topic}</code>
            </span>
          </label>
        ))}
        {!shown.length && (
          <p>{favorites.length ? "没有匹配的收藏" : "暂无收藏"}</p>
        )}
      </div>
    </QuickForm>
  );
}
