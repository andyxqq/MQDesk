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
          tell(`读取归档设置失败：${reason}`);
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
          if (active) setError(`读取消息失败：${reason}`);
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
    setNotice("处理中…");
    let message: string;
    try {
      message = await action();
    } catch (reason) {
      message = `操作失败：${reason}`;
    }
    setBusy(false);
    setNotice(message);
    tell(message);
  }

  function download(query: MessageQuery) {
    run(async () => {
      const result = await exportMessages(profileId, name, query, format, demo);
      if (!result.count) return "没有可导出的消息";
      if (result.canceled) return "已取消导出";
      return result.path !== result.filename
        ? `已导出 ${result.count} 条消息到 ${result.path}`
        : `已导出 ${result.count} 条消息`;
    });
  }

  return (
    <Modal
      className="message-archive"
      title={`消息历史 · ${name}`}
      close={close}
    >
      {real ? (
        <details className="archive-policy">
          <summary>全局归档设置</summary>
          <p>
            {t("auto.2bca830abb", { defaultValue: '条数按连接计算。缩短保留期限或减少条数会删除超出限制的历史消息。' })}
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
                  return "归档设置已保存";
                });
              }}
            >
              <label className="archive-toggle">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={policy.enabled}
                />
                {t("auto.8bd90dff08", { defaultValue: '启用消息归档' })}
              </label>
              <label>
                {t("auto.0221df9c5a", { defaultValue: '保留条数' })}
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
                保留天数（0 为不限）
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
                {t("auto.bb79ec7c15", { defaultValue: '保存设置' })}
              </button>
            </form>
          ) : (
            <p>
              {policy === null
                ? "读取设置失败，请重新打开消息历史"
                : "正在读取设置…"}
            </p>
          )}
        </details>
      ) : (
        <p>演示连接仅显示当前实时消息。</p>
      )}
      <div className="archive-filters" onChange={() => setPages([0])}>
        <label>
          {t("auto.e848ddd482", { defaultValue: '主题' })}
          <input
            type="search"
            placeholder={t("auto.ae81f01f9c", { defaultValue: '全部主题' })}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
        </label>
        <label>
          {t("auto.e8868af6eb", { defaultValue: '开始时间' })}
          <input
            type="datetime-local"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          {t("auto.a0bb9f49ab", { defaultValue: '结束时间' })}
          <input
            type="datetime-local"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          {t("auto.a88d531f32", { defaultValue: '方向' })}
          <select
            value={direction}
            onChange={(e) =>
              setDirection(e.target.value as MessageQuery["direction"])
            }
          >
            <option value="all">全部</option>
            <option value="rx">接收</option>
            <option value="tx">发送</option>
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
          {t("auto.3d81345303", { defaultValue: '重置' })}
        </button>
      </div>
      <section className="archive-results" aria-label={t("auto.bf84b03cd1", { defaultValue: '历史消息' })} key={before}>
        {invalid ? (
          <p role="alert">结束时间不能早于开始时间</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : loading ? (
          <p role="status">正在读取消息…</p>
        ) : !rows.length ? (
          <p role="status">暂无匹配消息</p>
        ) : (
          rows.slice(0, pageSize).map((m) => {
            const payload = m.binary || m.text || "（空消息）";
            return (
              <details key={m.id}>
                <summary>
                  <time>
                    {new Date(m.timestamp).toLocaleString("zh-CN", {
                      hour12: false,
                    })}
                  </time>
                  <strong>{m.sent ? "发送" : "接收"}</strong>
                  <code>{m.topic}</code>
                  <span>{payload.slice(0, 120)}</span>
                </summary>
                <p>
                  {m.topic} · QoS {m.qos} · {m.retain ? "保留" : "不保留"}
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
          {t("auto.38108eaa1d", { defaultValue: '刷新' })}
        </button>
        <span role="status">第 {pages.length} 页</span>
        <button
          className="btn"
          disabled={pages.length === 1}
          onClick={() => setPages(pages.slice(0, -1))}
        >
          {t("auto.b41561d807", { defaultValue: '上一页' })}
        </button>
        <button
          className="btn"
          disabled={invalid || loading || !!error || rows.length <= pageSize}
          onClick={() => setPages([...pages, rows[pageSize - 1].id])}
        >
          {t("auto.67a246a344", { defaultValue: '下一页' })}
        </button>
      </div>
      <footer>
        {real && (
          <button
            className="btn archive-clear"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            {t("auto.396d7b8452", { defaultValue: '清空归档' })}
          </button>
        )}
        <p role="status">{notice}</p>
        <select
          aria-label={t("auto.3b1cd5cc1c", { defaultValue: '导出格式' })}
          value={format}
          onChange={(e) => setFormat(e.target.value as typeof format)}
        >
          <option value="json">JSON</option>
          <option value="csv">CSV</option>
        </select>
        <button className="btn" disabled={busy} onClick={() => download(all)}>
          {t("auto.a5a8f604f8", { defaultValue: '导出全部' })}
        </button>
        <button
          className="btn primary"
          disabled={busy || invalid}
          onClick={() =>
            download({ ...all, topic, from: start, to: end, direction })
          }
        >
          {t("auto.3f6897a3d3", { defaultValue: '导出筛选结果' })}
        </button>
      </footer>
      {confirming && real && (
        <Modal title={t("auto.396d7b8452", { defaultValue: '清空归档' })} close={() => setConfirming(false)}>
          <p>
            确定永久删除「{name}
            {t("auto.087b095b0f", { defaultValue: '」的全部归档消息？此操作不受筛选条件限制，不影响实时消息。' })}
          </p>
          <footer>
            <button className="btn" onClick={() => setConfirming(false)}>
              {t("auto.4d0b4688c7", { defaultValue: '取消' })}
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  setConfirming(false);
                  await clearMessages(profileId);
                  setPages([0]);
                  return "归档已清空";
                })
              }
            >
              {t("auto.1cb22badb4", { defaultValue: '确认清空' })}
            </button>
          </footer>
        </Modal>
      )}
    </Modal>
  );
}
