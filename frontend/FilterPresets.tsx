import { Bookmark } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "./Modal";
import { tr } from "./i18n";

import { parseJsonPath } from "./jsonPath";
import type { MessageFilters } from "./messageFilter";

type Filters = {
  conditions?: MessageFilters;
  filter: string;
  direction: string;
  query: string;
  exclude: string;
  matchCase: boolean;
  regex: boolean;
};
type Preset = Filters & { name: string };
export const presetKey = (id: string) => `mqdesk.messageFilters.${id}`;

function valid(item: Preset) {
  if (
    !item ||
    typeof item.name !== "string" ||
    !item.name.trim() ||
    !["全部", "接收", "发送"].includes(item.direction) ||
    typeof item.filter !== "string" ||
    typeof item.query !== "string" ||
    typeof item.exclude !== "string" ||
    typeof item.matchCase !== "boolean" ||
    typeof item.regex !== "boolean"
  )
    return false;
  const conditions = item.conditions;
  if (conditions !== undefined) {
    if (!conditions || typeof conditions !== "object" || Array.isArray(conditions)) return false;
    const { only, hidden, fieldFilter: field } = conditions;
    if (only !== undefined && typeof only !== "string") return false;
    if (hidden !== undefined && (!Array.isArray(hidden) || hidden.some(t => typeof t !== "string"))) return false;
    if (field !== undefined) {
      if (!field || typeof field.path !== "string" || !parseJsonPath(field.path) ||
          typeof field.value !== "string" || typeof field.tolerant !== "boolean" ||
          !Number.isSafeInteger(field.fragmentIndex) || field.fragmentIndex < 0 ||
          field.fragmentIndex >= (field.tolerant ? 1024 : 1)) return false;
      try {
        JSON.parse(field.value);
      } catch {
        return false;
      }
    }
  }
  if (item.regex) {
    try {
      new RegExp(item.query);
      new RegExp(item.exclude);
    } catch {
      return false;
    }
  }
  return true;
}

export function FilterPresets({
  id,
  current,
  subscriptions,
  invalid,
  apply,
}: {
  id: string;
  current: Filters;
  subscriptions: Map<string, string>;
  invalid: boolean;
  apply: (filters: Filters) => void;
}) {
  const [items, setItems] = useState<Preset[] | null>(null);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const key = presetKey(id);
  function open() {
    setName("");
    setConfirm(false);
    setError("");
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (!Array.isArray(saved) || !saved.every(valid)) throw new Error();
      setItems(saved);
    } catch {
      setError(tr("无法读取筛选方案"));
    }
  }
  function save(next: Preset[]) {
    try {
      if (next.length) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
      setItems(next);
      setName("");
      setConfirm(false);
      setError("");
    } catch {
      setError(tr("无法保存筛选方案"));
    }
  }
  const label = name.trim();
  return (
    <>
      <button className="icon preset-trigger" onClick={open} title={tr("筛选方案")} aria-label={tr("筛选方案")}>
        <Bookmark />
      </button>
      {!items && error && <span role="alert">{error}</span>}
      {items &&
        createPortal(
          <Modal title={tr("筛选方案")} close={() => setItems(null)}>
            <form
              className="preset-row"
              onSubmit={(event) => {
                event.preventDefault();
                if (invalid || !label) return;
                const exists = items.some((item) => item.name === label);
                if (exists && !confirm) return setConfirm(true);
                const preset = { ...current, name: label };
                save(
                  exists
                    ? items.map((item) => (item.name === label ? preset : item))
                    : [...items, preset],
                );
              }}
            >
              <input
                autoFocus
                aria-label={tr("方案名称")}
                placeholder={tr("方案名称")}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setConfirm(false);
                }}
              />
              <button className="btn primary" disabled={invalid || !label}>
                {confirm ? tr("确认覆盖") : tr("保存当前筛选")}
              </button>
            </form>
            {confirm && <p role="alert">{tr("已存在同名方案，确认覆盖？")}</p>}
            {invalid && <p>{tr("请先修正当前筛选条件")}</p>}
            {error && <p role="alert">{error}</p>}
            {!items.length && <p>{tr("暂无筛选方案")}</p>}
            {items.map((item) => {
              const missing = !!item.filter && !subscriptions.has(item.filter);
              return (
                <div className="preset-row" key={item.name}>
                  <div>
                    <strong>{item.name}</strong>
                    <p>
                      {[
                        tr(item.direction),
                        item.conditions?.only ? tr("仅看") + " · " + item.conditions.only : item.filter,
                        item.conditions?.hidden?.map(t => tr("排除") + " · " + t).join(" · "),
                        item.conditions?.fieldFilter?.path,
                        item.query,
                        item.exclude && `${tr("内容排除")} · ${item.exclude}`,
                        item.matchCase && "Aa",
                        item.regex && ".*",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {missing && (
                      <p role="alert">
                        {tr("订阅已失效，请重新选择订阅后同名保存")}
                      </p>
                    )}
                  </div>
                  <button
                    className="btn"
                    disabled={missing}
                    onClick={() => {
                      apply(item);
                      setItems(null);
                    }}
                  >
                    {tr("应用方案")}
                  </button>
                  <button
                    className="btn"
                    onClick={() =>
                      save(items.filter((other) => other !== item))
                    }
                  >
                    {tr("删除")}
                  </button>
                </div>
              );
            })}
          </Modal>,
          document.body,
        )}
    </>
  );
}
