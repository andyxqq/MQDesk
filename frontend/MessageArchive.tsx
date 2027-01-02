import { EmptyState } from "./EmptyState";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Ellipsis,
  ListFilter,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Modal } from "./Modal";
import { DateTimePicker, toValue } from "./DateTimePicker";
import { ArchiveSummary, type MessageAction } from "./MessageActions";
import { MessageFilterChips } from "./MessageFilterChips";
import { changeTopic, type MessageFilters } from "./messageFilter";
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
  archiveBounds,
  archiveRanges,
  type ArchiveRange,
  clearMessages,
  exportMessages,
  toArchiveDetail,
  readMessages,
  type ArchiveMessage,
  type MessageQuery,
} from "./archive";
import {
  findAnchorIndex,
  getViewPrefs,
  loadProfilePrefs,
  resolveArchivePageSize,
  updateViewPrefs,
  type ArchivePageSize,
  type ScrollAnchor,
} from "./workspaceState";
import { shortcutHint } from "./shortcuts";
import "./archive.css";
import { tr } from "./i18n";

const pageSizes: readonly ArchivePageSize[] = [50, 200, 500];

type ArchiveRuntimeState = {
  topic: string;
  exclude: string;
  excludeOpen: boolean;
  matchCase: boolean;
  regex: boolean;
  exactTopic: string;
  excluded: string;
  range: ArchiveRange | "custom";
  bounds: { from: number; to: number };
  direction: MessageQuery["direction"];
  pages: number[];
  conditions: MessageFilters;
  format: "json" | "csv";
  openIds: number[];
  scrollAnchor: ScrollAnchor | null;
};

const archiveRuntime = new Map<string, ArchiveRuntimeState>();

export function deleteArchiveState(profileId: string) {
  archiveRuntime.delete(profileId);
}

const directionTabs: { key: MessageQuery["direction"]; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "rx", label: "接收" },
  { key: "tx", label: "发送" },
];

