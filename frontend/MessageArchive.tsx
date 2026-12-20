import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import type { Message } from "./desktop";
import {
  clearMessages,
  exportMessages,
  loadMessagePolicy,
  readMessages,
  saveMessagePolicy,
  type ArchiveMessage,
  type MessagePolicy,
  type MessageQuery,
} from "./archive";
import "./archive.css";
import i18n, { tr } from "./i18n";

const pageSize = 50;
const all: MessageQuery = {
  topic: "",
  from: 0,
  to: 0,
  direction: "all",
  before: 0,
  limit: pageSize + 1,
};

export function MessageArchive({
  profileId,
  name,
  real,
  logs,
  close,
  tell,
}: {
  profileId: string;
  name: string;
  real: boolean;
  logs: Message[];
  close: () => void;
  tell: (text: string) => void;
}) {
  const { t } = useTranslation();
  const demo = real ? undefined : logs;
  const [topic, setTopic] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [direction, setDirection] = useState<MessageQuery["direction"]>("all");
  const [pages, setPages] = useState([0]);
  const [rows, setRows] = useState<ArchiveMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [format, setFormat] = useState<"json" | "csv">("json");
  const [policy, setPolicy] = useState<MessagePolicy | null>();
  const [notice, setNotice] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const start = from ? Date.parse(from) : 0;
  const end = to ? Date.parse(to) + 59999 : 0;
  const invalid = !!to && start > end;
  const before = pages[pages.length - 1];

  useEffect(() => {
    if (!real) return;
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
  }, [real]);

  useEffect(() => {
    if (invalid) return;
    let active = true;
    if (!demo) setLoading(true);
    setError("");
    const timer = window.setTimeout(
      async () => {
        try {
          const result = await readMessages(
            profileId,
            { ...all, topic, from: start, to: end, direction, before },
            demo,
          );
          if (active) setRows(result);
        } catch (reason) {
          if (active)
            setError(tr("读取消息失败：{{error}}", { error: String(reason) }));
        } finally {
          if (active) setLoading(false);
        }
      },
      demo ? 0 : 150,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [profileId, topic, start, end, direction, pages, demo, invalid]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setNotice(tr("处理中…"));
    let message: string;
    try {
      message = await action();
    } catch (reason) {
      message = tr("操作失败：{{error}}", { error: String(reason) });
    }
    setBusy(false);
    setNotice(message);
    tell(message);
  }

  function download(query: MessageQuery) {
    run(async () => {
      const result = await exportMessages(profileId, name, query, format, demo);
      if (!result.count) return tr("没有可导出的消息");
      if (result.canceled) return tr("已取消导出");
      return result.path !== result.filename
        ? tr("已导出 {{count}} 条消息到 {{path}}", {
            count: result.count,
            path: result.path,
          })
        : tr("已导出 {{count}} 条消息", { count: result.count });
    });
  }

  return (
    <Modal
      className="message-archive"
      title={tr("消息历史 · {{name}}", { name })}
      close={close}
    >
      {real ? (
        <details className="archive-policy">
          <summary>{tr("全局归档设置")}</summary>
          <p>
            {tr("条数按连接计算。缩短保留期限或减少条数会删除超出限制的历史消息。")}
          </p>
          {policy ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                run(async () => {
                  await saveMessagePolicy({
                    enabled: fields.has("enabled"),
                    limit: Number(fields.get("limit")),
                    days: Number(fields.get("days")),
                  });
                  setPages([0]);
                  return tr("归档设置已保存");
                });
              }}
            >
              <label className="archive-toggle">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={policy.enabled}
                />
                {tr("启用消息归档")}
              </label>
              <label>
                {tr("保留条数")}
                <input
                  type="number"
                  name="limit"
                  required
                  min={1}
                  max={100000}
                  defaultValue={policy.limit}
                />
              </label>
              <label>
                {tr("保留天数（0 为不限）")}
                <input
                  type="number"
                  name="days"
                  required
                  min={0}
                  max={3650}
                  defaultValue={policy.days}
                />
              </label>
              <button className="btn" disabled={busy}>
                {tr("保存设置")}
              </button>
            </form>
          ) : (
            <p>
              {policy === null
                ? tr("读取设置失败，请重新打开消息历史")
                : tr("正在读取设置…")}
            </p>
          )}
        </details>
      ) : (
        <p>{tr("演示连接仅显示当前实时消息。")}</p>
      )}
      <div className="archive-filters" onChange={() => setPages([0])}>
        <label>
          {tr("主题")}
          <input
            type="search"
            placeholder={tr("全部主题")}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
        </label>
        <label>
          {tr("开始时间")}
          <input
            type="datetime-local"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          {tr("结束时间")}
          <input
            type="datetime-local"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          {tr("方向")}
          <select
            value={direction}
            onChange={(e) =>
              setDirection(e.target.value as MessageQuery["direction"])
            }
          >
            <option value="all">{tr("全部")}</option>
            <option value="rx">{tr("接收")}</option>
            <option value="tx">{tr("发送")}</option>
          </select>
        </label>
        <button
          className="btn"
          onClick={() => {
            setTopic("");
            setFrom("");
            setTo("");
            setDirection("all");
            setPages([0]);
          }}
        >
          {tr("重置")}
        </button>
      </div>
      <section className="archive-results" aria-label={tr("历史消息")} key={before}>
        {invalid ? (
          <p role="alert">{tr("结束时间不能早于开始时间")}</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : loading ? (
          <p role="status">{tr("正在读取消息…")}</p>
        ) : !rows.length ? (
          <p role="status">{tr("暂无匹配消息")}</p>
        ) : (
          rows.slice(0, pageSize).map((m) => {
            const payload = m.binary || m.text || tr("（空消息）");
            return (
              <details key={m.id}>
                <summary>
                  <time>
                    {new Date(m.timestamp).toLocaleString(
                      i18n.language === "en-US" ? "en-US" : "zh-CN",
                      {
                      hour12: false,
                    })}
                  </time>
                  <strong>{m.sent ? tr("发送") : tr("接收")}</strong>
                  <code>{m.topic}</code>
                  <span>{payload.slice(0, 120)}</span>
                </summary>
                <p>
                  {m.topic} · QoS {m.qos} ·{" "}
                  {m.retain ? tr("保留") : tr("不保留")}
                  {m.size != null && ` · ${m.size} B`}
                  {m.binary && " · Base64"}
                </p>
                <pre>{payload}</pre>
              </details>
            );
          })
        )}
      </section>
      <div className="archive-pages">
        <button className="btn" onClick={() => setPages([0])}>
          {tr("刷新")}
        </button>
        <span role="status">
          {tr("第 {{page}} 页", { page: pages.length })}
        </span>
        <button
          className="btn"
          disabled={pages.length === 1}
          onClick={() => setPages(pages.slice(0, -1))}
        >
          {tr("上一页")}
        </button>
        <button
          className="btn"
          disabled={invalid || loading || !!error || rows.length <= pageSize}
          onClick={() => setPages([...pages, rows[pageSize - 1].id])}
        >
          {tr("下一页")}
        </button>
      </div>
      <footer>
        {real && (
          <button
            className="btn archive-clear"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            {tr("清空归档")}
          </button>
        )}
        <p role="status">{notice}</p>
        <select
          aria-label={tr("导出格式")}
          value={format}
          onChange={(e) => setFormat(e.target.value as typeof format)}
        >
          <option value="json">JSON</option>
          <option value="csv">CSV</option>
        </select>
        <button className="btn" disabled={busy} onClick={() => download(all)}>
          {tr("导出全部")}
        </button>
        <button
          className="btn primary"
          disabled={busy || invalid}
          onClick={() =>
            download({ ...all, topic, from: start, to: end, direction })
          }
        >
          {tr("导出筛选结果")}
        </button>
      </footer>
      {confirming && real && (
        <Modal title={tr("清空归档")} close={() => setConfirming(false)}>
          <p>
            {tr(
              "确定永久删除「{{name}}」的全部归档消息？此操作不受筛选条件限制，不影响实时消息。",
              { name },
            )}
          </p>
          <footer>
            <button className="btn" onClick={() => setConfirming(false)}>
              {tr("取消")}
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  setConfirming(false);
                  await clearMessages(profileId);
                  setPages([0]);
                  return tr("归档已清空");
                })
              }
            >
              {tr("确认清空")}
            </button>
          </footer>
        </Modal>
      )}
    </Modal>
  );
}
