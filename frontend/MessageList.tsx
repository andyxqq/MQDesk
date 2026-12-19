import { useCallback, useLayoutEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Star,
} from "lucide-react";
import { formatPayload } from "./formatPayload";
import type { Message } from "./desktop";

const encoder = new TextEncoder();

export function MessageList({
  messages,
  hasLogs,
  paused,
  tolerant,
  expanded,
  toggleMessage,
  colorFor,
  favorite,
  tell,
}: {
  messages: Message[];
  hasLogs: boolean;
  paused: boolean;
  tolerant: boolean;
  expanded: ReadonlySet<string>;
  toggleMessage: (id: string) => void;
  colorFor: (topic: string) => string;
  favorite: (message: Message) => void;
  tell: (text: string) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const virtual = messages.length > 32;
  const virtualizer = useVirtualizer({
    count: messages.length,
    enabled: virtual,
    getScrollElement: () => list.current,
    getItemKey: useCallback((index: number) => messages[index].id, [messages]),
    estimateSize: () => 65,
    anchorTo: "end",
    overscan: 8,
  });
  const totalSize = virtualizer.getTotalSize();
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || paused) return;
    if (virtual) virtualizer.scrollToEnd();
    else el.scrollTop = el.scrollHeight;
  }, [messages, paused, virtual, virtualizer]);
  const rows = virtual
    ? virtualizer.getVirtualItems()
    : messages.map((_, index) => ({ index, start: 0 }));
  async function copy(text: string, confirmation: string) {
    try {
      await navigator.clipboard.writeText(text);
      tell(confirmation);
    } catch {
      tell("请选中文本手动复制");
    }
  }

  return (
    <div ref={list} className="messages" data-message-count={messages.length}>
      {!messages.length && (
        <div className="empty">
          {hasLogs ? "没有匹配的消息" : "暂无消息，发送一条指令试试"}
        </div>
      )}
      <div
        style={
          virtual ? { height: totalSize, position: "relative" } : undefined
        }
      >
        {rows.map(({ index, start }) => {
          const m = messages[index];
          const active = expanded.has(m.id);
          const formatted = active
            ? formatPayload(m.text, tolerant)
            : undefined;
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
                onClick={() => toggleMessage(m.id)}
              >
                <time>{m.stamp}</time>
                <span className={m.sent ? "tx" : "rx"}>
                  {m.sent ? <ArrowUpRight /> : <ArrowDownLeft />}
                  {m.sent ? "发送" : "接收"}
                </span>
                <div className="payload">
                  <strong title={m.topic}>
                    <i
                      style={{
                        background: colorFor(m.topic),
                      }}
                    />
                    {m.topic}
                  </strong>
                  {!active && <p>{m.text}</p>}
                </div>
                <span>{m.qos}</span>
                <span>{encoder.encode(m.text).length} B</span>
                {active ? <ChevronDown /> : <ChevronRight />}
              </button>
              {active && (
                <div className="detail">
                  <div
                    className="detail-actions"
                    role="group"
                    aria-label="消息操作"
                  >
                    <button onClick={() => copy(m.text, "已复制消息内容")}>
                      <Copy /> 复制内容
                    </button>
                    <button onClick={() => copy(m.topic, "已复制 Topic")}>
                      <Copy /> 复制 Topic
                    </button>
                    <button
                      onClick={() =>
                        copy(`${m.topic}\n${m.text}`, "已复制全部")
                      }
                    >
                      <Copy /> 复制全部
                    </button>
                    <button onClick={() => favorite(m)}>
                      <Star /> 收藏
                    </button>
                  </div>
                  {formatted?.warning && /[\[{]/.test(m.text) && (
                    <small>{formatted.warning}</small>
                  )}
                  <pre>
                    {(formatted?.body ?? m.text)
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
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
