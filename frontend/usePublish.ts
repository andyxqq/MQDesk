import { useState, useRef, useEffect, useMemo } from "react";

import { type EditorHandle } from "./Editor";

import {
  formatJsonTemplate,
  renderPayloadTemplate,
  supportsPayloadTemplate,
  templateCounter,
  templateSourceKey,
} from "./payloadTemplate";

import { inputSize, simulatedPayload, type PayloadFormat } from "./payload";

import { formatPayload } from "./formatPayload";

import {
  addBrowserHistory,
  loadLocalScheduledTasks,
  loadScheduledTasks,
  isDesktop,
  persistQuickCommands,
  publishMQTT,
  type Favorite,
  type Message,
  type Preferences,
  type ScheduledPublish,
  type ScheduledTask,
} from "./desktop";

import {
  previewTopic,
  resolveSubscriptionsSafe,
  resolveTopic,
  validateTopic,
} from "./topicVariables";
import { validateCommand, type QuickCommand } from "./quickCommands";

import { tr } from "./i18n";
import { Connection, time, matches } from "./workspace";

import type { useMessageStream } from "./useMessageStream";
import type { useConnections } from "./useConnections";
import type { useDrafts } from "./useDrafts";
type Props = {
  c: Connection;
  preferencesRef: React.RefObject<Preferences>;
  connectionsRef: React.RefObject<Connection[]>;
  profilesReady: boolean;
  connections: Connection[];
  tell: (message: string) => void;
  tolerant: boolean;
  favorites: Favorite[];
  profileWrite: React.RefObject<boolean>;
  appendTo: ReturnType<typeof useMessageStream>["appendTo"];
  record: ReturnType<typeof useConnections>["record"];
  sessions: ReturnType<typeof useConnections>["sessions"];
  setUndoFill: ReturnType<typeof useDrafts>["setUndoFill"];
  patch: ReturnType<typeof useDrafts>["patch"];
  flushDraft: ReturnType<typeof useDrafts>["flushDraft"];
};

