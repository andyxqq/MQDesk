import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  ListFilter,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Modal } from "./Modal";
import { DateTimePicker } from "./DateTimePicker";
import {
  DetailCollapse,
  Marked,
  MessageDetail,
  prefersReducedMotion,
} from "./MessageList";
import { useMessageSearch } from "./useMessageSearch";
import type { Message } from "./desktop";
import {
  displayPayload,
  messageSize,
  views,
  viewLabel,
  type View,
} from "./payload";
import {
  clearMessages,
  exportMessages,
  readMessages,
  type ArchiveMessage,
  type MessageQuery,
} from "./archive";
import "./archive.css";
import i18n, { tr } from "./i18n";

const pageSizes = [50, 200, 500] as const;

const directionTabs: { key: MessageQuery["direction"]; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "rx", label: "接收" },
  { key: "tx", label: "发送" },
];

export function MessageArchive({
  sideMode,
  selectedId,
  select,
  profileId,
  name,
  real,
  logs,
  defaultView,
  tolerant,
  fill,
  tell,
}: {
  sideMode?: boolean;
  selectedId?: string;
  select?: (message: Message) => void;
  profileId: string;
  name: string;
  real: boolean;
  logs: Message[];
  defaultView: View;
  tolerant: boolean;
  fill: (message: Message) => void;
  tell: (text: string) => void;
}) {
  const demo = real ? undefined : logs;
  const [topic, setTopic] = useState("");
  const [exclude, setExclude] = useState("");
  const [excludeOpen, setExcludeOpen] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [regex, setRegex] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [direction, setDirection] = useState<MessageQuery["direction"]>("all");
  const [view, setView] = useState<View>(defaultView);
  const [pageSize, setPageSize] = useState<number>(50);
  const [pages, setPages] = useState([0]);
  const [rows, setRows] = useState<ArchiveMessage[]>([]);
  const [openIds, setOpenIds] = useState<Set<number>>(() => new Set());
  const [closingIds, setClosingIds] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [format, setFormat] = useState<"json" | "csv">("json");
  const [notice, setNotice] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const start = from ? Date.parse(from) : 0;
  const end = to ? Date.parse(to) + 59999 : 0;
  const invalid = !!to && !!from && start > end;
  const before = pages[pages.length - 1];
  const {
    search: matcher,
    badQuery,
    badExclude,
    timedOut,
  } = useMessageSearch(
    { query: topic, exclude, matchCase, regex },
    view,
    profileId,
    [],
  );
  const hasFilters = !!(
    topic ||
    exclude ||
    matchCase ||
    regex ||
    from ||
    to ||
    direction !== "all"
  );

  const baseQuery: MessageQuery = {
    topic: "",
    from: 0,
    to: 0,
    direction: "all",
    before: 0,
    limit: pageSize + 1,
  };

  useEffect(() => {
    if (invalid || badQuery || badExclude) return;
    let active = true;
    if (!demo) setLoading(true);
    setError("");
    const timer = window.setTimeout(
      async () => {
        try {
          const result = await readMessages(
            profileId,
            {
              ...baseQuery,
              topic,
              exclude,
              matchCase,
              regex,
              from: start,
              to: end,
              direction,
              before,
            },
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
  }, [
    profileId,
    topic,
    exclude,
    matchCase,
    regex,
    start,
    end,
    direction,
    pages,
    pageSize,
    demo,
    invalid,
    badQuery,
    badExclude,
  ]);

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

  function resetFilters() {
    setTopic("");
    setExclude("");
    setExcludeOpen(false);
    setMatchCase(false);
    setRegex(false);
    setFrom("");
    setTo("");
    setDirection("all");
    setPages([0]);
  }

  function toggleRow(id: number, isOpen: boolean) {
    setOpenIds((prev) => {
      if (prev.has(id) === isOpen) return prev;
      const next = new Set(prev);
      if (isOpen) next.add(id);
      else next.delete(id);
      return next;
    });
    if (isOpen) {
      setClosingIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } else if (!prefersReducedMotion()) {
      setClosingIds((prev) => {
        if (prev.has(id)) return prev;
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
  }

  function finishClose(id: number) {
    setClosingIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  return (
    <section
      className="log message-archive"
      aria-label={tr("消息历史 · {{name}}", { name })}
    >
      <header className="archive-header">
        <div className="tabs">
          {directionTabs.map((tab) => (
            <button
              key={tab.key}
              aria-pressed={direction === tab.key}
              className={direction === tab.key ? "picked" : ""}
              onClick={() => {
                setDirection(tab.key);
                setPages([0]);
              }}
            >
              {tr(tab.label)}
            </button>
          ))}
        </div>
        <div className="grow" />
        <div className="archive-range">
          <DateTimePicker
            label={tr("开始时间")}
            value={from}
            defaultTime={[0, 0]}
            onChange={(next) => {
              setFrom(next);
              setPages([0]);
            }}
          />
          <span className="archive-range-sep" aria-hidden="true">
            –
          </span>
          <DateTimePicker
            label={tr("结束时间")}
            value={to}
            defaultTime={[23, 59]}
            onChange={(next) => {
              setTo(next);
              setPages([0]);
            }}
          />
        </div>
        <select
          aria-label={tr("显示格式")}
          title={tr("显示格式")}
          value={view}
          onChange={(e) => setView(e.target.value as View)}
        >
          {views.map((v) => (
            <option key={v} value={v}>
              {viewLabel(v)}
            </option>
          ))}
        </select>
        <label className="search">
          <Search />
          <input
            type="search"
            data-archive-search="true"
            placeholder={tr("搜索主题或消息")}
            aria-invalid={badQuery}
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value);
              setPages([0]);
            }}
          />
        </label>
        <button
          className={matchCase ? "icon active" : "icon"}
          title={tr("区分大小写")}
          aria-label={tr("区分大小写")}
          aria-pressed={matchCase}
          onClick={() => {
            setMatchCase(!matchCase);
            setPages([0]);
          }}
        >
          Aa
        </button>
        <button
          className={regex ? "icon active" : "icon"}
          title={tr("正则表达式")}
          aria-label={tr("正则表达式")}
          aria-pressed={regex}
          onClick={() => {
            setRegex(!regex);
            setPages([0]);
          }}
        >
          .*
        </button>
        <button
          className={excludeOpen || exclude ? "icon active" : "icon"}
          title={tr("内容排除")}
          aria-label={tr("内容排除")}
          aria-expanded={excludeOpen}
          onClick={() => setExcludeOpen(!excludeOpen)}
        >
          <ListFilter />
        </button>
        <button
          className="icon"
          title={tr("重置")}
          aria-label={tr("重置")}
          disabled={!hasFilters}
          onClick={resetFilters}
        >
          <RotateCcw />
        </button>
        {real && (
          <button
            className="icon"
            title={tr("清空归档")}
            aria-label={tr("清空归档")}
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            <Trash2 />
          </button>
        )}
      </header>
      <div className="message-filters">
        {excludeOpen ? (
          <label className="search">
            <input
              autoFocus
              type="search"
              aria-invalid={badExclude}
              aria-label={tr("内容排除")}
              placeholder={tr("隐藏正文包含该内容的消息")}
              value={exclude}
              onChange={(e) => {
                setExclude(e.target.value);
                setPages([0]);
              }}
            />
          </label>
        ) : (
          exclude && (
            <button
              className="chip"
              title={exclude}
              onClick={() => {
                setExclude("");
                setPages([0]);
              }}
            >
              <span>
                {tr("内容排除")} · {exclude}
              </span>
              <X />
            </button>
          )
        )}
        {badQuery && <span role="alert">{tr("搜索正则表达式无效")}</span>}
        {badExclude && <span role="alert">{tr("排除正则表达式无效")}</span>}
        {timedOut && (
          <span role="alert">{tr("正则搜索已中止，请修改表达式")}</span>
        )}
      </div>
      {!real && (
        <p className="archive-demo-note">{tr("演示连接仅显示当前实时消息。")}</p>
      )}
      <div className="gridrow headings archive-grid">
        <span>{tr("时间")}</span>
        <span>{tr("方向")}</span>
        <span>{tr("主题 / 消息内容")}</span>
        <span>QoS</span>
        <span>{tr("大小")}</span>
        <span />
      </div>
      <div
        className="messages archive-results"
        aria-label={tr("历史消息")}
        key={before}
      >
        {invalid ? (
          <div className="empty" role="alert">
            {tr("结束时间不能早于开始时间")}
          </div>
        ) : error ? (
          <div className="empty" role="alert">
            {error}
          </div>
        ) : loading ? (
          <div className="empty" role="status">
            {tr("正在读取消息…")}
          </div>
        ) : !rows.length ? (
          <div className="empty" role="status">
            {tr("暂无匹配消息")}
          </div>
        ) : (
          rows.slice(0, pageSize).map((m) => {
            const stamp = new Date(m.timestamp).toLocaleString(
              i18n.language === "en-US" ? "en-US" : "zh-CN",
              {
                month: "2-digit",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                hour12: false,
              },
            );
            const msg: Message = {
              id: `archive-${m.id}`,
              stamp,
              sent: m.sent,
              topic: m.topic,
              qos: m.qos,
              retain: m.retain,
              text: m.text,
              binary: m.binary,
              format: m.format,
              size: m.size,
            };
            const initialView = m.sent ? (m.binary ? "Hex" : "Text") : view;
            const active = !sideMode && openIds.has(m.id);
            const selected = !!sideMode && selectedId === msg.id;
            const closing = !sideMode && !active && closingIds.has(m.id);
            const preview =
              displayPayload(msg, initialView) || tr("（空消息）");
            return (
              <details
                key={m.id}
                open={active || closing}
                className={
                  selected
                    ? "selected-message"
                    : closing
                      ? "is-closing"
                      : undefined
                }
              >
                <summary
                  className="gridrow entry archive-grid"
                  aria-pressed={sideMode ? selected : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    if (sideMode) select?.(msg);
                    else toggleRow(m.id, !active);
                  }}
                >
                  <time>{stamp}</time>
                  <span className={m.sent ? "tx" : "rx"}>
                    {m.sent ? <ArrowUpRight /> : <ArrowDownLeft />}
                    {m.sent ? tr("发送") : tr("接收")}
                  </span>
                  <div className="payload">
                    <strong title={m.topic}>
                      {m.retain && <small className="retain-flag">Retain</small>}
                      <span className="topic-tail">
                        <code dir="ltr">
                          <Marked text={m.topic} matcher={matcher} />
                        </code>
                      </span>
                    </strong>
                    <div
                      className={
                        active ? "payload-preview is-collapsed" : "payload-preview"
                      }
                      aria-hidden={active || undefined}
                    >
                      <div>
                        <p>
                          {messageSize(msg) === 0 ? (
                            preview
                          ) : (
                            <Marked text={preview} matcher={matcher} preview />
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                  <span>{m.qos}</span>
                  <span>{messageSize(msg)} B</span>
                  <ChevronRight />
                </summary>
                <DetailCollapse
                  open={active}
                  onExited={() => finishClose(m.id)}
                >
                  <MessageDetail
                    key={initialView}
                    matcher={matcher}
                    initialView={initialView}
                    m={msg}
                    fill={fill}
                    tolerant={tolerant}
                    tell={tell}
                  />
                </DetailCollapse>
              </details>
            );
          })
        )}
      </div>
      <footer className="archive-footer">
        <div className="archive-pages">
          <button className="btn" onClick={() => setPages([0])}>
            {tr("刷新")}
          </button>
          <select
            aria-label={tr("每页条数")}
            title={tr("每页条数")}
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPages([0]);
            }}
          >
            {pageSizes.map((size) => (
              <option key={size} value={size}>
                {tr("{{count}} 条/页", { count: size })}
              </option>
            ))}
          </select>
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
        <div className="archive-export">
          <p role="status">{notice}</p>
          <select
            aria-label={tr("导出格式")}
            value={format}
            onChange={(e) => setFormat(e.target.value as typeof format)}
          >
            <option value="json">JSON</option>
            <option value="csv">CSV</option>
          </select>
          <button
            className="btn"
            disabled={busy}
            onClick={() => download(baseQuery)}
          >
            {tr("导出全部")}
          </button>
          <button
            className="btn primary"
            disabled={busy || invalid || badQuery || badExclude}
            onClick={() =>
              download({
                ...baseQuery,
                topic,
                exclude,
                matchCase,
                regex,
                from: start,
                to: end,
                direction,
              })
            }
          >
            {tr("导出筛选结果")}
          </button>
        </div>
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
    </section>
  );
}
