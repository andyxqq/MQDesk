import { useTranslation } from "react-i18next";
import { useRef, useState, type ReactNode } from "react";
import { Modal, dismissModal } from "./Modal";
import type { Favorite } from "./desktop";
import {
  quickColors,
  validateCommand,
  type QuickCommand,
} from "./quickCommands";
import {
  formatJsonTemplate,
  supportsPayloadTemplate,
} from "./payloadTemplate";
import {
  TemplateInsertMenu,
  TemplatePreviewBox,
  TemplatePreviewButton,
  TemplateToggleLabel,
} from "./TemplateControls";
import { previewTopic, type Variables } from "./topicVariables";
import "./quickDialogs.css";
import { tr } from "./i18n";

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
              {tr("取消")}
            </button>
            <button type="submit" className="btn primary" disabled={disabled}>
              {busy ? tr("保存中…") : action}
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
  clientId,
  title,
  save,
  close,
}: {
  initial: QuickCommand;
  variables: Variables;
  clientId: string;
  title: string;
  save: (value: QuickCommand) => Promise<void>;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initial);
  const [formatError, setFormatError] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const topic = value.literalTopic ? value.topic : value.topic.trim();
  const preview = previewTopic(topic, variables, value.literalTopic);
  const templateActive =
    !!value.payloadTemplate && supportsPayloadTemplate(value.format);
  function update(change: Partial<QuickCommand>) {
    setValue({ ...value, ...change });
    setFormatError("");
  }
  function insertVariable(expr: string) {
    const el = textareaRef.current;
    if (!el) {
      update({ payload: value.payload + expr });
      return;
    }
    const start = el.selectionStart ?? value.payload.length;
    const end = el.selectionEnd ?? start;
    const next =
      value.payload.slice(0, start) + expr + value.payload.slice(end);
    update({ payload: next });
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + expr.length, start + expr.length);
    });
  }
  function formatJson() {
    if (templateActive) {
      const result = formatJsonTemplate(value.payload);
      if (result.warning) setFormatError(result.warning);
      else update({ payload: result.body });
      return;
    }
    try {
      update({ payload: JSON.stringify(JSON.parse(value.payload), null, 2) });
    } catch {
      setFormatError(tr("JSON 格式有误，请检查消息内容"));
    }
  }
  function submit() {
    const command = {
      ...value,
      name: value.name.trim(),
      topic,
    };
    validateCommand(command);
    return save(command);
  }
  return (
    <QuickForm title={title} action={tr("保存")} save={submit} close={close}>
      <label>
        {tr("名称")}
        <input
          autoFocus
          value={value.name}
          onChange={(e) => update({ name: e.target.value })}
        />
      </label>
      <div className="quick-swatches" role="radiogroup" aria-label={tr("颜色")}>
        {tr("颜色")}
        {quickColors.map((color) => (
          <input
            key={color}
            type="radio"
            name="color"
            aria-label={tr(colors[color][0])}
            title={tr(colors[color][0])}
            style={{ backgroundColor: colors[color][1] }}
            checked={value.color === color}
            onChange={() => update({ color })}
          />
        ))}
        {tr(colors[value.color][0])}
      </div>
      <label>
        {tr("主题")}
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
        {tr("实际主题：{{topic}}", {
          topic: value.topic ? preview.error || preview.topic : "—",
        })}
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
          {tr("格式")}
          <select
            value={value.format}
            onChange={(e) =>
              update({ format: e.target.value as QuickCommand["format"] })
            }
          >
            <option>JSON</option>
            <option value="Text">{tr("文本")}</option>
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
          {tr("保留消息")}
        </label>
      </div>
      <div className="quick-bar">
        <label htmlFor="quick-payload">{tr("Payload（可空）")}</label>
        <TemplateToggleLabel
          format={value.format}
          checked={!!value.payloadTemplate}
          onChange={(checked) => update({ payloadTemplate: checked })}
        />
        {templateActive && (
          <>
            <TemplateInsertMenu
              variables={variables}
              onInsert={insertVariable}
              direction="down"
            />
            <TemplatePreviewButton
              open={previewOpen}
              onClick={() => setPreviewOpen((v) => !v)}
            />
          </>
        )}
        <button
          type="button"
          disabled={value.format !== "JSON" || !value.payload}
          onClick={formatJson}
        >
          {tr("格式化 JSON")}
        </button>
      </div>
      <textarea
        ref={textareaRef}
        id="quick-payload"
        spellCheck={false}
        value={value.payload}
        onChange={(e) => update({ payload: e.target.value })}
      />
      {previewOpen && templateActive && (
        <TemplatePreviewBox
          compact
          template={value.payload}
          format={value.format}
          variables={variables}
          clientId={clientId}
          nextSeq={1}
          onClose={() => setPreviewOpen(false)}
        />
      )}
      {!supportsPayloadTemplate(value.format) && value.payloadTemplate && (
        <p className="template-preview-note">
          {tr("HEX/Base64 暂不支持动态变量，按原始字节处理；切回 Text/JSON 后恢复。")}
        </p>
      )}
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
      title={tr("从收藏添加快捷指令")}
      action={tr("添加")}
      disabled={!items.length}
      save={() => save(items)}
      close={close}
    >
      <input
        autoFocus
        type="search"
        aria-label={tr("搜索名称或主题")}
        placeholder={tr("搜索名称或主题")}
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
          {tr("全选当前结果")}
        </label>
        <span role="status">
          {tr("已选 {{count}} 项", { count: items.length })}
        </span>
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
          <p>
            {favorites.length ? tr("没有匹配的收藏") : tr("暂无收藏")}
          </p>
        )}
      </div>
    </QuickForm>
  );
}