export function usePublish({
  c,
  preferencesRef,
  connectionsRef,
  profilesReady,
  connections,
  tell,
  tolerant,
  favorites,
  profileWrite,
  appendTo,
  record,
  sessions,
  setUndoFill,
  patch,
  flushDraft,
}: Props) {
  const [quickOpen, setQuickOpen] = useState(
    () => localStorage.getItem("mqdesk.quickOpen") === "1",
  );
  const [simTasks, setSimTasks] = useState<ScheduledPublish[]>(() => loadLocalScheduledTasks());
  const [simStatus, setSimStatus] = useState<
    Record<string, { nextRun: number; lastRun: number; lastError: string }>
  >({});
  const [realScheduled, setRealScheduled] = useState<ScheduledTask[]>([]);
  const [scheduledOpen, setScheduledOpen] = useState(false);
  const [emptyTopic, setEmptyTopic] = useState(false);
  const topicInput = useRef<HTMLInputElement>(null);
  useEffect(() => setEmptyTopic(false), [c.id, c.target]);
  const [editorVersion, setEditorVersion] = useState(0);
  const [templatePreviewOpen, setTemplatePreviewOpen] = useState(false);
  const [dismissedTemplateHint, setDismissedTemplateHint] = useState("");
  const editorRef = useRef<EditorHandle>(null);
  useEffect(() => {
    setUndoFill(null);
    setTemplatePreviewOpen(false);
    setDismissedTemplateHint("");
  }, [c.id]);
  const target = useMemo(
    () => (c.literalTopic ? { topic: c.target } : previewTopic(c.target, c.variables)),
    [c.target, c.variables, c.literalTopic],
  );
  const payloadSize = useMemo(() => inputSize(c.format, c.body), [c.format, c.body]);
  const scheduledByProfile = useMemo(() => {
    const map = new Map<string, ScheduledTask[]>();
    const add = (task: ScheduledTask) => {
      const list = map.get(task.profileId);
      if (list) list.push(task);
      else map.set(task.profileId, [task]);
    };
    for (const task of realScheduled) add(task);
    for (const task of simTasks) {
      const status = simStatus[task.id];
      add({
        ...task,
        nextRun: status?.nextRun ?? 0,
        lastRun: status?.lastRun ?? 0,
        lastError: status?.lastError ?? "",
      });
    }
    return map;
  }, [realScheduled, simTasks, simStatus]);
  const currentScheduled = (scheduledByProfile.get(c.id) ?? []).filter((task) => task.enabled);
  const nextScheduledAt = currentScheduled.reduce(
    (next, task) => (task.nextRun > 0 && (!next || task.nextRun < next) ? task.nextRun : next),
    0,
  );
  function simulatePublish(
    profile: Connection,
    input: {
      topic: string;
      payload: string;
      format: PayloadFormat;
      qos: number;
      retain: boolean;
    },
  ) {
    const timestamp = Date.now();
    const m: Message = {
      timestamp,
      id: crypto.randomUUID(),
      topic: input.topic,
      qos: input.qos,
      retain: input.retain,
      ...simulatedPayload(input.format, input.payload),
      format: input.format,
      sent: true,
      stamp: time(new Date(timestamp)),
    };
    const echo = resolveSubscriptionsSafe(profile.subscriptions, profile.variables).active.find(
      (s) => s.enabled && matches(s.topic, input.topic),
    );
    appendTo(
      profile.id,
      echo
        ? [
            m,
            {
              ...m,
              id: crypto.randomUUID(),
              sent: false,
              format: undefined,
              qos: Math.min(m.qos, echo.qos),
            },
          ]
        : [m],
    );
    addBrowserHistory(
      {
        profileId: profile.id,
        topic: input.topic,
        payload: input.payload,
        format: input.format,
        qos: input.qos,
        retain: input.retain,
        sentAt: Date.now(),
      },
      preferencesRef.current.historyLimit,
    );
    return !!echo;
  }
  function resolveSimTaskPayload(profile: Connection, task: ScheduledPublish) {
    if (task.payloadTemplate && supportsPayloadTemplate(task.format)) {
      const key = templateSourceKey(profile.id, `scheduled:${task.id}`);
      return renderPayloadTemplate(task.payload, {
        format: task.format,
        variables: profile.variables,
        clientId: profile.client,
        consume: true,
        peekIncrement: () => templateCounter.peek(key),
        nextIncrement: () => templateCounter.next(key),
      });
    }
    return task.payload;
  }
  function runSimTaskNow(task: ScheduledPublish) {
    const profile = connectionsRef.current.find((item) => item.id === task.profileId);
    if (!profile || profile.real || !profile.online) throw new Error(tr("MQTT 连接已断开"));
    const topic = resolveTopic(task.topic, profile.variables);
    const payload = resolveSimTaskPayload(profile, task);
    simulatePublish(profile, {
      topic,
      payload,
      format: task.format,
      qos: task.qos,
      retain: task.retain,
    });
    const at = Date.now();
    setSimStatus((prev) => ({
      ...prev,
      [task.id]: {
        nextRun: task.enabled ? (prev[task.id]?.nextRun ?? 0) : 0,
        lastRun: at,
        lastError: "",
      },
    }));
  }
  useEffect(() => {
    if (!isDesktop || !profilesReady) return;
    let active = true;
    const load = () => {
      void loadScheduledTasks("")
        .then((tasks) => {
          if (active) setRealScheduled(tasks);
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [profilesReady]);
  const onlineSimKey = connections
    .filter((item) => !item.real && item.online)
    .map((item) => item.id)
    .sort()
    .join("|");
  useEffect(() => {
    if (!simTasks.length) return;
    const timers: number[] = [];
    for (const task of simTasks) {
      if (!task.enabled) {
        setSimStatus((prev) =>
          prev[task.id] ? { ...prev, [task.id]: { ...prev[task.id], nextRun: 0 } } : prev,
        );
        continue;
      }
      const profile = connectionsRef.current.find((item) => item.id === task.profileId);
      if (!profile || profile.real || !profile.online) {
        setSimStatus((prev) =>
          prev[task.id] ? { ...prev, [task.id]: { ...prev[task.id], nextRun: 0 } } : prev,
        );
        continue;
      }
      const startedAt = Date.now();
      setSimStatus((prev) => ({
        ...prev,
        [task.id]: {
          nextRun: startedAt + task.intervalMs,
          lastRun: prev[task.id]?.lastRun ?? 0,
          lastError: prev[task.id]?.lastError ?? "",
        },
      }));
      const timer = window.setInterval(() => {
        const current = connectionsRef.current.find((item) => item.id === task.profileId);
        if (!current || current.real || !current.online) return;
        const at = Date.now();
        try {
          const topic = resolveTopic(task.topic, current.variables);
          const payload = resolveSimTaskPayload(current, task);
          simulatePublish(current, {
            topic,
            payload,
            format: task.format,
            qos: task.qos,
            retain: task.retain,
          });
          setSimStatus((prev) => ({
            ...prev,
            [task.id]: {
              nextRun: at + task.intervalMs,
              lastRun: at,
              lastError: "",
            },
          }));
        } catch (error) {
          record(
            current,
            "错误",
            tr("定时发布失败 {{topic}}：{{error}}", {
              topic: task.topic,
              error: String(error),
            }),
          );
          setSimStatus((prev) => ({
            ...prev,
            [task.id]: {
              nextRun: at + task.intervalMs,
              lastRun: at,
              lastError: String(error),
            },
          }));
        }
      }, task.intervalMs);
      timers.push(timer);
    }
    return () => {
      for (const timer of timers) window.clearInterval(timer);
    };
  }, [simTasks, onlineSimKey]);
  function format() {
    if (c.payloadTemplate && supportsPayloadTemplate(c.format)) {
      const { body, warning } = formatJsonTemplate(c.body);
      if (body !== c.body) patch({ body });
      if (warning) tell(warning);
      return;
    }
    const { body, warning } = formatPayload(c.body, tolerant);
    if (body !== c.body) patch({ body });
    if (warning) tell(warning);
  }
  const [sendState, setSendState] = useState<"idle" | "pending" | "sent">("idle");
  const sendTimer = useRef(0);
  const sendSequence = useRef(0);
  useEffect(() => {
    setSendState("idle");
    return () => {
      sendSequence.current++;
      clearTimeout(sendTimer.current);
    };
  }, [c.id, c.online]);
  const availableFavorites = useMemo(
    () => favorites.filter((item) => !item.profileId || item.profileId === c.id),
    [favorites, c.id],
  );
  const draftSaved = useMemo(
    () =>
      availableFavorites.some(
        (f) =>
          f.topic === c.target &&
          f.payload === c.body &&
          f.format === c.format &&
          f.qos === c.qos &&
          f.retain === c.retain &&
          !!f.payloadTemplate === !!c.payloadTemplate,
      ),
    [availableFavorites, c.target, c.body, c.format, c.qos, c.retain, c.payloadTemplate],
  );
  const [sendingFavorite, setSendingFavorite] = useState("");
  async function publish(
    input: Pick<Favorite, "topic" | "payload" | "payloadTemplate" | "format" | "qos" | "retain">,
    literalTopic = false,
    source = "composer",
  ) {
    if (!c.online) throw new Error(tr("请先连接"));
    const topic = literalTopic
      ? validateTopic(input.topic)
      : resolveTopic(input.topic, c.variables);
    let renderedPayload = input.payload;
    if (input.payloadTemplate && supportsPayloadTemplate(input.format)) {
      const key = templateSourceKey(c.id, source);
      renderedPayload = renderPayloadTemplate(input.payload, {
        format: input.format,
        variables: c.variables,
        clientId: c.client,
        consume: true,
        peekIncrement: () => templateCounter.peek(key),
        nextIncrement: () => templateCounter.next(key),
      });
    } else if (input.format === "JSON" && renderedPayload !== "") {
      try {
        JSON.parse(renderedPayload);
      } catch {
        throw new Error(tr("JSON 格式有误，请检查后发送"));
      }
    }
    if (!c.real) {
      const echo = simulatePublish(c, {
        ...input,
        topic,
        payload: renderedPayload,
      });
      return echo ? tr("已模拟发送并收到订阅回显") : tr("已模拟发送");
    }
    const session = sessions.current.get(c.id);
    if (!session) throw new Error(tr("请先连接"));
    const message = await publishMQTT(
      session.id,
      c.id,
      input.format,
      topic,
      input.qos,
      input.retain,
      renderedPayload,
    );
    appendTo(c.id, [{ ...message, format: input.format }]);
    return tr("已发送");
  }
  function publishFailed(topic: string, error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    record(c, "错误", tr("发布失败 {{topic}}：{{error}}", { topic, error: reason }));
    tell(tr("{{name}}：{{detail}}", { name: c.name, detail: reason }));
  }
  function toggleQuick(open: boolean) {
    setQuickOpen(open);
    localStorage.setItem("mqdesk.quickOpen", open ? "1" : "0");
  }
  const quickWrites = useRef(new Set<string>());
  async function saveCommands(quickCommands: QuickCommand[]) {
    if (quickWrites.current.has(c.id) || profileWrite.current)
      throw new Error(tr("正在保存，请稍候"));
    quickWrites.current.add(c.id);
    try {
      quickCommands.forEach(validateCommand);
      if (c.real) await persistQuickCommands(c.id, quickCommands);
      else localStorage.setItem(`mqdesk.quick.${c.id}`, JSON.stringify(quickCommands));
      patch({ quickCommands });
    } finally {
      quickWrites.current.delete(c.id);
    }
  }
  async function sendQuick(item: QuickCommand) {
    try {
      await publish(item, item.literalTopic, `quick:${item.id}`);
    } catch (error) {
      publishFailed(item.topic, error);
      throw error;
    }
  }
  async function sendFavorite(favorite: Favorite) {
    if (sendingFavorite || (favorite.profileId && favorite.profileId !== c.id)) return;
    setSendingFavorite(favorite.id);
    try {
      const result = await publish(favorite, false, `favorite:${favorite.id}`);
      tell(tr("{{result}}「{{name}}」", { result, name: favorite.name }));
    } catch (error) {
      publishFailed(favorite.topic, error);
    } finally {
      setSendingFavorite("");
    }
  }
  async function send() {
    if (!c.target) {
      setEmptyTopic(true);
      topicInput.current?.focus();
      return;
    }
    const sequence = ++sendSequence.current;
    clearTimeout(sendTimer.current);
    setSendState("idle");
    void flushDraft();
    if (c.real) sendTimer.current = window.setTimeout(() => setSendState("pending"), 200);
    try {
      const result = await publish(
        {
          topic: c.target,
          payload: c.body,
          payloadTemplate: c.payloadTemplate,
          format: c.format,
          qos: c.qos,
          retain: c.retain,
        },
        c.literalTopic,
        "composer",
      );
      setUndoFill(null);
      if (!c.real) tell(result);
    } catch (error) {
      if (sequence === sendSequence.current) {
        clearTimeout(sendTimer.current);
        setSendState("idle");
      }
      return publishFailed(c.target, error);
    }
    if (sequence !== sendSequence.current) return;
    clearTimeout(sendTimer.current);
    setSendState("sent");
    sendTimer.current = window.setTimeout(() => setSendState("idle"), 800);
  }
  return {
    setEditorVersion,
    setScheduledOpen,
    setRealScheduled,
    setSimTasks,
    quickWrites,
    format,
    realScheduled,
    simTasks,
    currentScheduled,
    sendFavorite,
    saveCommands,
    toggleQuick,
    sendingFavorite,
    scheduledOpen,
    simStatus,
    runSimTaskNow,
    scheduledByProfile,
    send,
    payloadSize,
    quickOpen,
    topicInput,
    emptyTopic,
    target,
    availableFavorites,
    sendQuick,
    editorRef,
    editorVersion,
    dismissedTemplateHint,
    setDismissedTemplateHint,
    templatePreviewOpen,
    setTemplatePreviewOpen,
    nextScheduledAt,
    draftSaved,
    sendState,
  };
}
