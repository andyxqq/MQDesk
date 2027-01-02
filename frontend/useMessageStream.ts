import { useState, useRef, useMemo, useLayoutEffect, useEffect } from "react";

import {
  appendLiveMessages,
  type View,
  countMessages,
  limitWorkspace,
  liveMessageLimit,
} from "./payload";
import { readMessages, formatStamp } from "./archive";

import { fieldMatcher, type MessageFilters } from "./messageFilter";
import type { MessageAction } from "./MessageActions";
import { useMessageSearch, type MessageSearch } from "./useMessageSearch";

import { type Message } from "./desktop";

import { MessageStatsStore } from "./messageStats";

import { seed, logLimit, matches, replayRate, Connection } from "./workspace";
import {
  deleteProfilePrefs,
  resolveReceiveFormat,
  updateViewPrefs,
  type ScrollAnchor,
} from "./workspaceState";

type LiveFilters = {
  conditions: MessageFilters;
  filter: string;
  query: string;
  exclude: string;
  excludeOpen: boolean;
  regex: boolean;
  matchCase: boolean;
  direction: string;
};

const emptyLiveFilters: LiveFilters = {
  conditions: {},
  filter: "",
  query: "",
  exclude: "",
  excludeOpen: false,
  regex: false,
  matchCase: false,
  direction: "全部",
};

