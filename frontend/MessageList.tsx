import { useTranslation } from "react-i18next";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown,
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  ClipboardPaste,
  Star,
} from "lucide-react";
import { formatPayload } from "./formatPayload";
import type { Message } from "./desktop";
import { displayPayload, messageSize, views, viewLabel, type View } from "./payload";
import { tr } from "./i18n";

function CopyButton({
  label,
  text,
  tell,
}: {
  label: string;
  text: string;
  tell: (text: string) => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(0), 1200);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    // Strip NUL bytes because Windows CF_UNICODETEXT truncates silently at \0.
    const value = text.replace(/\0/g, "");
    try {
      await navigator.clipboard.writeText(value);
      setCopied((n) => n + 1);
      return;
    } catch {
      // Fallback for WebView environments where Clipboard API rejects.
      try {
        const area = document.createElement("textarea");
        area.value = value;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        if (ok) {
          setCopied((n) => n + 1);
          return;
        }
      } catch {
        /* Report manual-copy hint below. */
      }
      setCopied(0);
      tell(tr("请选中文本手动复制"));
    }
  }
  return (
    <button onClick={copy} aria-label={label} className="copy-action">
      {copied ? <Check /> : <Copy />}
      <span aria-live="polite">{copied ? tr("已复制") : label}</span>
    </button>
  );
}

export function MessageList({
  messages,
  receiveView,
  hasLogs,
  paused,
  pause,
  filterKey,
  tolerant,
  expanded,
  toggleMessage,
  colorFor,
  fill,
  favorite,
  tell,
}: {
  messages: Message[];
  receiveView: View;
  hasLogs: boolean;
  paused: false | "manual" | "auto";
  pause: (value: false | "auto") => void;
  filterKey: string;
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
  const [pending, setPending] = useState(0);
  const previous = useRef({ filterKey, last: messages.at(-1) });
  const scrollTop = useRef(0);
  const virtual = messages.length > 32;
  const virtualizer = useVirtualizer({
    count: messages.length,
    enabled: virtual,
    getScrollElement: () => list.current,
    getItemKey: useCallback((index: number) => messages[index].id, [messages]),
    estimateSize: () => 65,
    overscan: 8,
    // Preserve the visible message when retention trims the head, without
    // pinning the bottom when the reader expands a long message.
    anchorTo: paused ? "end" : "start",
    scrollEndThreshold: -1,
  });
  const totalSize = virtualizer.getTotalSize();
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const { last, filterKey: previousFilter } = previous.current;
    previous.current = { last: messages.at(-1), filterKey };
    if (!paused || filterKey !== previousFilter) setPending(0);
    else if (messages.length && messages.at(-1) !== last) {
      // Count the appended tail even when retention removes as many rows.
      const added = last ? messages.length - messages.lastIndexOf(last) - 1 : messages.length;
      setPending(count => count + added);
    }
    if (!paused) {
      if (virtual) virtualizer.scrollToEnd();
      else el.scrollTop = el.scrollHeight;
    }
    scrollTop.current = el.scrollTop;
  }, [messages, paused, filterKey, virtual, virtualizer]);

  function trackScroll(el: HTMLDivElement) {
    const delta = el.scrollTop - scrollTop.current;
    scrollTop.current = el.scrollTop;
    const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
    if (!paused && delta < 0 && gap > 65) pause("auto");
    else if (paused === "auto" && delta > 0 && gap <= 2) pause(false);
  }
  const rows = virtual
    ? virtualizer.getVirtualItems()
    : messages.map((_, index) => ({ index, start: 0 }));

  return (
    <>
    <div ref={list} className="messages" data-message-count={messages.length}
      onScroll={event => trackScroll(event.currentTarget)}>
      {!messages.length && (
        <div className="empty">
          {hasLogs
            ? tr("没有匹配的消息")
            : tr("暂无消息，发送一条指令试试")}
        </div>
      )}
      <div
        style={
          virtual ? { height: totalSize, position: "relative" } : undefined
        }
      >
        {rows.map(({ index, start }) => {
          const m = messages[index];
          const initialView = m.sent ? (m.binary ? "Hex" : "Text") : receiveView;
          const active = expanded.has(m.id);
          return (
            <article
              key={m.id}
              className={active ? "expanded" : ""}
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
                aria-expanded={active}
                className="gridrow entry"
                onClick={() => {
                  if (!paused && !active && index < messages.length - 1) pause("auto");
                  toggleMessage(m.id);
                }}
              >
                <time>{m.stamp}</time>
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
                    {m.topic}
                  </strong>
                  {!active && <p>{displayPayload(m, initialView)}</p>}
                </div>
                <span>{m.qos}</span>
                <span>{messageSize(m)} B</span>
                <ChevronRight />
              </button>
              {active && (
                <MessageDetail
                  key={initialView}
                  initialView={initialView}
                  m={m}
                  tolerant={tolerant}
                  fill={fill}
                  favorite={favorite}
                  tell={tell}
                />
              )}
            </article>
          );
        })}
      </div>
    </div>
    {paused && pending > 0 && (
      <button className="btn primary new-messages" onClick={() => pause(false)}>
        <ArrowDown /> {tr("{{count}} 条新消息", { count: pending })}
      </button>
    )}
    </>
  );
}

export function MessageDetail({
  initialView,
  m,
  fill,
  tolerant,
  favorite,
  tell,
}: {
  initialView: View;
  m: Message;
  tolerant: boolean;
  fill: (message: Message) => void;
  favorite?: (message: Message) => void;
  tell: (text: string) => void;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<View>(initialView);
  const text = displayPayload(m, view);
  const formatted = view === "Text" || view === "GBK" ? formatPayload(text, tolerant) : undefined;
  return (
    <div className="detail">
      <div className="detail-actions" role="group" aria-label={tr("消息操作")}>
        <select
          aria-label={tr("显示格式")}
          value={view}
          onChange={(e) => setView(e.target.value as View)}
        >
          {views.map((v) => <option key={v} value={v}>{viewLabel(v)}</option>)}
        </select>
        <CopyButton label={tr("复制内容")} text={text} tell={tell} />
        <CopyButton label={tr("复制 Topic")} text={m.topic} tell={tell} />
        <CopyButton label={tr("复制全部")} text={`${m.topic}\n${text}`} tell={tell} />
        <button type="button" onClick={() => fill(m)}>
          <ClipboardPaste /> {tr("填入发布区")}
        </button>
        {favorite && (
          <button onClick={() => favorite(m)}>
            <Star /> {tr("收藏")}
          </button>
        )}
      </div>
      {formatted?.warning && /[\[{]/.test(text) && (
        <small>{formatted.warning}</small>
      )}
      <pre>
        {!formatted
          ? text
          : formatted.body
              .split(
                /("(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?)/g,
              )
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
                  {p}
                </span>
              ))}
      </pre>
    </div>
  );
}
