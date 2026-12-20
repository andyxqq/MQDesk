import { useTranslation } from "react-i18next";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { dismissModal } from "./Modal";
import type { ProfileSubscription } from "./profileTransfer";
import {
  resolvedSubscriptions,
  resolveTopic,
  validateVariables,
  type Variables,
} from "./topicVariables";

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
  try {
    const next = validateVariables(
      rows.map(({ name, value }) => [name.trim(), value]),
    );
    const actual = resolvedSubscriptions(subscriptions, next);
    for (const [i, sub] of subscriptions.entries()) {
      if (!sub.enabled) continue;
      try {
        if (resolveTopic(sub.topic, variables, true) !== actual[i].topic)
          count++;
      } catch {
        count++;
      }
    }
    for (const task of scheduled) {
      try {
        resolveTopic(task.topic, next);
      } catch (e) {
        throw new Error(`定时任务「${task.name}」：${(e as Error).message}`);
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
        在发布和订阅主题中使用 <code>{"device/${sn}/up"}</code>
        {t("auto.4d52eb6aca", { defaultValue: '。变量仅对当前连接生效，随连接备份导出，请勿填写密码。' })}
      </p>
      <fieldset disabled={busy}>
        {rows.length > 0 && (
          <div className="variable-head" aria-hidden="true">
            <span>变量名</span>
            <span>变量值</span>
          </div>
        )}
        {rows.map((item, i) => (
          <div className="variable-row" key={item.id}>
            <input
              aria-label={t("auto.63d5977de6", { defaultValue: '变量名' })}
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
              aria-label={t("auto.8c8ca12d85", { defaultValue: '变量值' })}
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
              title={`删除变量 ${item.name}`}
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
          {t("auto.b7ef5a38bd", { defaultValue: '添加变量' })}
        </button>
      </fieldset>
      <p aria-live="polite" className={error ? "variable-error" : ""}>
        {error ||
          (count
            ? `将更新 ${count} 个订阅`
            : "变量名以字母或下划线开头，可包含数字。")}
      </p>
      <footer>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={dismissModal}
        >
          {t("auto.4d0b4688c7", { defaultValue: '取消' })}
        </button>
        <button className="btn primary" disabled={busy || !values}>
          {busy ? "应用中…" : "保存并应用"}
        </button>
      </footer>
    </form>
  );
}
