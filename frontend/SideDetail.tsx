import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
import type { ComparisonSource } from "./messageComparison";
import { messageSize, type View } from "./payload";
import { CopyButton } from "./CopyButton";
import { FieldSource, useMessageMenu } from "./MessageActions";
import { PayloadInspector } from "./PayloadInspector";
import { EmptyState } from "./EmptyState";
import type { MessageSearch } from "./useMessageSearch";

import {
  deleteProfilePrefs,
  resolveDetailTab,
  resolveDetailWidth,
  resolveSideDetail,
  updateProfilePrefs,
  workspaceViewKey,
  type DetailRegularTab,
  type WorkspacePage,
  type WorkspaceView,
} from "./workspaceState";

const regularTabs = ["payload", "properties"] as const;
type DetailTab = typeof regularTabs[number] | "analysis";

function messageView(message: Message, receiveView: View): View {
  return message.sent ? (message.binary ? "Hex" : "Text") : receiveView;
}

export function useSideDetail(
  connection: string,
  page: WorkspacePage = "live",
  view: WorkspaceView = "list",
  persist = true,
) {
  const main = useRef<HTMLElement>(null);
  const slotKey = `${connection}:${workspaceViewKey(page, view)}`;
  const selectedBySlot = useRef(new Map<string, Message | undefined>());
  const [available, setAvailable] = useState(0);
  const [enabled, setEnabled] = useState(() => resolveSideDetail(connection));
  const [preferred, setPreferred] = useState(() => resolveDetailWidth(connection));
  const [detailTab, setDetailTabState] = useState<DetailRegularTab>(() => resolveDetailTab(connection));
  const [selected, setSelected] = useState<Message>();
  const [expanded, setExpanded] = useState(false);
  const loadedConnection = useRef(connection);
  const loadedSlot = useRef(slotKey);

  useLayoutEffect(() => {
    if (loadedConnection.current === connection) return;
    loadedConnection.current = connection;
    setEnabled(resolveSideDetail(connection));
    setPreferred(resolveDetailWidth(connection));
    setDetailTabState(resolveDetailTab(connection));
  }, [connection]);

  useLayoutEffect(() => {
    if (loadedSlot.current === slotKey) return;
    loadedSlot.current = slotKey;
    setSelected(selectedBySlot.current.get(slotKey));
    setExpanded(false);
  }, [slotKey]);

  function select(message: Message | undefined) {
    if (message) selectedBySlot.current.set(slotKey, message);
    else selectedBySlot.current.delete(slotKey);
    setSelected(message);
  }

  function clearConnection(profileId: string) {
    const prefix = `${profileId}:`;
    for (const key of selectedBySlot.current.keys()) {
      if (key.startsWith(prefix)) selectedBySlot.current.delete(key);
    }
    if (profileId === connection) {
      setSelected(undefined);
      setExpanded(false);
    }
    deleteProfilePrefs(profileId);
  }

  useLayoutEffect(() => {
    if (!selected) setExpanded(false);
  }, [selected]);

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
    updateProfilePrefs(connection, { detailWidth: next }, persist);
  }
  function toggle() {
    const next = !enabled;
    updateProfilePrefs(connection, { sideDetail: next }, persist);
    setEnabled(next);
    select(undefined);
  }
  function setDetailTab(tab: DetailRegularTab) {
    setDetailTabState(tab);
    updateProfilePrefs(connection, { detailTab: tab }, persist);
  }
  return {
    main,
    expanded,
    setExpanded,
    available,
    enabled,
    selected,
    select,
    clearConnection,
    detailTab,
    setDetailTab,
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
  analysis,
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
  analysis?: {
    request: ComparisonSource;
    title: string;
    content: ReactNode;
    close: () => void;
    background?: boolean;
    onBackgroundChange?: (background: boolean) => void;
  };
}) {
  const menu = useMessageMenu();
  const { selected, width, resize, overlay, toggle } = panel;
  const drag = useRef(0);
  const close = useRef<HTMLButtonElement>(null);
  const tabId = useId();
  const tabs = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const regular = panel.detailTab;
  const setRegular = panel.setDetailTab;
  const [localBackground, setLocalBackground] = useState<ComparisonSource>();
  const request = analysis?.request;
  const isBackground = analysis?.onBackgroundChange
    ? !!analysis.background
    : request === localBackground;
  const setBackground = (bg: boolean) => {
    if (analysis?.onBackgroundChange) analysis.onBackgroundChange(bg);
    else setLocalBackground(bg ? request : undefined);
  };
  const m = request?.message ?? selected;
  const archived = request?.archive ?? !!archive;
  const active = request && !isBackground ? "analysis" : regular;
  const hasContent = !!m;
  const lastRequest = useRef<ComparisonSource | undefined>(undefined);

  function choose(tab: DetailTab) {
    setBackground(tab !== "analysis");
    if (tab !== "analysis") setRegular(tab);
  }
  function closeAnalysis() {
    analysis?.close();
    if (!selected) panel.setExpanded(false);
    if (selected) tabs.current?.querySelector<HTMLElement>(`[data-tab=${regular}]`)?.focus();
    else if (returnFocus.current?.isConnected) returnFocus.current.focus();
    else close.current?.focus();
  }
  function closePanel() {
    analysis?.close();
    if (panel.enabled) toggle();
    else panel.setExpanded(false);
  }
  useLayoutEffect(() => {
    const previous = lastRequest.current;
    lastRequest.current = request;
    if (request && request !== previous) {
      if (!isBackground) {
        returnFocus.current = document.activeElement as HTMLElement | null;
        tabs.current?.querySelector<HTMLElement>("[data-tab=analysis]")?.focus();
      }
    } else if (!request && !analysis?.onBackgroundChange) {
      setLocalBackground(undefined);
    }
  }, [request]);
  useEffect(() => {
    if (overlay && selected && !request) close.current?.focus();
  }, [overlay, selected]);
  useEffect(() => {
    if (overlay && !hasContent) return;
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
      else if (analysis) closeAnalysis();
      else closePanel();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });
  if (overlay && !hasContent) return null;
  const evicted = !archived && m && !logs.some((row) => row.id === m.id);
  const hidden = !archived && m && !visible.some((row) => row.id === m.id);
  const messageMenu = m && menu(m, (message) => {
    panel.setExpanded(false);
    fill(message);
  }, archived);
  // Keep the selected row's editor mounted so closing comparison restores its view.
  const payloads = selected && selected.id !== m?.id ? [selected] : [];
  if (m && (active === "payload" || selected?.id === m.id)) payloads.push(m);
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
        {...messageMenu}
        onKeyDown={event => {
          messageMenu?.onKeyDown?.(event);
          if (analysis && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing && !event.repeat && !document.querySelector(":popover-open")) {
            event.preventDefault();
            closeAnalysis();
          }
        }}
        tabIndex={m ? 0 : undefined}
        className={`panel side-detail${overlay ? " overlay" : ""}${panel.expanded ? " enlarged" : ""}`}
        aria-label={tr("消息详情")}
      >
        <header>
          <strong className="grow">{tr("消息详情")}</strong>
          {hasContent && (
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
            onClick={closePanel}
          >
            <X />
          </button>
        </header>
        {hasContent && (
          <div className="detail-tab-bar">
            <div ref={tabs} role="tablist" aria-label={tr("消息详情")} onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
              const index = buttons.findIndex(button => button === event.target);
              if (index < 0) return;
              event.preventDefault();
              const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
                : (index + buttons.length + (event.key === "ArrowRight" ? 1 : -1)) % buttons.length;
              buttons[next].click();
              buttons[next].focus();
            }}>
              {([...regularTabs, ...(analysis ? ["analysis"] as const : [])]).map(tab => (
                <button key={tab} type="button" role="tab" data-tab={tab} id={`${tabId}-${tab}`}
                  aria-controls={`${tabId}-${tab}-panel`} aria-selected={active === tab}
                  tabIndex={active === tab ? 0 : -1}
                  onClick={() => choose(tab)}>
                  {tab === "payload" ? tr("正文") : tab === "properties" ? tr("属性") : analysis?.title}
                </button>
              ))}
            </div>
            {analysis && <button className="icon" title={tr("关闭对比")} aria-label={tr("关闭对比")} onClick={closeAnalysis}><X /></button>}
          </div>
        )}
        {!hasContent && (
          <EmptyState icon={PanelRight} title={tr("选择一条消息查看详情")}>
            <span>{tr("双击消息可放大详情")}</span>
          </EmptyState>
        )}
        {m && (
          <>
            <div className="inspect-summary" hidden={active === "analysis"}>
              {(evicted || hidden) && (
                <p role="status">
                  {evicted
                    ? tr("已从实时缓存淘汰，显示快照")
                    : tr("已被筛选隐藏，显示快照")}
                </p>
              )}
              <div className="inspect-topic">
                <strong dir="ltr">{m.topic}</strong>
                <CopyButton key={m.id} label={tr("复制 Topic")} text={m.topic} tell={tell} />
              </div>
            </div>
            <div className="detail-tab-panel" role="tabpanel" id={`${tabId}-payload-panel`} aria-labelledby={`${tabId}-payload`} hidden={active !== "payload"}>
              {payloads.map(message => {
                const view = messageView(message, receiveView);
                const displayed = message.id === m.id;
                return <div key={message.id + ":" + view} className="detail-tab-panel" hidden={!displayed}>
                  <FieldSource.Provider value={{ message, archive: displayed ? archived : !!archive, tolerant }}>
                    <PayloadInspector m={message} initialView={view} matcher={matcher} tolerant={tolerant} tell={tell} />
                  </FieldSource.Provider>
                </div>;
              })}
            </div>
            <div className="detail-tab-panel detail-properties" role="tabpanel" id={`${tabId}-properties-panel`} aria-labelledby={`${tabId}-properties`} hidden={active !== "properties"} tabIndex={0}>
              <MessageProperties message={m} />
            </div>
            <footer hidden={active === "analysis"}>
              {favorite && !archived && (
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
        {analysis && <div className="detail-tab-panel detail-analysis" role="tabpanel" id={`${tabId}-analysis-panel`} aria-labelledby={`${tabId}-analysis`} hidden={active !== "analysis"} tabIndex={0}>
          {analysis.content}
        </div>}
      </section>
    </>
  );
}

function MessageProperties({ message: m }: { message: Message }) {
  const properties = m.properties;
  const mqtt: [string, ReactNode][] = [
    [tr("载荷格式指示"), properties?.payloadFormat],
    [tr("消息过期时间（秒）"), properties?.messageExpiry],
    [tr("内容类型"), properties?.contentType],
    [tr("响应 Topic"), properties?.responseTopic],
    [tr("关联数据（Base64）"), properties?.correlationData],
    [tr("Topic 别名"), properties?.topicAlias],
    [tr("订阅标识符"), properties?.subscriptionIdentifier],
  ].filter(([, value]) => value !== undefined && value !== null) as [string, ReactNode][];
  if (properties?.user?.length) mqtt.push([tr("用户属性"), <pre>{properties.user.map(pair => JSON.stringify(pair)).join("\n")}</pre>]);
  function rows(items: [string, ReactNode][]) {
    return items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>);
  }
  return <>
    <dl>{rows([
      [tr("时间"), <time>{m.stamp}</time>],
      [tr("方向"), <span className={m.sent ? "tx" : "rx"}>{m.sent ? <ArrowUpRight /> : <ArrowDownLeft />}{m.sent ? tr("发送") : tr("接收")}</span>],
      ["Topic", <code>{m.topic}</code>],
      ["QoS", m.qos],
      ["Retain", m.retain ? "On" : "Off"],
      [tr("大小"), `${messageSize(m)} B`],
    ])}</dl>
    {mqtt.length > 0 && <><h3>{tr("MQTT 5 属性")}</h3><dl>{rows(mqtt)}</dl></>}
  </>;
}
