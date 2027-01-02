import { FieldSource, useMessageMenu } from "./MessageActions";
import { EmptyState } from "./EmptyState";
import { useTranslation } from "react-i18next";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  ClipboardPaste,
  Star,
} from "lucide-react";
import { CopyButton } from "./CopyButton";
import { PayloadCode } from "./PayloadInspector";
import { formatStamp } from "./archive";
import type { JsonFragment } from "./jsonFragments";
import { inspectPayload } from "./formatPayload";
import type { Message } from "./desktop";
import {
  detailPayload,
  displayPayload,
  messageSize,
  views,
  viewLabel,
  type View,
} from "./payload";
import type { MessageSearch } from "./useMessageSearch";
import type { Range } from "./searchRanges";
import { findAnchorIndex, type ScrollAnchor } from "./workspaceState";
import { tr } from "./i18n";

export function MessageList({
  profileId,
  focusMode,
  getScrollAnchor,
  setScrollAnchor,
  sideMode,
  selectedId,
  select,
  density,
  readingPosition,
  messages,
  receiveView,
  hasLogs,
  emptyState,
  maximize,
  searchStatus,
  matcher,
  clearFilters,
  paused,
  pause,
  tolerant,
  expanded,
  toggleMessage,
  colorFor,
  fill,
  favorite,
  tell,
}: {
  profileId?: string;
  focusMode?: boolean;
  getScrollAnchor?: (profileId?: string) => ScrollAnchor | null;
  setScrollAnchor?: (profileId: string, anchor: ScrollAnchor | null) => void;
  sideMode: boolean;
  selectedId?: string;
  select: (message: Message) => void;
  density: string;
  readingPosition: { current: { id: string; offset: number } | null };
  messages: Message[];
  receiveView: View;
  hasLogs: boolean;
  emptyState: React.ReactNode;
  maximize: () => void;
  searchStatus?: string;
  matcher: MessageSearch;
  clearFilters: () => void;
  paused: false | "manual" | "auto";
  pause: (value: false | "auto") => void;
  tolerant: boolean;
  expanded: ReadonlySet<string>;
  toggleMessage: (id: string) => void;
  colorFor: (topic: string) => string;
  fill: (message: Message) => void;
  favorite: (message: Message) => void;
  tell: (text: string) => void;
}) {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(0);
  const virtual = messages.length > 32;
  const menu = useMessageMenu();
  const rowHeight = density === "compact" ? 32 : density === "relaxed" ? 64 : 50;
  const previousHeight = useRef(rowHeight);
  const restoredProfile = useRef<string | undefined>(undefined);
  const wasPaused = useRef<false | "manual" | "auto">(paused);
  const virtualizer = useVirtualizer({
    count: messages.length,
    enabled: virtual,
    getScrollElement: () => list.current,
    getItemKey: useCallback((index: number) => messages[index].id, [messages]),
    estimateSize: () => rowHeight,
    overscan: 8,
    // Preserve the visible message when retention trims the head, without
    // pinning the bottom when the reader expands a long message.
    anchorTo: paused ? "end" : "start",
    scrollEndThreshold: -1,
  });
  const totalSize = virtualizer.getTotalSize();

  const captureAnchor = useCallback(
    (el: HTMLDivElement) => {
      if (!profileId || !setScrollAnchor || !messages.length) return;
      const top = el.getBoundingClientRect().top;
      const rows = el.querySelectorAll<HTMLElement>("article[data-message-id]");
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (rect.bottom > top) {
          const id = row.dataset.messageId!;
          const index = Number(row.dataset.index);
          const msg = Number.isInteger(index) ? messages[index] : undefined;
          setScrollAnchor(profileId, {
            id,
            offset: Math.max(0, Math.round(top - rect.top)),
            index: Number.isInteger(index) ? index : undefined,
            timestamp: msg?.timestamp,
          });
          return;
        }
      }
    },
    [profileId, setScrollAnchor, messages],
  );

  // Restore saved scroll anchor when switching back to a paused connection, remounting, or toggling focus mode.
  const restoringUntil = useRef(0);
  const lastFocusMode = useRef(focusMode);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !profileId || !getScrollAnchor) return;
    const entering = restoredProfile.current !== profileId;
    const focusChanged = lastFocusMode.current !== focusMode;
    lastFocusMode.current = focusMode;
    const justPaused = !wasPaused.current && !!paused;
    wasPaused.current = paused;
    if (!entering && !focusChanged) {
      if (justPaused) captureAnchor(el);
      return;
    }
    if (paused && !messages.length) return;
    restoredProfile.current = profileId;
    if (!paused) return;
    const anchor = getScrollAnchor(profileId);
    if (!anchor) return;
    const { index, evicted } = findAnchorIndex(messages, anchor);
    if (index < 0) return;
    const offset = evicted ? 0 : anchor.offset;
    restoringUntil.current = performance.now() + 150;
    const apply = () => {
      if (list.current !== el || restoredProfile.current !== profileId) return;
      if (virtual) {
        const top = virtualizer.getOffsetForIndex(index, "start")?.[0];
        if (top !== undefined) virtualizer.scrollToOffset(top + offset);
        else virtualizer.scrollToIndex(index, { align: "start" });
      } else {
        const row = el.querySelector<HTMLElement>(`article[data-index="${index}"]`);
        if (row) {
          el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top + offset;
        }
      }
      scrollTop.current = el.scrollTop;
    };
    apply();
    const frame = requestAnimationFrame(apply);
    if (evicted) {
      const target = messages[index];
      setScrollAnchor?.(profileId, {
        id: target.id,
        offset: 0,
        index,
        timestamp: target.timestamp,
      });
      tell(tr("原定位消息已淘汰，已定位到最近可用消息"));
    }
    return () => cancelAnimationFrame(frame);
  }, [profileId, focusMode, paused, messages, virtual, virtualizer, getScrollAnchor, setScrollAnchor, captureAnchor, tell]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const resized = previousHeight.current !== rowHeight;
    if (resized) {
      previousHeight.current = rowHeight;
      const anchor = readingPosition.current;
      readingPosition.current = null;
      if (virtual) {
        virtualizer.measure();
        el.querySelectorAll<HTMLElement>('article').forEach(row => virtualizer.measureElement(row));
      }
      if (paused && anchor) {
        const index = messages.findIndex(m => m.id === anchor.id);
        if (index >= 0) {
          const offset = Math.min(anchor.offset, rowHeight - 1);
          if (virtual) {
            // The browser clamps scrollTop until the new virtual height is committed.
            requestAnimationFrame(() => {
              if (list.current !== el || previousHeight.current !== rowHeight) return;
              const top = virtualizer.getOffsetForIndex(index, 'start')?.[0];
              if (top !== undefined) virtualizer.scrollToOffset(top + offset);
              scrollTop.current = el.scrollTop;
            });
          } else {
            const row = el.querySelector<HTMLElement>(`article[data-index="${index}"]`);
            if (row) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top + offset;
          }
        }
      }
    }
    if (!paused) {
      if (virtual) {
        virtualizer.scrollToEnd();
        if (resized) requestAnimationFrame(() => {
          if (list.current !== el || previousHeight.current !== rowHeight) return;
          virtualizer.scrollToEnd();
          scrollTop.current = el.scrollTop;
        });
      } else el.scrollTop = el.scrollHeight;
    }
    scrollTop.current = el.scrollTop;
  }, [messages, paused, virtual, virtualizer, rowHeight, readingPosition]);

  // Resizing, folding the publisher, or inline detail expansion changes the
  // viewport or content height without adding rows.
  const hasMessages = messages.length > 0;
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || paused) return;
    const observer = new ResizeObserver(() => {
      if (!el.clientHeight) return;
      if (virtual) virtualizer.scrollToEnd();
      else el.scrollTop = el.scrollHeight;
      scrollTop.current = el.scrollTop;
    });
    observer.observe(el);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [paused, virtual, virtualizer, hasMessages]);

  const lastSide = useRef({ sideMode, selectedId });
  useLayoutEffect(() => {
    const previous = lastSide.current;
    lastSide.current = { sideMode, selectedId };
    if (focusMode || !previous.sideMode || sideMode) return;
    const el = list.current;
    if (!el) return;
    const index = messages.findIndex(m => m.id === previous.selectedId);
    if (index < 0) {
      el.focus({ preventScroll: true });
      return;
    }
    if (virtual) virtualizer.scrollToIndex(index, { align: 'auto' });
    requestAnimationFrame(() => {
      const button = el.querySelector<HTMLElement>(`article[data-index="${index}"] .entry`);
      (button ?? el).focus({ preventScroll: true });
      button?.scrollIntoView({ block: 'nearest' });
    });
  }, [focusMode, sideMode, selectedId, messages, virtual, virtualizer]);
  function trackScroll(el: HTMLDivElement) {
    const delta = el.scrollTop - scrollTop.current;
    scrollTop.current = el.scrollTop;
    if (performance.now() < restoringUntil.current) return;
    const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
    if (!paused && delta < 0 && gap > rowHeight) {
      captureAnchor(el);
      pause("auto");
    } else if (paused === "auto" && delta > 0 && gap <= 2) {
      pause(false);
    } else if (paused) {
      captureAnchor(el);
    }
  }
  const today = formatStamp().slice(0, 5);
  const rows = virtual
    ? virtualizer.getVirtualItems()
    : messages.map((_, index) => ({ index, start: 0 }));

  return (
    <div
      ref={list}
      className="messages"
      tabIndex={-1}
      data-message-count={messages.length}
      onScroll={(event) => trackScroll(event.currentTarget)}
    >
      {!messages.length && (
        searchStatus !== undefined ? <div className="empty">{searchStatus}</div> :
          hasLogs ? <EmptyState title={tr("没有匹配的消息")} icon={Search}>
            <button className="link" onClick={clearFilters}>{tr("清除全部筛选")}</button>
          </EmptyState> : emptyState
      )}
      <div
        ref={contentRef}
        style={
          virtual ? { height: totalSize, position: "relative" } : undefined
        }
      >
        {rows.map(({ index, start }) => {
          const m = messages[index];
          const day = m.stamp.length === 18 ? m.stamp.slice(0, 5) : "";
          const dayChanged = day && index > 0 && messages[index - 1].stamp.slice(0, 5) !== day;
          const initialView = m.sent
            ? m.binary
              ? "Hex"
              : "Text"
            : receiveView;
          const active = !sideMode && expanded.has(m.id);
          const selected = sideMode && selectedId === m.id;
          return (
            <article
              key={m.id}
              className={selected ? "selected-message" : active ? "expanded" : ""}
              data-index={index}
              data-message-id={m.id}
              ref={virtual ? virtualizer.measureElement : undefined}
              style={
                virtual
                  ? {
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${start}px)`,
                    }
                  : undefined
              }
            >
              <button
                aria-expanded={sideMode ? undefined : active}
                aria-pressed={sideMode ? selected : undefined}
                {...menu(m, fill)}
                className="gridrow entry"
                onDoubleClick={sideMode ? maximize : undefined}
                onClick={() => {
                  if (!paused && !active && index < messages.length - 1)
                    pause("auto");
                  if (sideMode) select(m);
                  else toggleMessage(m.id);
                }}
              >
                <time title={m.stamp} aria-label={m.stamp}>
                  {day && (day !== today || dayChanged) && <small>{day}</small>}
                  {day ? m.stamp.slice(6) : m.stamp}
                </time>
                <span className={m.sent ? "tx" : "rx"}>
                  {m.sent ? <ArrowUpRight /> : <ArrowDownLeft />}
                  {m.sent ? tr("发送") : tr("接收")}
                </span>
                  <div className="payload">
                    <strong title={m.topic}>
                      <i
                        style={{
                          background: colorFor(m.topic),
                        }}
                      />
                      {m.retain && <small className="retain-flag">Retain</small>}
                      <span className="topic-tail"><bdi dir="ltr"><Marked text={m.topic} matcher={matcher} /></bdi></span>
                    </strong>
                    <div
                      className={
                        active ? "payload-preview is-collapsed" : "payload-preview"
                      }
                      aria-hidden={active || undefined}
                    >
                      <div>
                        <p>
                          {messageSize(m) === 0 ? tr("（空消息）") : (
                            <Marked text={displayPayload(m, initialView)} matcher={matcher} preview />
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                <span>{m.qos}</span>
                <span>{messageSize(m)} B</span>
                <ChevronRight />
              </button>
              <DetailCollapse open={active}>
                <MessageDetail
                  key={initialView}
                  matcher={matcher}
                  initialView={initialView}
                  m={m}
                  tolerant={tolerant}
                  fill={fill}
                  favorite={favorite}
                  tell={tell}
                />
              </DetailCollapse>
            </article>
          );
        })}
      </div>
    </div>
  );
}

function useMarkedRanges(text: string, matcher?: MessageSearch) {
  const [result, setResult] = useState<{
    matcher: MessageSearch;
    text: string;
    hits: Range[];
  }>();
  useEffect(() => {
    if (!matcher?.asyncSearch || !matcher.query) return;
    let current = true;
    matcher.highlight(text, (hits) => {
      if (current) setResult({ matcher, text, hits });
    });
    return () => {
      current = false;
    };
  }, [matcher, text]);
  return matcher?.asyncSearch
    ? result?.matcher === matcher && result.text === text
      ? result.hits
      : []
    : (matcher?.literalHits(text) ?? []);
}

export function Marked({
  text,
  matcher,
  preview,
  json,
}: {
  text: string;
  matcher?: MessageSearch;
  preview?: boolean;
  json?: boolean;
}) {
  const hits = useMarkedRanges(text, matcher);
  const start = preview && hits.length && hits[0][0] > 24 ? hits[0][0] - 12 : 0;
  let offset = start;
  let index = 0;
  function mark(part: string) {
    const end = offset + part.length;
    const nodes = [];
    while (index < hits.length && hits[index][0] < end) {
      const [from, to] = hits[index];
      if (offset < from) nodes.push(text.slice(offset, from));
      nodes.push(
        <mark key={index}>
          {text.slice(Math.max(offset, from), Math.min(end, to))}
        </mark>,
      );
      offset = Math.min(end, to);
      if (to > end) break;
      index++;
    }
    if (offset < end) nodes.push(text.slice(offset, end));
    offset = end;
    return nodes;
  }
  if (!json)
    return (
      <>
        {start > 0 && "…"}
        {mark(text.slice(start))}
      </>
    );
  return text
    .split(/("(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?)/g)
    .map((p, i) => (
      <span
        key={i}
        style={{
          color:
            i % 2
              ? p.endsWith(":")
                ? "var(--json-key, #235ec9)"
                : p.startsWith('"')
                  ? "var(--json-string, #037b62)"
                  : "var(--json-literal, #b44b12)"
              : undefined,
        }}
      >
        {mark(p)}
      </span>
    ));
}

export function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function DetailCollapse({
  open,
  onExited,
  children,
}: {
  open: boolean;
  onExited?: () => void;
  children: React.ReactNode;
}) {
  const [rendered, setRendered] = useState(open);
  const [shown, setShown] = useState(open);
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  useEffect(() => {
    if (open) {
      setRendered(true);
      if (prefersReducedMotion()) {
        setShown(true);
        return;
      }
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        if (inner) cancelAnimationFrame(inner);
      };
    }
    setShown(false);
    if (!rendered) return;
    if (prefersReducedMotion()) {
      setRendered(false);
      onExitedRef.current?.();
      return;
    }
    const timer = window.setTimeout(() => {
      setRendered(false);
      onExitedRef.current?.();
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  if (!rendered) return null;

  return (
    <div
      className={shown ? "detail-collapse is-open" : "detail-collapse"}
      aria-hidden={!open || undefined}
      onTransitionEnd={(event) => {
        if (
          event.target === event.currentTarget &&
          event.propertyName === "grid-template-rows" &&
          !open
        ) {
          setRendered(false);
          onExitedRef.current?.();
        }
      }}
    >
      <div>{children}</div>
    </div>
  );
}

function InlineJson({ body, fragments, matcher, tell }: {
  fragments?: JsonFragment[];
  body: string;
  matcher?: MessageSearch;
  tell: (text: string) => void;
}) {
  const hits = useMarkedRanges(body, matcher);
  const [preview] = useState(() => localStorage.getItem("mqdesk.timestampPreview") !== "off");
  return (
    <PayloadCode
      inline structured fields fragments={fragments}
      body={body}
      hits={hits}
      current={-1}
      preview={preview}
      tell={tell}
    />
  );
}

export function MessageDetail({
  archive = false,
  matcher,
  initialView,
  m,
  fill,
  tolerant,
  favorite,
  tell,
}: {
  archive?: boolean;
  initialView: View;
  matcher?: MessageSearch;
  m: Message;
  tolerant: boolean;
  fill: (message: Message) => void;
  favorite?: (message: Message) => void;
  tell: (text: string) => void;
}) {
  const { t } = useTranslation();
  const menu = useMessageMenu();
  const [view, setView] = useState<View>(initialView);
  const { text, binary } = useMemo(() => detailPayload(m, view), [m, view]);
  const formatted = useMemo(
    () => view === "Text" || view === "GBK" ? inspectPayload(text, tolerant, true, binary) : undefined,
    [view, text, tolerant, binary],
  );
  return (
    <div className="detail" tabIndex={-1} {...menu(m, fill, archive)}>
      <div className="detail-actions" role="group" aria-label={tr("消息操作")}>
        <select
          aria-label={tr("显示格式")}
          value={view}
          onChange={(e) => setView(e.target.value as View)}
        >
          {views.map((v) => (
            <option key={v} value={v}>
              {viewLabel(v)}
            </option>
          ))}
        </select>
        <CopyButton label={tr("复制内容")} text={text} tell={tell} />
        <CopyButton label={tr("复制 Topic")} text={m.topic} tell={tell} />
        <CopyButton
          label={tr("复制全部")}
          text={`${m.topic}\n${text}`}
          tell={tell}
        />
        <button type="button" onClick={() => fill(m)}>
          <ClipboardPaste /> {tr("填入发布区")}
        </button>
        {favorite && (
          <button onClick={() => favorite(m)}>
            <Star /> {tr("收藏")}
          </button>
        )}
      </div>
      {formatted?.warning && (formatted.limited || /[\[{]/.test(text)) && (
        <small>{formatted.warning}</small>
      )}
      {formatted?.valid && (!m.binary || view === "Text") ? (
        <FieldSource.Provider value={view === "Text" ? { message: m, archive, tolerant } : null}>
          <InlineJson body={formatted.body} fragments={formatted.fragments} matcher={matcher} tell={tell} />
        </FieldSource.Provider>
      ) : (
        <pre>
          <Marked
            text={formatted?.body ?? text}
            json={!!formatted && !formatted.limited}
            matcher={matcher}
          />
        </pre>
      )}
    </div>
  );
}
