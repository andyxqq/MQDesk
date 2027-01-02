import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  X,
  Maximize2,
  Minimize2,
  ClipboardPaste,
  Star,
  PanelRight,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { tr } from "./i18n";
import type { Message } from "./desktop";
import { messageSize, type View } from "./payload";
import { CopyButton } from "./CopyButton";
import { FieldSource, useMessageMenu } from "./MessageActions";
import { PayloadInspector } from "./PayloadInspector";
import { EmptyState } from "./EmptyState";
import type { MessageSearch } from "./useMessageSearch";

const widthKey = "mqdesk.detailWidth";
const modeKey = "mqdesk.sideDetail";

export function useSideDetail(connection: string) {
  const main = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(0);
  const [enabled, setEnabled] = useState(
    () => localStorage.getItem(modeKey) !== "0",
  );
  const [preferred, setPreferred] = useState(
    () => Number(localStorage.getItem(widthKey)) || 380,
  );
  const [selected, select] = useState<Message>();
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    if (!selected) setExpanded(false);
  }, [selected]);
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
  // Reserve space for the list toolbar and the divider in split mode.
  const maxWidth = available - 680;
  const overlay = maxWidth < 300;
  const clamp = (width: number) => Math.max(300, Math.min(width, maxWidth));
  function resize(width: number) {
    const next = clamp(Math.round(width));
    setPreferred(next);
    localStorage.setItem(widthKey, String(next));
  }
  function toggle() {
    localStorage.setItem(modeKey, enabled ? "0" : "1");
    setEnabled(!enabled);
    select(undefined);
  }
  return {
    main,
    expanded,
    setExpanded,
    available,
    enabled,
    selected,
    select,
    toggle,
    overlay,
    width: clamp(preferred),
    maxWidth: Math.max(300, maxWidth),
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
  const menu = useMessageMenu();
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
      if (panel.expanded) panel.setExpanded(false);
      else toggle();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [toggle, overlay, m, panel.expanded, panel.setExpanded]);
  if (overlay && !m) return null;
  const evicted = !archive && m && !logs.some((row) => row.id === m.id);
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
        tabIndex={m ? 0 : undefined}
        {...(m && menu(m, (message) => {
          panel.setExpanded(false);
          fill(message);
        }, !!archive))}
        className={`panel side-detail${overlay ? " overlay" : ""}${panel.expanded ? " enlarged" : ""}`}
        aria-label={tr("消息详情")}
      >
        <header>
          <strong className="grow">{tr("消息详情")}</strong>
          {m && (
            <button
              className="icon"
              title={panel.expanded ? tr("还原详情") : tr("放大详情")}
              onClick={() => panel.setExpanded(!panel.expanded)}
            >
              {panel.expanded ? <Minimize2 /> : <Maximize2 />}
            </button>
          )}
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
          <EmptyState icon={PanelRight} title={tr("选择一条消息查看详情")}>
            <span>{tr("双击消息可放大详情")}</span>
          </EmptyState>
        ) : (
          <>
            <div className="inspect-summary">
              {(evicted || hidden) && (
                <p role="status">
                  {evicted
                    ? tr("已从实时缓存淘汰，显示快照")
                    : tr("已被筛选隐藏，显示快照")}
                </p>
              )}
              <div className="detail-meta">
                <span className={m.sent ? "tx" : "rx"}>
                  {m.sent ? <ArrowUpRight /> : <ArrowDownLeft />}
                  {m.sent ? tr("发送") : tr("接收")}
                </span>
                <time>{m.stamp}</time>
              </div>
              <div className="inspect-topic">
                <strong dir="ltr">{m.topic}</strong>
                <CopyButton
                  key={m.id}
                  label={tr("复制 Topic")}
                  text={m.topic}
                  tell={tell}
                />
              </div>
              <div className="detail-meta">
                <span>QoS {m.qos}</span>
                <span>{messageSize(m)} B</span>
                <span className={m.retain ? "retain-flag" : ""}>
                  Retain {m.retain ? "On" : "Off"}
                </span>
              </div>
            </div>
            <FieldSource.Provider value={{ message: m, archive: !!archive, tolerant }}>
              <PayloadInspector
                key={m.id + ":" + view}
                m={m}
                initialView={view}
                matcher={matcher}
                tolerant={tolerant}
                tell={tell}
              />
            </FieldSource.Provider>
            <footer>
              {favorite && (
                <button onClick={() => favorite(m)}>
                  <Star />
                  {tr("收藏")}
                </button>
              )}
              <button
                className="btn primary"
                onClick={() => {
                  panel.setExpanded(false);
                  fill(m);
                }}
              >
                <ClipboardPaste />
                {tr("填入发布区")}
              </button>
            </footer>
          </>
        )}
      </section>
    </>
  );
}