type PausedSnapshot = {
  mode: "manual" | "auto";
  logs: Message[];
};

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
  const [formatsByProfile, setFormatsByProfile] = useState<Record<string, View>>({});
  const receiveView: View = formatsByProfile[c.id] ?? resolveReceiveFormat(c.id, "live", "list");
  function setReceiveView(view: View) {
    setFormatsByProfile((prev) => ({ ...prev, [c.id]: view }));
    updateViewPrefs(c.id, "live", "list", { format: view });
  }

  const archiveAction = useRef<((action: MessageAction) => void) | null>(null);
  const [filtersByProfile, setFiltersByProfile] = useState<Record<string, LiveFilters>>({});
  const currentFilters = filtersByProfile[c.id] ?? emptyLiveFilters;
  const { conditions, filter, query, exclude, excludeOpen, regex, matchCase, direction } =
    currentFilters;

  function patchFilters(
    profileId: string,
    updater: (prev: LiveFilters) => Partial<LiveFilters>,
  ) {
    setFiltersByProfile((prev) => {
      const current = prev[profileId] ?? emptyLiveFilters;
      const patch = updater(current);
      return { ...prev, [profileId]: { ...current, ...patch } };
    });
  }

  const setConditions: React.Dispatch<React.SetStateAction<MessageFilters>> = (value) =>
    patchFilters(c.id, (prev) => ({
      conditions: typeof value === "function" ? value(prev.conditions) : value,
    }));
  const filterBy = (value: string) => patchFilters(c.id, () => ({ filter: value }));
  const search = (value: string) => patchFilters(c.id, () => ({ query: value }));
  const setExclude = (value: string) => patchFilters(c.id, () => ({ exclude: value }));
  const setExcludeOpen = (value: boolean) => patchFilters(c.id, () => ({ excludeOpen: value }));
  const setRegex = (value: boolean) => patchFilters(c.id, () => ({ regex: value }));
  const setMatchCase = (value: boolean) => patchFilters(c.id, () => ({ matchCase: value }));
  const show = (value: string) => patchFilters(c.id, () => ({ direction: value }));

  const [expandedByProfile, setExpandedByProfile] = useState<Record<string, Set<string>>>(() => {
    const initialId = connections[0]?.id;
    const initialExpanded = new Set<string>(seed.slice(-1).map((message) => message.id));
    return initialId && initialExpanded.size ? { [initialId]: initialExpanded } : {};
  });
  const expanded = useMemo(
    () => expandedByProfile[c.id] ?? new Set<string>(),
    [expandedByProfile, c.id],
  );
  const setExpanded: React.Dispatch<React.SetStateAction<Set<string>>> = (value) =>
    setExpandedByProfile((prev) => {
      const current = prev[c.id] ?? new Set<string>();
      const next = typeof value === "function" ? value(current) : value;
      return { ...prev, [c.id]: next };
    });

  const [snapshots, setSnapshots] = useState<Record<string, PausedSnapshot>>({});
  const frozen = snapshots[c.id] ?? null;
  const paused = frozen?.mode ?? (false as const);
  const listLogs = frozen?.logs ?? c.logs;
  const frozenRows = useRef<ReadonlySet<Message> | undefined>(undefined);
  // Keep scroll anchors per profile in memory (never persisted across restarts).
  const scrollAnchors = useRef(new Map<string, ScrollAnchor>());
  const [pendingByProfile, setPendingByProfile] = useState<Record<string, number>>({});
  const pendingMessages = pendingByProfile[c.id] ?? 0;

  // Keep frozenRows aligned with the currently active connection so limitWorkspace
  // protects only the active paused snapshot while background connections remain trimmable.
  useLayoutEffect(() => {
    frozenRows.current = frozen ? new Set(frozen.logs) : undefined;
  }, [c.id, frozen]);

  function getScrollAnchor(profileId = c.id): ScrollAnchor | null {
    return scrollAnchors.current.get(profileId) ?? null;
  }
  function setScrollAnchor(profileId: string, anchor: ScrollAnchor | null) {
    if (anchor) scrollAnchors.current.set(profileId, anchor);
    else scrollAnchors.current.delete(profileId);
  }

  function pause(mode: false | "manual" | "auto") {
    frozenRows.current = mode ? new Set(listLogs) : undefined;
    // Live appends replace the array, so the paused list can retain its original rows.
    setSnapshots((prev) => {
      if (!mode) {
        if (!(c.id in prev)) return prev;
        const next = { ...prev };
        delete next[c.id];
        return next;
      }
      return { ...prev, [c.id]: { mode, logs: listLogs } };
    });
    if (!mode) {
      setScrollAnchor(c.id, null);
      setPendingByProfile((prev) => {
        if (!(c.id in prev)) return prev;
        const next = { ...prev };
        delete next[c.id];
        return next;
      });
    }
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
      const rows = await readMessages(
        id,
        {
          live: true,
          startup: true,
          direction: "all",
          topic: "",
          from: 0,
          to: 0,
          before: 0,
          limit: liveMessageLimit,
        },
        undefined,
        request.controller.signal,
      );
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

  // Prune background paused snapshots when live cache drops rows so snapshots never bypass
  // the 500-row / 16 MiB or 64 MiB workspace memory budget.
  const lastObservedLogs = useRef(new WeakSet<Message[]>());
  useEffect(() => {
    const activeId = c.id;
    let updates: Record<string, PausedSnapshot> | null = null;
    for (const item of connections) {
      if (item.id === activeId) continue;
      const snap = snapshots[item.id];
      if (!snap) continue;
      if (lastObservedLogs.current.has(item.logs)) continue;
      lastObservedLogs.current.add(item.logs);
      const liveIds = new Set(item.logs.map((m) => m.id));
      const kept = snap.logs.filter((m) => liveIds.has(m.id));
      if (kept.length !== snap.logs.length) {
        if (!updates) updates = { ...snapshots };
        updates[item.id] = { mode: snap.mode, logs: kept.length ? kept : item.logs };
      }
    }
    if (updates) setSnapshots(updates);
  }, [connections, c.id, snapshots]);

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
    setFiltersByProfile((prev) => {
      if (!(c.id in prev)) return prev;
      const next = { ...prev };
      delete next[c.id];
      return next;
    });
  }
  const pausedViews = useRef(
    new Map<string, { key: string; scope: (m: Message) => boolean; matcher: MessageSearch; stop?: () => void }>(),
  );
  const [failedCounters, setFailedCounters] = useState(() => new Set<MessageSearch>());
  const {
    search: matcher,
    revision,
    badQuery,
    badExclude,
    searching,
    timedOut,
  } = useMessageSearch({ query, exclude, matchCase, regex }, receiveView, c.id, listLogs,
    pausedViews.current.get(c.id)?.matcher.options,
  );
  const { only, hidden, fieldFilter } = conditions;
  const checkField = useMemo(() => fieldFilter && fieldMatcher(fieldFilter), [fieldFilter]);
  const scope = useMemo(
    () => (m: Message) =>
      (only
        ? only === m.topic
        : !hidden?.includes(m.topic) &&
          (!filter || (!!actualFilter && matches(actualFilter, m.topic)))) &&
      (direction === "全部" || m.sent === (direction === "发送")) &&
      (!checkField || checkField(m)),
    [filter, actualFilter, direction, only, hidden, checkField],
  );
  const messageFilter =
    !!only ||
    !!hidden?.length ||
    !!checkField ||
    !!filter ||
    direction !== "全部" ||
    !!query ||
    !!exclude;
  const visible = useMemo(
    () =>
      messageFilter || matcher.asyncSearch
        ? listLogs.filter((m) => scope(m) && matcher.matches(m))
        : listLogs,
    [listLogs, messageFilter, scope, matcher, revision],
  );

  // A paused counter outlives the visible list's search worker, including in-flight batches.
  function releaseCounter(id: string) {
    const entry = pausedViews.current.get(id);
    entry?.stop?.();
    if (entry) setFailedCounters(prev => {
      if (!prev.has(entry.matcher)) return prev;
      const next = new Set(prev);
      next.delete(entry.matcher);
      return next;
    });
    pausedViews.current.delete(id);
  }
  useLayoutEffect(() => () => {
    for (const id of pausedViews.current.keys()) releaseCounter(id);
  }, []);
  useLayoutEffect(() => {
    const previous = pausedViews.current.get(c.id);
    if (!paused) {
      releaseCounter(c.id);
      return;
    }
    const key = JSON.stringify([only, hidden, fieldFilter, filter, actualFilter, direction, receiveView, matcher.options]);
    if (previous?.key === key) return;
    if (previous) {
      releaseCounter(c.id);
      setPendingByProfile((prev) => {
        const next = { ...prev };
        delete next[c.id];
        return next;
      });
    }
    const counter = matcher.createCounter();
    const stop = counter.start(
      () => setFailedCounters(prev => new Set(prev).add(counter)),
      () => {},
    );
    pausedViews.current.set(c.id, { key, scope, matcher: counter, stop });
  }, [c.id, paused, scope, matcher, only, hidden, fieldFilter, filter, actualFilter, direction, receiveView]);

  function appendTo(id: string, items: Message[]) {
    if (!items.length) return;
    statsStore.recordMessages(id, items);
    const view = pausedViews.current.get(id);
    if (view) {
      const scoped = items.filter(view.scope);
      const add = (added: number) => {
        if (added && pausedViews.current.get(id) === view) {
          setPendingByProfile((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + added }));
        }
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
    releaseCounter(id);
    scrollAnchors.current.delete(id);
    setPendingByProfile((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSnapshots((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setExpandedByProfile((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setConnections((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, restore: "ready", logs: [], totals: countMessages([]), unread: 0 }
          : item,
      ),
    );
    if (id === activeIdRef.current) {
      frozenRows.current = undefined;
    }
  }
  function deleteStreamState(id: string) {
    releaseCounter(id);
    scrollAnchors.current.delete(id);
    deleteProfilePrefs(id);
    setFormatsByProfile((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setFiltersByProfile((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setExpandedByProfile((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSnapshots((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setPendingByProfile((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  return {
    archiveAction,
    conditions,
    setConditions,
    clearMessageFilters,
    cancelRestore,
    restore,
    setExpanded,
    pause,
    statsStore,
    clearStream,
    deleteStreamState,
    getScrollAnchor,
    setScrollAnchor,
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
    timedOut: timedOut || failedCounters.has(pausedViews.current.get(c.id)?.matcher ?? matcher),
    setExclude,
    searching,
    toggleMessage,
    pendingMessages,
  };
}
