import { useState, useRef, useMemo, useLayoutEffect } from "react";

import {
  appendLiveMessages,
  views,
  type View,
  countMessages,
  limitWorkspace,
  liveMessageLimit,
} from "./payload";
import { readMessages, formatStamp } from "./archive";

import { fieldMatcher, type MessageFilters } from "./messageFilter";
import type { MessageAction } from "./MessageActions";
import { useMessageSearch } from "./useMessageSearch";

import { type Message } from "./desktop";

import { MessageStatsStore } from "./messageStats";

import { receiveViewKey, seed, logLimit, matches, replayRate, Connection } from "./workspace";

type Props = {
  connections: Connection[];
  actualSubMap: Map<string, string>;
  c: Connection;
  activeIdRef: React.RefObject<string>;
  setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
};

export function useMessageStream({
  connections,
  actualSubMap,
  c,
  activeIdRef,
  setConnections,
}: Props) {
  const [receiveView, setReceiveView] = useState<View>(
    () => views.find((v) => v === localStorage.getItem(receiveViewKey)) ?? "Text",
  );
  const archiveAction = useRef<((action: MessageAction) => void) | null>(null);
  const [conditions, setConditions] = useState<MessageFilters>({});
  const [filter, filterBy] = useState("");
  const [query, search] = useState("");
  const [exclude, setExclude] = useState("");
  const [excludeOpen, setExcludeOpen] = useState(false);
  const [regex, setRegex] = useState(false);
  const [matchCase, setMatchCase] = useState(false);
  const [direction, show] = useState("全部");
  const [expanded, setExpanded] = useState(
    () => new Set<string>(seed.slice(-1).map((message) => message.id)),
  );
  const [snapshot, setSnapshot] = useState<{
    id: string;
    mode: "manual" | "auto";
    logs: Message[];
  } | null>(null);
  const frozen = snapshot?.id === c.id ? snapshot : null;
  const paused = frozen?.mode ?? (false as const);
  const listLogs = frozen?.logs ?? c.logs;
  const frozenRows = useRef<ReadonlySet<Message> | undefined>(undefined);
  function pause(mode: false | "manual" | "auto") {
    frozenRows.current = mode ? new Set(listLogs) : undefined;
    // Live appends replace the array, so the paused list can retain its original rows.
    setSnapshot(mode ? { id: c.id, mode, logs: listLogs } : null);
  }
  const [statsStore] = useState(() => {
    const store = new MessageStatsStore();
    for (const item of connections) {
      store.restoreMessages(item.id, item.logs);
      if (item.online) store.setOnline(item.id);
    }
    return store;
  });
  // Only the selected profile can have an outstanding restore. Each request
  // owns a distinct token, including when switching A → B → A.
  const pending = useRef<{ id: string; controller: AbortController } | null>(null);
  function cancelRestore(id: string) {
    if (pending.current?.id !== id) return;
    const { controller } = pending.current;
    pending.current = null;
    controller.abort();
    setConnections((prev) =>
      prev.map((item) => (item.id === id ? { ...item, restore: "unloaded" } : item)),
    );
  }
  async function restore() {
    const id = c.id;
    const request = { id, controller: new AbortController() };
    pending.current = request;
    setConnections((prev) =>
      prev.map((item) => (item.id === id ? { ...item, restore: "loading" } : item)),
    );
    try {
      const rows = await readMessages(id, {
        live: true,
        startup: true,
        direction: "all",
        topic: "",
        from: 0,
        to: 0,
        before: 0,
        limit: liveMessageLimit,
      }, undefined, request.controller.signal);
      if (pending.current !== request) return;
      const history = appendLiveMessages(
        [],
        rows.reverse().map(({ id, ...message }) => ({
          ...message,
          id: `archive-${id}`,
          stamp: formatStamp(new Date(message.timestamp)),
        })),
      );
      statsStore.restoreMessages(id, history);
      const retained = frozenRows.current;
      setConnections((prev) =>
        limitWorkspace(
          prev.map((item): Connection =>
            item.id === id
              ? {
                  ...item,
                  restore: "ready",
                  logs: appendLiveMessages(history, item.logs),
                  totals: countMessages(history, item.totals),
                }
              : item,
          ),
          id,
          undefined,
          retained,
        ),
      );
    } catch {
      if (pending.current !== request) return;
      setConnections((prev) =>
        prev.map((item) => (item.id === id ? { ...item, restore: "failed" } : item)),
      );
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }
  useLayoutEffect(() => {
    if (!c.real) return;
    if (c.restore === "unloaded" || c.restore === "loading") void restore();
    return () => cancelRestore(c.id);
  }, [c.id, c.real]);

  const actualFilter = actualSubMap.get(filter);
  function toggleMessage(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      if (next.size <= logLimit) return next;
      return new Set(listLogs.filter((m) => next.has(m.id)).map((m) => m.id));
    });
  }
  function clearMessageFilters() {
    setConditions({});
    filterBy("");
    search("");
    show("全部");
    setExclude("");
    setExcludeOpen(false);
    setMatchCase(false);
    setRegex(false);
  }
  const {
    search: matcher,
    revision,
    badQuery,
    badExclude,
    searching,
    timedOut,
  } = useMessageSearch({ query, exclude, matchCase, regex }, receiveView, c.id, listLogs);
  const { only, hidden, fieldFilter } = conditions;
  const checkField = useMemo(() => fieldFilter && fieldMatcher(fieldFilter), [fieldFilter]);
  const scope = useMemo(
    () => (m: Message) =>
      (only ? only === m.topic : !hidden?.includes(m.topic) && (!filter || (!!actualFilter && matches(actualFilter, m.topic)))) &&
      (direction === "全部" || m.sent === (direction === "发送")) &&
      (!checkField || checkField(m)),
    [filter, actualFilter, direction, only, hidden, checkField],
  );
  const messageFilter = !!only || !!hidden?.length || !!checkField || !!filter || direction !== "全部" || !!query || !!exclude;
  const visible = useMemo(
    () =>
      messageFilter || matcher.asyncSearch
        ? listLogs.filter((m) => scope(m) && matcher.matches(m))
        : listLogs,
    [listLogs, messageFilter, scope, matcher, revision],
  );
  const [pendingMessages, setPendingMessages] = useState(0);
  // Count the complete incoming batch before retention trims it.
  const pausedView = useRef<{ id: string; scope: typeof scope; matcher: typeof matcher } | null>(
    null,
  );
  useLayoutEffect(() => {
    pausedView.current = paused ? { id: c.id, scope, matcher } : null;
    setPendingMessages(0);
  }, [c.id, paused, scope, matcher]);
  function appendTo(id: string, items: Message[]) {
    if (!items.length) return;
    statsStore.recordMessages(id, items);
    const view = pausedView.current;
    if (view?.id === id) {
      const scoped = items.filter(view.scope);
      const add = (added: number) => {
        if (added && pausedView.current === view) setPendingMessages((count) => count + added);
      };
      if (view.matcher.asyncSearch) view.matcher.scan(scoped, add);
      else add(scoped.filter(view.matcher.matches).length);
    }
    const received =
      id !== activeIdRef.current
        ? items.reduce((count, message) => count + (message.sent ? 0 : 1), 0)
        : 0;
    const active = activeIdRef.current;
    const retained = frozenRows.current;
    setConnections((prev) =>
      limitWorkspace(
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                logs: replayRate
                  ? item.logs.concat(items).slice(-logLimit)
                  : appendLiveMessages(item.logs, items),
                totals: countMessages(items, item.totals),
                unread: received ? Math.min(1000, item.unread + received) : item.unread,
              }
            : item,
        ),
        active,
        undefined,
        retained,
      ),
    );
  }
  function clearStream(id: string) {
    cancelRestore(id);
    statsStore.resetTraffic(id);
    setConnections((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, restore: "ready", logs: [], totals: countMessages([]), unread: 0 }
          : item,
      ),
    );
    if (id === activeIdRef.current) {
      pausedView.current = null;
      setPendingMessages(0);
      setExpanded(new Set());
      pause(false);
    }
  }

  return {
    archiveAction, conditions, setConditions,
    clearMessageFilters,
    cancelRestore,
    restore,
    setExpanded,
    pause,
    statsStore,
    clearStream,
    filter,
    actualFilter,
    appendTo,
    query,
    listLogs,
    visible,
    expanded,
    search,
    paused,
    matcher,
    receiveView,
    filterBy,
    direction,
    show,
    messageFilter,
    matchCase,
    regex,
    setReceiveView,
    badQuery,
    setMatchCase,
    setRegex,
    excludeOpen,
    exclude,
    setExcludeOpen,
    badExclude,
    timedOut,
    setExclude,
    searching,
    toggleMessage,
    pendingMessages,
  };
}
