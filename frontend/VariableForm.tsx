import { useTranslation } from "react-i18next";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { dismissModal } from "./Modal";
import type { ProfileSubscription } from "./profileTransfer";
import {
  resolveSubscriptionsSafe,
  resolveTopic,
  validateVariables,
  type Variables,
} from "./topicVariables";
import { tr } from "./i18n";

function row(name = "", value = "") {
  return { id: crypto.randomUUID(), name, value };
}

export function VariableForm({
  variables,
  subscriptions,
  scheduled,
  save,
}: {
  variables: Variables;
  subscriptions: ProfileSubscription[];
  scheduled: { topic: string; name: string }[];
  save: (values: Variables) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [rows, setRows] = useState(() => {
    const initial = Object.entries(variables).map(([name, value]) =>
      row(name, value),
    );
    return initial.length ? initial : [row()];
  });
  const [busy, setBusy] = useState(false);
  let values: Variables | undefined;
  let error = "";
  let count = 0;
  let skippedCount = 0;
  try {
    const next = validateVariables(
      rows.map(({ name, value }) => [name.trim(), value]),
    );
    const { byTemplate, skipped } = resolveSubscriptionsSafe(subscriptions, next);
    skippedCount = skipped.filter((item) => item.subscription.enabled).length;
    for (const sub of subscriptions) {
      if (!sub.enabled) continue;
      let prevTopic: string | undefined;
      try {
        prevTopic = resolveTopic(sub.topic, variables, true);
      } catch {
        prevTopic = undefined;
      }
      const nextTopic = byTemplate.get(sub.topic);
      if (prevTopic !== nextTopic) count++;
    }
    for (const task of scheduled) {
      try {
        resolveTopic(task.topic, next);
      } catch (e) {
        throw new Error(
          tr("定时任务「{{name}}」：{{message}}", {
            name: task.name,
            message: (e as Error).message,
          }),
        );
      }
    }
    values = next;
  } catch (e) {
    if (rows.length !== 1 || rows[0].name || rows[0].value)
      error = (e as Error).message;
  }
  return (
    <form
      className="variable-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!values || busy) return;
        setBusy(true);
        try {
          await save(values);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>
        {tr("在发布和订阅主题中使用")} <code>{"device/${sn}/up"}</code>
        {tr("。变量仅对当前连接生效，随连接备份导出，请勿填写密码。")}
      </p>
      <fieldset disabled={busy}>
        {rows.length > 0 && (
          <div className="variable-head" aria-hidden="true">
            <span>{tr("变量名")}</span>
            <span>{tr("变量值")}</span>
          </div>
        )}
        {rows.map((item, i) => (
          <div className="variable-row" key={item.id}>
            <input
              aria-label={tr("变量名")}
              autoFocus={i === 0}
              placeholder="sn"
              spellCheck={false}
              value={item.name}
              onChange={(e) =>
                setRows(
                  rows.map((r) =>
                    r === item ? { ...r, name: e.target.value } : r,
                  ),
                )
              }
            />
            <input
              aria-label={tr("变量值")}
              placeholder="SN001"
              spellCheck={false}
              value={item.value}
              onChange={(e) =>
                setRows(
                  rows.map((r) =>
                    r === item ? { ...r, value: e.target.value } : r,
                  ),
                )
              }
            />
            <button
              type="button"
              className="icon"
              title={tr("删除变量 {{name}}", { name: item.name })}
              onClick={() => setRows(rows.filter((r) => r !== item))}
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="link"
          onClick={() => setRows([...rows, row()])}
        >
          <Plus />
          {tr("添加变量")}
        </button>
      </fieldset>
      <p aria-live="polite" className={error ? "variable-error" : ""}>
        {error ||
          (count
            ? skippedCount
              ? tr("将更新 {{count}} 个订阅（{{skipped}} 个因缺少变量暂不订阅）", {
                  count,
                  skipped: skippedCount,
                })
              : tr("将更新 {{count}} 个订阅", { count })
            : skippedCount
              ? tr("{{skipped}} 个订阅因缺少变量暂不订阅", {
                  skipped: skippedCount,
                })
              : tr("变量名以字母或下划线开头，可包含数字。"))}
      </p>
      <footer>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={dismissModal}
        >
          {tr("取消")}
        </button>
        <button className="btn primary" disabled={busy || !values}>
          {busy ? tr("应用中…") : tr("保存并应用")}
        </button>
      </footer>
    </form>
  );
}
