import { useRef } from "react";
import {
  PanelRight,
  Power,
  Radio,
  ArrowDown,
  Search,
  ListFilter,
  FilterX,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Trash2,
  X,
  Ellipsis,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { ConnectionLog } from "./ConnectionLog";
import { FailureSummary } from "./FailureSummary";
import { redact } from "./connectionFailure";
import { views, viewLabel, type View } from "./payload";

import { MessageFilterChips } from "./MessageFilterChips";
import { MessageArchive } from "./MessageArchive";
import { FilterPresets } from "./FilterPresets";

import { useSideDetail } from "./SideDetail";
import { MessageList } from "./MessageList";

import { type ProfileSubscription as Sub } from "./profileTransfer";

import { retryMQTT, type Message } from "./desktop";

import { EmptyState } from "./EmptyState";

import { shortcutHint } from "./shortcuts";

import { tr } from "./i18n";
import { matches, Connection } from "./workspace";

import type { useMessageStream } from "./useMessageStream";
import type { useConnections } from "./useConnections";
import type { useDrafts } from "./useDrafts";
import type { useSubscriptions } from "./useSubscriptions";
type Props = {
  messagePage: "live" | "archive" | "events";
  focusMode: boolean;
  onToggleFocusMode: (origin?: HTMLElement | null) => void;
  side: ReturnType<typeof useSideDetail>;
  onArchiveClear: () => void;
  setMessagePage: (page: "live" | "archive" | "events") => void;
  isMessagePage: boolean;
  c: Connection;
  subscriptionWrites: React.RefObject<Set<string>>;
  dialog: (name: string) => void;
  tell: (message: string) => void;
  fillFromMessage: (message: Message) => void;
  tolerant: boolean;
  copyAddress: (value: string) => Promise<void>;
  liveSearchRef: React.RefObject<HTMLInputElement | null>;
  macPlatform: boolean;
  actualSubMap: Map<string, string>;
  density: string;
  readingPosition: React.RefObject<{ id: string; offset: number } | null>;
  actualSubs: Sub[];
  favoriteFromMessage: (message: Message) => void;
  stream: ReturnType<typeof useMessageStream>;
  connectionActions: ReturnType<typeof useConnections>;
  drafts: ReturnType<typeof useDrafts>;
  subscriptions: ReturnType<typeof useSubscriptions>;
};

export function MessagePanel({
  messagePage,
  focusMode,
  onToggleFocusMode,
  side,
  onArchiveClear,
  setMessagePage,
  isMessagePage,
  c,
  subscriptionWrites,
  dialog,
  tell,
  fillFromMessage,
  tolerant,
  copyAddress,
  liveSearchRef,
  macPlatform,
  actualSubMap,
  density,
  readingPosition,
  actualSubs,
  favoriteFromMessage,
  stream,
  connectionActions,
  drafts,
  subscriptions,
}: Props) {
  const { t } = useTranslation();
  const {
    receiveView,
    direction,
    show,
    listLogs,
    visible,
    messageFilter,
    matchCase,
    regex,
    clearMessageFilters,
    setReceiveView,
    badQuery,
    query,
    search,
    setMatchCase,
    setRegex,
    excludeOpen,
    exclude,
    setExcludeOpen,
    filter,
    badExclude,
    timedOut,
    actualFilter,
    filterBy,
    setExclude,
    paused,
    pause,
    matcher,
    searching,
    expanded,
    toggleMessage,
    pendingMessages,
  } = stream;
  const { stop, sessions, start } = connectionActions;
  const { patch } = drafts;
  const { retrySubscriptions, edit } = subscriptions;
  const sideMode = side.enabled && !focusMode;
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  return (
    <section className="panel message-panel">
      <nav className="message-pages">
        {(["live", "archive", "events"] as const).map((page) => (
          <button
            key={page}
            aria-pressed={messagePage === page}
            onClick={() => setMessagePage(page)}
          >
            {page === "live"
              ? t("ui.messageHistory")
              : page === "archive"
                ? t("ui.history")
                : t("connectionLog")}
          </button>
        ))}
        {isMessagePage && !focusMode && (
          <button
            className="mode-toggle"
            title={side.enabled ? tr("行内展开") : tr("右侧详情")}
            aria-label={side.enabled ? tr("行内展开") : tr("右侧详情")}
            onClick={side.toggle}
          >
            <PanelRight />
            <span>{side.enabled ? tr("行内展开") : tr("右侧详情")}</span>
          </button>
        )}
      </nav>
      {c.failure && !c.failureHidden && (
        <FailureSummary
          key={c.id}
          failure={c.failure}
          name={redact(c.name, c.password, c.path)}
          connecting={c.mqttState === "connecting" || subscriptionWrites.current.has(c.id)}
          edit={() => dialog("连接设置")}
          logs={() => {
            setMessagePage("events");
            patch({ failureHidden: true });
          }}
          stop={() => stop(c, tr("取消重连"))}
          retry={() => {
            if (subscriptionWrites.current.has(c.id)) return;
            const session = sessions.current.get(c.id);
            if (c.failure?.attempt && session) {
              void retryMQTT(session.id, c.failure.attempt).catch(() => tell(tr("重试失败")));
            } else if (session && c.online && c.failure?.topics) {
              void retrySubscriptions(session);
            } else if (!session) start(c);
          }}
        />
      )}
      {messagePage === "archive" ? (
        <MessageArchive
          actionRef={stream.archiveAction}
          focusMode={focusMode}
          onToggleFocusMode={onToggleFocusMode}
          macPlatform={macPlatform}
          key={c.id}
          profileId={c.id}
          name={c.name}
          maximize={() => side.setExpanded(true)}
          sideMode={sideMode}
          selectedId={side.selected?.id}
          select={side.select}
          onClear={onArchiveClear}
          fill={fillFromMessage}
          real={c.real}
          logs={c.logs}
          defaultView={receiveView}
          tolerant={tolerant}
          tell={tell}
        />
      ) : messagePage === "events" ? (
        <ConnectionLog
          key={c.id}
          entries={c.events}
          copy={copyAddress}
          clear={() => patch({ events: [] })}
        />
      ) : (
        <section className="log">
          <header>
            <div className="stream-summary">
              <div className="tabs">
                {["全部", "接收", "发送"].map((name) => (
                  <button
                    aria-pressed={direction === name}
                    className={direction === name ? "picked" : ""}
                    key={name}
                    onClick={() => show(name)}
                  >
                    {tr(name)}
                  </button>
                ))}
              </div>
              <span
                className="match-count"
                title={tr("匹配 {{shown}} / 共 {{total}} 条", {
                  shown: visible.length,
                  total: listLogs.length,
                })}
              >
                <span>
                  {tr("匹配 {{shown}} / 共 {{total}} 条", {
                    shown: visible.length,
                    total: listLogs.length,
                  })}
                </span>
                <span>
                  {visible.length} / {listLogs.length}
                </span>
              </span>
              {(messageFilter || matchCase || regex) && (
                <button
                  className="icon clear-filters"
                  title={tr("清除全部筛选")}
                  aria-label={tr("清除全部筛选")}
                  onClick={clearMessageFilters}
                >
                  <FilterX />
                </button>
              )}
            </div>
            <div className="grow" />
            <select
              aria-label={t("receiveEncoding")}
              title={t("receiveEncoding")}
              value={receiveView}
              onChange={(e) => setReceiveView(e.target.value as View)}
            >
              {views.map((v) => (
                <option key={v} value={v}>
                  {viewLabel(v)}
                </option>
              ))}
            </select>
            <div className="search message-search">
              <Search />
              <input
                ref={liveSearchRef}
                type="search"
                placeholder={tr("搜索主题或消息")}
                title={shortcutHint("search", macPlatform)}
                aria-invalid={badQuery}
                value={query}
                onChange={(e) => search(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && query && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.stopPropagation();
                    search("");
                  }
                }}
              />
              <button
                className={matchCase ? "icon active" : "icon"}
                title={tr("区分大小写")}
                aria-label={tr("区分大小写")}
                aria-pressed={matchCase}
                onClick={() => setMatchCase(!matchCase)}
              >
                Aa
              </button>
              <button
                className={regex ? "icon active" : "icon"}
                title={tr("正则表达式")}
                aria-label={tr("正则表达式")}
                aria-pressed={regex}
                onClick={() => setRegex(!regex)}
              >
                .*
              </button>
            </div>
            <button
              className={excludeOpen || exclude ? "icon active" : "icon"}
              title={tr("内容排除")}
              aria-label={tr("内容排除")}
              aria-expanded={excludeOpen}
              onClick={() => setExcludeOpen(!excludeOpen)}
            >
              <ListFilter />
            </button>
            <FilterPresets
              key={c.id}
              id={c.id}
              subscriptions={actualSubMap}
              current={{ filter, direction, query, exclude, matchCase, regex, conditions: stream.conditions }}
              invalid={badQuery || badExclude || timedOut || (!!filter && !actualFilter)}
              apply={(preset) => {
                stream.setConditions(preset.conditions ?? {});
                filterBy(preset.filter);
                show(preset.direction);
                search(preset.query);
                setExclude(preset.exclude);
                setExcludeOpen(!!preset.exclude);
                setMatchCase(preset.matchCase);
                setRegex(preset.regex);
              }}
            />
            <div className="stream-controls">
              <button
                className="follow-toggle"
                data-paused={!!paused}
                title={paused ? tr("恢复跟随") : tr("暂停滚动")}
                aria-label={paused ? tr("恢复跟随") : tr("暂停滚动")}
                onClick={() => pause(paused ? false : "manual")}
              >
                {paused ? <Play /> : <Pause />}
                <span>{paused ? tr("已暂停") : tr("跟随中")}</span>
              </button>
              <button
                ref={moreButtonRef}
                className="icon"
                title={tr("更多消息操作")}
                aria-label={tr("更多消息操作")}
                popoverTarget="message-actions"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const menu = document.getElementById("message-actions")!;
                  menu.style.right = window.innerWidth - rect.right + "px";
                  menu.style.top = rect.bottom + 4 + "px";
                }}
              >
                <Ellipsis />
              </button>
              <div id="message-actions" popover="auto" className="create-menu">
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
                <hr className="menu-divider" />
                <button
                  className="danger-item"
                  onClick={(event) => {
                    event.currentTarget.parentElement!.hidePopover();
                    dialog("清空记录");
                  }}
                >
                  <Trash2 /> {t("ui.clearRecords")}
                </button>
              </div>
            </div>
          </header>
          <div className="message-filters">
            <MessageFilterChips filters={stream.conditions} update={stream.setConditions} />
            {filter && !stream.conditions.only && (
              <button className="chip" onClick={() => filterBy("")}>
                <span>{actualFilter ?? filter}</span>
                <X />
              </button>
            )}
            {excludeOpen ? (
              <label className="search">
                <input
                  autoFocus
                  type="search"
                  aria-invalid={badExclude}
                  aria-label={tr("内容排除")}
                  placeholder={tr("隐藏正文包含该内容的消息")}
                  value={exclude}
                  onChange={(e) => setExclude(e.target.value)}
                />
              </label>
            ) : (
              exclude && (
                <button className="chip" title={exclude} onClick={() => setExclude("")}>
                  <span>
                    {tr("内容排除")} · {exclude}
                  </span>
                  <X />
                </button>
              )
            )}
            {badQuery && <span role="alert">{tr("搜索正则表达式无效")}</span>}
            {badExclude && <span role="alert">{tr("排除正则表达式无效")}</span>}
            {timedOut && <span role="alert">{tr("正则搜索已中止，请修改表达式")}</span>}
          </div>
          <div className="gridrow headings">
            <span>{t("ui.time")}</span>
            <span>{t("ui.direction")}</span>
            <span>{tr("主题 / 消息内容")}</span>
            <span>QoS</span>
            <span>{t("ui.size")}</span>
            <span />
          </div>
          <MessageList
            profileId={c.id}
            focusMode={focusMode}
            getScrollAnchor={stream.getScrollAnchor}
            setScrollAnchor={stream.setScrollAnchor}
            density={density}
            readingPosition={readingPosition}
            maximize={() => side.setExpanded(true)}
            sideMode={sideMode}
            selectedId={side.selected?.id}
            select={side.select}
            messages={visible}
            matcher={matcher}
            clearFilters={clearMessageFilters}
            receiveView={receiveView}
            searchStatus={searching ? tr("正在搜索…") : timedOut ? "" : undefined}
            hasLogs={listLogs.length > 0}
            emptyState={
              !c.online ? (
                <EmptyState icon={Power} title={tr("未连接")}>
                  {tr("连接后可查看实时消息")}
                </EmptyState>
              ) : !c.subscriptions.length ? (
                <EmptyState icon={Radio} title={tr("暂无订阅")}>
                  <button
                    className="link"
                    onClick={() => {
                      edit(-1);
                      dialog("添加订阅");
                    }}
                  >
                    {tr("订阅主题")}
                  </button>
                </EmptyState>
              ) : (
                <EmptyState title={tr("等待消息")}>{tr("收到或发送的消息将在这里显示")}</EmptyState>
              )
            }
            paused={paused}
            pause={pause}
            tolerant={tolerant}
            expanded={expanded}
            toggleMessage={toggleMessage}
            colorFor={(topic) =>
              actualSubs.find((s) => matches(s.topic, topic))?.color || "#8c98ac"
            }
            fill={fillFromMessage}
            favorite={favoriteFromMessage}
            tell={tell}
          />
          {paused && pendingMessages > 0 && (
            <button className="btn primary new-messages" onClick={() => pause(false)}>
              <ArrowDown /> {tr("{{count}} 条新消息", { count: pendingMessages })}
            </button>
          )}
        </section>
      )}
    </section>
  );
}