export function MessageArchive({
  actionRef,
  focusMode,
  onToggleFocusMode,
  macPlatform = false,
  sideMode,
  maximize,
  selectedId,
  select,
  onClear,
  profileId,
  name,
  real,
  logs,
  defaultView,
  tolerant,
  fill,
  tell,
}: {
  actionRef: React.RefObject<((action: MessageAction) => void) | null>;
  focusMode?: boolean;
  onToggleFocusMode?: (origin?: HTMLElement | null) => void;
  macPlatform?: boolean;
  sideMode?: boolean;
  maximize?: () => void;
  selectedId?: string;
  select?: (message: Message) => void;
  onClear: () => void;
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
  const saved = archiveRuntime.get(profileId);
  const [topic, setTopic] = useState(() => saved?.topic ?? "");
  const [exclude, setExclude] = useState(() => saved?.exclude ?? "");
  const [excludeOpen, setExcludeOpen] = useState(() => saved?.excludeOpen ?? false);
  const [matchCase, setMatchCase] = useState(() => saved?.matchCase ?? false);
  const [regex, setRegex] = useState(() => saved?.regex ?? false);
  const [exactTopic, setExactTopic] = useState(() => saved?.exactTopic ?? "");
  const [excluded, setExcluded] = useState(() => saved?.excluded ?? "");
  const [range, setRange] = useState<ArchiveRange | "custom">(() => saved?.range ?? "all");
  const [{ from: start, to: end }, setBounds] = useState(() =>
    saved?.bounds ?? archiveBounds("all"),
  );
  const from = start ? toValue(new Date(start)) : "";
  const to = end ? toValue(new Date(end)) : "";
  const searchController = useRef<AbortController | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const scrollAnchorRef = useRef<ScrollAnchor | null>(saved?.scrollAnchor ?? null);
  const needsScrollRestore = useRef(!!saved?.scrollAnchor);
  const [exportController, setExportController] =
    useState<AbortController | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [canceled, setCanceled] = useState(false);
  const [direction, setDirection] = useState<MessageQuery["direction"]>(
    () => saved?.direction ?? "all",
  );
  const [view, setViewState] = useState<View>(() => {
    const savedFormat = getViewPrefs(loadProfilePrefs(profileId), "archive", "list").format;
    return savedFormat ?? defaultView;
  });
  function setView(next: View) {
    setViewState(next);
    updateViewPrefs(profileId, "archive", "list", { format: next });
  }
  const [pageSize, setPageSizeState] = useState<ArchivePageSize>(() =>
    resolveArchivePageSize(profileId, "list"),
  );
  function setPageSize(next: ArchivePageSize) {
    setPageSizeState(next);
    updateViewPrefs(profileId, "archive", "list", { pageSize: next });
  }
  const [pages, setPages] = useState(() => saved?.pages ?? [0]);
  const [conditions, setConditions] = useState<MessageFilters>(() => saved?.conditions ?? {});
  function updateConditions(next: MessageFilters) {
    setConditions(next);
    setPages([0]);
  }
  useEffect(() => {
    actionRef.current = action => {
      if (action.kind === "field") updateConditions({ ...conditions, fieldFilter: action.fieldFilter });
      else updateConditions(changeTopic(conditions, action.message.topic, action.kind === "only"));
    };
    return () => { actionRef.current = null; };
  }, [actionRef, conditions]);
  const [rows, setRows] = useState<ArchiveMessage[]>([]);
  const [openIds, setOpenIds] = useState<Set<number>>(() => new Set(saved?.openIds ?? []));
  const [closingIds, setClosingIds] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [format, setFormat] = useState<"json" | "csv">(() => saved?.format ?? "json");
  const [notice, setNotice] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  // Persist archive runtime session state in memory across connection/page switches.
  useEffect(() => {
    archiveRuntime.set(profileId, {
      topic,
      exclude,
      excludeOpen,
      matchCase,
      regex,
      exactTopic,
      excluded,
      range,
      bounds: { from: start, to: end },
      direction,
      pages,
      conditions,
      format,
      openIds: [...openIds],
      scrollAnchor: scrollAnchorRef.current,
    });
  }, [
    profileId,
    topic,
    exclude,
    excludeOpen,
    matchCase,
    regex,
    exactTopic,
    excluded,
    range,
    start,
    end,
    direction,
    pages,
    conditions,
    format,
    openIds,
  ]);

  // Restore saved archive scroll anchor after rows finish loading.
  useEffect(() => {
    if (!needsScrollRestore.current || loading) return;
    const el = resultsRef.current;
    const anchor = scrollAnchorRef.current;
    if (!el || !anchor) {
      needsScrollRestore.current = false;
      return;
    }
    const displayed = rows.slice(0, pageSize).map((m) => ({
      id: String(m.id),
      timestamp: m.timestamp,
    }));
    needsScrollRestore.current = false;
    if (!displayed.length) return;
    const { index, evicted } = findAnchorIndex(displayed, anchor);
    if (index < 0) return;
    const row = el.querySelector<HTMLElement>(`details[data-archive-id="${CSS.escape(displayed[index].id)}"]`);
    if (row) {
      const offset = evicted ? 0 : anchor.offset;
      el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top + offset;
    }
    if (evicted) {
      tell(tr("原定位消息已淘汰，已定位到最近可用消息"));
    }
  }, [loading, rows, pageSize, tell]);

  const lastFocusMode = useRef(focusMode);
  useEffect(() => {
    if (lastFocusMode.current === focusMode) return;
    lastFocusMode.current = focusMode;
    const el = resultsRef.current;
    const anchor = scrollAnchorRef.current;
    if (!el || !anchor) return;
    const frame = requestAnimationFrame(() => {
      if (resultsRef.current !== el) return;
      const displayed = rows.slice(0, pageSize).map((m) => ({
        id: String(m.id),
        timestamp: m.timestamp,
      }));
      const { index, evicted } = findAnchorIndex(displayed, anchor);
      if (index < 0) return;
      const row = el.querySelector<HTMLElement>(`details[data-archive-id="${CSS.escape(displayed[index].id)}"]`);
      if (row) {
        const offset = evicted ? 0 : anchor.offset;
        el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top + offset;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [focusMode, rows, pageSize]);
  function chooseRange(next: ArchiveRange) {
    setRange(next);
    setBounds(archiveBounds(next));
    setPages([0]);
    scrollAnchorRef.current = null;
  }

  function customRange(field: "from" | "to", value: string) {
    setRange("custom");
    const bound = value ? Date.parse(value) + (field === "to" ? 59999 : 0) : 0;
    setBounds((previous) => ({ ...previous, [field]: bound }));
    setPages([0]);
  }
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
    conditions.only || conditions.hidden?.length || conditions.fieldFilter ||
    exactTopic ||
    excluded ||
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

  const query: MessageQuery = {
    ...baseQuery,
    topic,
    exclude,
    exactTopic: conditions.only ?? exactTopic,
    fieldFilter: conditions.fieldFilter,
    excludedTopics: [...excluded.split("\n"), ...(conditions.hidden ?? [])].filter(item => item && item !== conditions.only),
    matchCase,
    regex,
    from: start,
    to: end,
    direction,
  };

  useEffect(() => {
    setCanceled(false);
    setError("");
    setElapsed(null);
    if (invalid || badQuery || badExclude) {
      setRows([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    searchController.current = controller;
    const { signal } = controller;
    if (!demo) setLoading(true);
    const timer = window.setTimeout(
      async () => {
        if (signal.aborted) return;
        const started = performance.now();
        try {
          const result = await readMessages(
            profileId,
            { ...query, before },
            demo,
            signal,
          );
          if (signal.aborted) return;
          setRows(result);
          setElapsed(Math.round(performance.now() - started));
        } catch (reason) {
          if (!signal.aborted)
            setError(tr("读取消息失败：{{error}}", { error: String(reason) }));
        } finally {
          if (!signal.aborted) setLoading(false);
        }
      },
      demo ? 0 : 150,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    profileId,
    topic,
    exclude,
    conditions,
    exactTopic,
    excluded,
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
      const controller = new AbortController();
      setExportController(controller);
      let result;
      try {
        result = await exportMessages(
          profileId,
          name,
          query,
          format,
          demo,
          controller.signal,
        );
      } catch (reason) {
        if (controller.signal.aborted) return tr("已取消导出");
        throw reason;
      } finally {
        setExportController(null);
      }
      if (result.canceled) return tr("已取消导出");
      if (!result.count) return tr("没有可导出的消息");
      return result.path !== result.filename
        ? tr("已导出 {{count}} 条消息到 {{path}}", {
            count: result.count,
            path: result.path,
          })
        : tr("已导出 {{count}} 条消息", { count: result.count });
    });
  }

  function resetFilters() {
    setConditions({});
    setTopic("");
    setExclude("");
    setExcludeOpen(false);
    setMatchCase(false);
    setRegex(false);
    setExactTopic("");
    setExcluded("");
    setDirection("all");
    chooseRange("all");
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
          <select
            aria-label={tr("时间范围")}
            value={range}
            onChange={(e) => chooseRange(e.target.value as ArchiveRange)}
          >
            {Object.entries(archiveRanges).map(([key, label]) => (
              <option key={key} value={key}>
                {tr(label)}
              </option>
            ))}
            {range === "custom" && (
              <option disabled value="custom">
                {tr("自定义")}
              </option>
            )}
          </select>
          <DateTimePicker
            label={tr("开始时间")}
            value={from}
            defaultTime={[0, 0]}
            onChange={(next) => customRange("from", next)}
          />
          <span className="archive-range-sep" aria-hidden="true">
            –
          </span>
          <DateTimePicker
            label={tr("结束时间")}
            value={to}
            defaultTime={[23, 59]}
            onChange={(next) => customRange("to", next)}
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
          className={
            excludeOpen || exclude || exactTopic || excluded
              ? "icon active"
              : "icon"
          }
          title={tr("主题筛选和内容排除")}
          aria-label={tr("主题筛选和内容排除")}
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
            id="clear-archive"
            title={tr("清空归档")}
            aria-label={tr("清空归档")}
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            <Trash2 />
          </button>
        )}
        {onToggleFocusMode && (
          <>
            <button
              ref={moreButtonRef}
              className="icon"
              title={tr("更多消息操作")}
              aria-label={tr("更多消息操作")}
              popoverTarget="archive-actions"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const menu = document.getElementById("archive-actions")!;
                menu.style.right = window.innerWidth - rect.right + "px";
                menu.style.top = rect.bottom + 4 + "px";
              }}
            >
              <Ellipsis />
            </button>
            <div id="archive-actions" popover="auto" className="create-menu">
              <button
                onClick={(event) => {
                  event.currentTarget.parentElement!.hidePopover();
                  onToggleFocusMode(moreButtonRef.current);
                }}
              >
                {focusMode ? <Minimize2 /> : <Maximize2 />}
                <span>{focusMode ? tr("退出专注") : tr("进入专注模式")}</span>
                <small className="menu-shortcut">{shortcutHint("focusMode", macPlatform)}</small>
              </button>
            </div>
          </>
        )}
      </header>
      <div className="message-filters">
        <MessageFilterChips filters={conditions} update={updateConditions} />
        {[
          {
            label: "内容排除",
            placeholder: "隐藏正文包含该内容的消息",
            value: exclude,
            update: setExclude,
            autoFocus: true,
            invalid: badExclude,
          },
          { label: "精确主题", value: exactTopic, update: setExactTopic },
          {
            label: "排除主题（每行一个）",
            value: excluded,
            update: setExcluded,
            multiline: true,
          },
        ].map(
          ({
            label,
            placeholder,
            value,
            update,
            autoFocus,
            invalid,
            multiline,
          }) => {
            if (conditions.only && label === "精确主题") return null;
            const change = (next: string) => {
              update(next);
              setPages([0]);
            };
            const props = {
              value,
              placeholder: tr(placeholder ?? label),
              autoFocus,
              "aria-invalid": invalid,
              "aria-label": tr(label),
            };
            if (excludeOpen)
              return (
                <label key={label} className="search">
                  {multiline ? (
                    <textarea
                      {...props}
                      rows={1}
                      onChange={(e) => change(e.target.value)}
                    />
                  ) : (
                    <input
                      {...props}
                      type="search"
                      onChange={(e) => change(e.target.value)}
                    />
                  )}
                </label>
              );
            return (
              value && (
                <button
                  key={label}
                  className="chip"
                  title={value}
                  onClick={() => change("")}
                >
                  <span>
                    {tr(label)} · {value.split("\n").join(", ")}
                  </span>
                  <X />
                </button>
              )
            );
          },
        )}
        {badQuery && <span role="alert">{tr("搜索正则表达式无效")}</span>}
        {badExclude && <span role="alert">{tr("排除正则表达式无效")}</span>}
        {timedOut && (
          <span role="alert">{tr("正则搜索已中止，请修改表达式")}</span>
        )}
      </div>
      {!real && (
        <p className="archive-demo-note">
          {tr("演示连接仅显示当前实时消息。")}
        </p>
      )}
      <div className="gridrow headings">
        <span>{tr("时间")}</span>
        <span>{tr("方向")}</span>
        <span>{tr("主题 / 消息内容")}</span>
        <span>QoS</span>
        <span>{tr("大小")}</span>
        <span />
      </div>
      <div
        ref={resultsRef}
        className="messages archive-results"
        aria-label={tr("历史消息")}
        key={before}
        onScroll={(e) => {
          const el = e.currentTarget;
          const top = el.getBoundingClientRect().top;
          const details = el.querySelectorAll<HTMLElement>("details[data-archive-id]");
          for (const row of details) {
            const rect = row.getBoundingClientRect();
            if (rect.bottom > top) {
              const id = row.dataset.archiveId!;
              const index = Number(row.dataset.index);
              const ts = Number(row.dataset.timestamp);
              const anchor: ScrollAnchor = {
                id,
                offset: Math.max(0, Math.round(top - rect.top)),
                index: Number.isInteger(index) ? index : undefined,
                timestamp: Number.isFinite(ts) ? ts : undefined,
              };
              scrollAnchorRef.current = anchor;
              const current = archiveRuntime.get(profileId);
              if (current) current.scrollAnchor = anchor;
              return;
            }
          }
        }}
      >
        {invalid ? (
          <div className="empty" role="alert">
            {tr("结束时间不能早于开始时间")}
          </div>
        ) : error ? (
          <div className="empty" role="alert">
            {error}
          </div>
        ) : canceled ? (
          <div className="empty" role="status">
            {tr("已取消搜索")}
          </div>
        ) : loading ? (
          <div className="empty" role="status">
            {tr("正在读取消息…")}
            <button
              className="btn"
              onClick={() => {
                searchController.current?.abort();
                setCanceled(true);
                setRows([]);
                setLoading(false);
              }}
            >
              {tr("取消搜索")}
            </button>
          </div>
        ) : !rows.length ? (
          <div role="status">
            <EmptyState title={tr("暂无匹配消息")} />
          </div>
        ) : (
          rows.slice(0, pageSize).map((m, index) => {
            const msg = toArchiveDetail(m);
            const { stamp } = msg;
            const initialView = m.sent ? (m.binary ? "Hex" : "Text") : view;
            const active = !sideMode && openIds.has(m.id);
            const selected = !!sideMode && selectedId === msg.id;
            const closing = !sideMode && !active && closingIds.has(m.id);
            const preview =
              displayPayload(msg, initialView) || tr("（空消息）");
            return (
              <details
                key={m.id}
                data-archive-id={m.id}
                data-index={index}
                data-timestamp={m.timestamp}
                open={active || closing}
                className={
                  selected
                    ? "selected-message"
                    : closing
                      ? "is-closing"
                      : undefined
                }
              >
                <ArchiveSummary
                  message={msg}
                  fill={fill}
                  className="gridrow entry"
                  onDoubleClick={sideMode ? maximize : undefined}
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
                      {m.retain && (
                        <small className="retain-flag">Retain</small>
                      )}
                      <span className="topic-tail">
                        <code dir="ltr">
                          <Marked text={m.topic} matcher={matcher} />
                        </code>
                      </span>
                    </strong>
                    <div
                      className={
                        active
                          ? "payload-preview is-collapsed"
                          : "payload-preview"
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
                </ArchiveSummary>
                <DetailCollapse
                  open={active}
                  onExited={() => finishClose(m.id)}
                >
                  <MessageDetail
                    archive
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
          <button
            className="btn"
            onClick={() =>
              range === "custom" ? setPages([0]) : chooseRange(range)
            }
          >
            {tr("刷新")}
          </button>
          <select
            aria-label={tr("每页条数")}
            title={tr("每页条数")}
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value) as ArchivePageSize);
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
            <span>{tr("第 {{page}} 页", { page: pages.length })}</span>
            {elapsed !== null && (
              <>
                {" · "}
                {tr("已加载 {{count}} 条", {
                  count: Math.min(rows.length, pageSize),
                })}
                {" · "}
                {elapsed} ms ·{" "}
                {rows.length > pageSize ? tr("还有下一页") : tr("已到末页")}
              </>
            )}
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
          {exportController && (
            <button className="btn" onClick={() => exportController.abort()}>
              {tr("取消导出")}
            </button>
          )}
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
            onClick={() => download(query)}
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
                  onClear();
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
