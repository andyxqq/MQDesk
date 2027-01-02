import { useState } from "react";
import { X } from "lucide-react";
import { Modal } from "./Modal";
import { tr } from "./i18n";
import { parseJsonPath } from "./jsonPath";
import type { MessageFilters, FieldFilter } from "./messageFilter";

export function MessageFilterChips({
  filters,
  update,
}: {
  filters: MessageFilters;
  update: (filters: MessageFilters) => void;
}) {
  const { only, hidden, fieldFilter } = filters;
  const [draft, edit] = useState<FieldFilter>();
  function remove(label: string, next: MessageFilters) {
    return (
      <button
        key={label}
        className="chip"
        title={label}
        aria-label={`${tr("移除筛选")} ${label}`}
        onClick={() => update(next)}
      >
        <span>{label}</span>
        <X />
      </button>
    );
  }
  const label =
    fieldFilter &&
    `#${fieldFilter.fragmentIndex + 1} ${fieldFilter.path} = ${fieldFilter.value}`;
  return (
    <>
      {only &&
        remove(`${tr("仅看")} · ${only}`, { ...filters, only: undefined })}
      {hidden?.map(
        (topic) =>
          topic !== only &&
          remove(`${tr("排除")} · ${topic}`, {
            ...filters,
            hidden: hidden.filter((item) => item !== topic),
          }),
      )}
      {fieldFilter && (
        <div className="field-condition">
          <button
            className="chip"
            title={label}
            onClick={() => edit(fieldFilter)}
          >
            <span>{label}</span>
          </button>
          <button
            className="icon"
            aria-label={tr("移除字段筛选")}
            onClick={() => update({ ...filters, fieldFilter: undefined })}
          >
            <X />
          </button>
        </div>
      )}
      {draft && (
        <FieldEditor
          initial={draft}
          close={() => edit(undefined)}
          save={(fieldFilter) => {
            update({ ...filters, fieldFilter });
            edit(undefined);
          }}
        />
      )}
    </>
  );
}

function FieldEditor({
  initial,
  close,
  save,
}: {
  initial: FieldFilter;
  close: () => void;
  save: (next: FieldFilter) => void;
}) {
  const [path, setPath] = useState(initial.path);
  const [value, setValue] = useState(initial.value);
  const [error, setError] = useState("");
  return (
    <Modal title={tr("编辑字段筛选")} close={close}>
      <form
        className="field-editor"
        onSubmit={(e) => {
          e.preventDefault();
          if (!parseJsonPath(path)) return setError(tr("JSON 路径无效"));
          try {
            JSON.parse(value);
          } catch {
            return setError(tr("请输入有效的 JSON 值，字符串需加双引号"));
          }
          save({ ...initial, path, value: value.trim() });
        }}
      >
        <label>
          {tr("JSON 路径")} · #{initial.fragmentIndex + 1}
          <input value={path} onChange={(e) => setPath(e.target.value)} />
        </label>
        <label>
          {tr("JSON 值")}
          <textarea
            autoFocus
            rows={4}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
        {error && <span role="alert">{error}</span>}
        <button className="btn primary">{tr("应用")}</button>
      </form>
    </Modal>
  );
}
