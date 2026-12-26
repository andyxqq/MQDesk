import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { tr } from "./i18n";
import type { Message } from "./desktop";
import { messageSize, type View } from "./payload";
import { MessageDetail } from "./MessageList";
import type { MessageSearch } from "./useMessageSearch";

const widthKey = "mqdesk.detailWidth";
const modeKey = "mqdesk.sideDetail";

export function useSideDetail(connection: string) {
  const main = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(0);
  const [mode, setMode] = useState(() => localStorage.getItem(modeKey));
  const enabled = mode === null ? available >= 1100 : mode === "1";
  const [preferred, setPreferred] = useState(
    () => Number(localStorage.getItem(widthKey)) || 380,
  );
  const [selected, select] = useState<Message>();
  useLayoutEffect(() => {
    select(undefined);
  }, [connection]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setAvailable(entry.contentRect.width),
    );
    observer.observe(main.current!);
    return () => observer.disconnect();
  }, []);
  const overlay = available < 970;
  const clamp = (width: number) =>
    Math.max(300, Math.min(width, available - 660));
  function resize(width: number) {
    const next = clamp(Math.round(width));
    setPreferred(next);
    localStorage.setItem(widthKey, String(next));
  }
  function toggle() {
    localStorage.setItem(modeKey, enabled ? "0" : "1");
    setMode(enabled ? "0" : "1");
    select(undefined);
  }
  return {
    main,
    available,
    enabled,
    selected,
    select,
    toggle,
    overlay,
    width: clamp(preferred),
    maxWidth: Math.max(300, available - 660),
    resize,
  };
}

export function SideDetail({
  panel,
  archive,
  logs,
  visible,
  matcher,
  receiveView,
  tolerant,
  fill,
  favorite,
  tell,
}: {
  panel: ReturnType<typeof useSideDetail>;
  archive?: boolean;
  logs: Message[];
  visible: Message[];
  matcher: MessageSearch;
  receiveView: View;
  tolerant: boolean;
  fill: (message: Message) => void;
  favorite?: (message: Message) => void;
  tell: (text: string) => void;
}) {
  const { selected: m, width, resize, overlay, toggle } = panel;
  const drag = useRef(0);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (overlay && m) close.current?.focus();
  }, [overlay, m]);
  useEffect(() => {
    if (overlay && !m) return;
    function escape(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.isComposing ||
        event.repeat ||
        event.defaultPrevented ||
        document.querySelector(
          "dialog[open], :popover-open, .subscription-menu, .template-menu, .cm-tooltip-autocomplete",
        )
      )
        return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [toggle, overlay, m]);
  if (overlay && !m) return null;
  const hidden = !archive && m && !visible.some((row) => row.id === m.id);
  const view = m?.sent ? (m.binary ? "Hex" : "Text") : receiveView;
  return (
    <>
      {!overlay && (
        <div
          className="detail-divider"
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={tr("调整详情宽度")}
          aria-valuenow={width}
          aria-valuemin={300}
          aria-valuemax={panel.maxWidth}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            drag.current = width + event.clientX;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              resize(drag.current - event.clientX);
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            resize(width + (event.key === "ArrowLeft" ? 20 : -20));
          }}
        />
      )}
      <section
        className={`panel side-detail${overlay ? " overlay" : ""}`}
        aria-label={tr("消息详情")}
      >
        <header>
          <strong>{tr("消息详情")}</strong>
          <button
            ref={close}
            className="icon"
            title={tr("关闭详情")}
            aria-label={tr("关闭详情")}
            onClick={toggle}
          >
            <X />
          </button>
        </header>
        {!m ? (
          <p className="empty">{tr("选择一条消息查看详情")}</p>
        ) : (
          <div className="detail-scroll" key={m.id}>
            {hidden && (
              <p role="status">
                {logs.some((row) => row.id === m.id)
                  ? tr("已被筛选隐藏，显示快照")
                  : tr("已从实时缓存淘汰，显示快照")}
              </p>
            )}
            <strong dir="ltr">{m.topic}</strong>
            <div className="detail-meta">
              <span className={m.sent ? "tx" : "rx"}>
                {m.sent ? tr("发送") : tr("接收")}
              </span>
              <time>{m.stamp}</time>
              <span>QoS {m.qos}</span>
              <span>Retain {String(m.retain)}</span>
              <span>{messageSize(m)} B</span>
            </div>
            <MessageDetail
              key={view}
              m={m}
              initialView={view}
              matcher={matcher}
              tolerant={tolerant}
              fill={fill}
              favorite={favorite}
              tell={tell}
            />
          </div>
        )}
      </section>
    </>
  );
}
