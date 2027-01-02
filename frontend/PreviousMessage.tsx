import { useEffect, useMemo, useState, type FormEvent } from "react";
import { readMessages, toArchiveDetail } from "./archive";
import type { Message } from "./desktop";
import { tr } from "./i18n";
import { compareTextLimit, diffJson } from "./jsonDiff";
import { parseJsonPath } from "./jsonPath";
import { cachedMessageId, type ComparisonSource } from "./messageComparison";
import { displayPayload } from "./payload";

export function PreviousMessage({
  current, manual, cached, profileId, real, archiveRevision, clearBaseline,
}: {
  current: ComparisonSource;
  manual?: ComparisonSource;
  cached?: Message;
  profileId: string;
  real: boolean;
  archiveRevision: number;
  clearBaseline: () => void;
}) {
  const source = manual ?? current;
  const archivedId = real && source.archive ? Number(cachedMessageId(source)) : 0;
  const sameMessage = manual?.message.id === current.message.id;
  const [changesOnly, setChangesOnly] = useState(true);
  const [ignored, setIgnored] = useState<string[]>([]);
  const [path, setPath] = useState("");
  const [pathError, setPathError] = useState(false);
  const manualMode = !!manual;

  const lookup = useMemo(() => ({ archivedId, archiveRevision, manualMode, profileId, sameMessage }),
    [archivedId, archiveRevision, manualMode, profileId, sameMessage]);
  const [result, setResult] = useState<{ lookup: typeof lookup; row?: Message; error?: string }>();
  const loaded = result?.lookup === lookup ? result : undefined;

  useEffect(() => {
    if (!lookup.archivedId || lookup.sameMessage) return;
    const controller = new AbortController();
    readMessages(lookup.profileId, {
      ...(lookup.manualMode ? { exactId: lookup.archivedId } : { previousTo: lookup.archivedId }),
      topic: "", direction: "all", from: 0, to: 0, before: 0, limit: 1,
    }, undefined, controller.signal).then(([row]) => {
      if (!controller.signal.aborted) setResult({ lookup, row: row && toArchiveDetail(row) });
    }, error => {
      if (!controller.signal.aborted) setResult({ lookup, error: String(error) });
    });
    return () => controller.abort();
  }, [lookup]);

  const before = sameMessage ? undefined : archivedId ? loaded?.row : cached;
  const after = current.message;
  const diff = useMemo(() => {
    if (!before) return;
    // Check binary display size before decoding or building the HEX string.
    const size = (m: Message) => m.binary ? Math.ceil(m.binary.length / 4) * 9 : m.text.length;
    if (size(before) + size(after) > compareTextLimit) return { mode: "limit" } as const;
    if (before.binary || after.binary) return { mode: "raw" } as const;
    return diffJson(before.text, after.text, ignored);
  }, [before, after, ignored]);
  const rows = diff?.mode === "json" ? diff.rows.filter(row => !changesOnly || row.kind !== "same") : [];
  const missing = sameMessage ? tr("请选择另一条消息与基准对比。")
    : loaded?.error ? tr("读取消息失败：{{error}}", { error: loaded.error })
    : archivedId && !loaded ? tr("加载中…")
    : manual ? tr("基准已从缓存或归档清理。请取消或重新设置基准。")
    : tr("未找到同一 Topic、同方向的上一条消息");
  const label = manual ? tr("手动基准") : tr("上一条消息");
  const kinds = { added: tr("新增"), removed: tr("删除"), changed: tr("修改"), same: tr("未变化") };

  function ignorePath(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = path.trim();
    if (!parseJsonPath(next)) return setPathError(true);
    if (!ignored.includes(next)) setIgnored([...ignored, next]);
    setPath("");
    setPathError(false);
  }

  return (
    <div className="compare-content">
      <div className="compare-pair">
        <div><strong>{label}</strong>{before && <><code>{before.topic}</code><time>{before.stamp}</time></>}</div>
        <div><strong>{tr("当前消息")}</strong><code>{after.topic}</code><time>{after.stamp}</time></div>
      </div>
      {manual && <button className="btn" onClick={clearBaseline}>{tr("取消基准")}</button>}
      {!before && <div role="status">
        <p>{missing}</p>
        {!manual && (!archivedId || loaded) && !loaded?.error && <p>{tr("在同一连接的消息菜单中选择「设为对比基准」，再对比另一条消息。")}</p>}
      </div>}
      {diff?.mode === "limit" && <p role="status">{tr("正文超出对比处理上限，请在消息详情的「正文」标签中查看原文。")}</p>}
      {diff?.mode === "raw" && <div className="compare-pair">
        <pre aria-label={label}>{displayPayload(before!) || tr("（空消息）")}</pre>
        <pre aria-label={tr("当前消息")}>{displayPayload(after) || tr("（空消息）")}</pre>
      </div>}
      {diff?.mode === "json" && <>
        <label className="compare-check"><input type="checkbox" checked={changesOnly} onChange={event => setChangesOnly(event.target.checked)} />{tr("仅看变化")}</label>
        <form className="compare-path" onSubmit={ignorePath}>
          <input aria-label={tr("忽略 JSON 路径")} placeholder="$.path" value={path} maxLength={2048} aria-invalid={pathError}
            onChange={event => { setPath(event.target.value); setPathError(false); }} />
          <button className="btn" disabled={!path.trim() || ignored.length >= 32}>{tr("忽略路径")}</button>
        </form>
        {pathError && <p role="status">{tr("JSON 路径无效")}</p>}
        {ignored.length > 0 && <div className="compare-ignored">{ignored.map(item =>
          <button key={item} title={tr("取消忽略 {{path}}", { path: item })}
            onClick={() => setIgnored(ignored.filter(value => value !== item))}><code>{item}</code> ×</button>)}</div>}
        {rows.length ? <table className="compare-table">
          <thead><tr><th scope="col">{tr("JSON 路径")}</th><th scope="col">{tr("旧值")}</th><th scope="col">{tr("新值")}</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.path} data-change={row.kind}>
            <th scope="row"><code>{row.path}</code><small>{kinds[row.kind]}</small></th>
            <td><code>{row.before ?? tr("缺失")}</code></td><td><code>{row.after ?? tr("缺失")}</code></td>
          </tr>)}</tbody>
        </table> : <p role="status">{tr("没有可显示的 JSON 差异")}</p>}
      </>}
    </div>
  );
}
