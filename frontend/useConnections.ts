import { useRef, useEffect } from "react";

import { appendEvents, type Level } from "./connectionEvents";

import { failureInfo, nextFailure, redact, type SubscriptionFailure } from "./connectionFailure";
import { appendLiveMessages, liveMessageLimit, countMessages } from "./payload";
import { readMessages } from "./archive";

import { type ProfileSubscription as Sub } from "./profileTransfer";

import {
  connectMQTT,
  loadDrafts,
  isDesktop,
  loadProfiles,
  signalReady,
  type Draft,
  type Message,
} from "./desktop";

import { resolveSubscriptionsSafe } from "./topicVariables";

import i18n, { tr } from "./i18n";
import {
  Connection,
  time,
  supported,
  SavedProfile,
  connection,
  showDemos,
  demoNameSources,
  matchesSource,
  demoGroupSource,
  demoKey,
} from "./workspace";

import type { useMessageStream } from "./useMessageStream";
type Props = {
  setConnections: React.Dispatch<React.SetStateAction<Connection[]>>;
  patchProfile: (id: string, data: Partial<Connection>) => void;
  connections: Connection[];
  connectionsRef: React.RefObject<Connection[]>;
  tell: (message: string) => void;
  setProfilesReady: (ready: boolean) => void;
  statsStore: ReturnType<typeof useMessageStream>["statsStore"];
  appendTo: ReturnType<typeof useMessageStream>["appendTo"];
};

export function useConnections({
  setConnections,
  patchProfile,
  connections,
  connectionsRef,
  tell,
  setProfilesReady,
  statsStore,
  appendTo,
}: Props) {
  const sessions = useRef(new Map<string, { id: string; close: () => void }>());
  useEffect(
    () => () => {
      const openSessions = [...sessions.current.values()];
      sessions.current.clear();
      for (const session of openSessions) session.close();
    },
    [],
  );
  const filters = (subs: Sub[]) =>
    Object.fromEntries(subs.filter((s) => s.enabled).map((s) => [s.topic, s.qos]));
  function record(profile: Connection, level: Level, ...lines: string[]) {
    if (!lines.length) return;
    const stamp = time();
    setConnections((prev) =>
      prev.map((item) =>
        item.id === profile.id
          ? {
              ...item,
              events: appendEvents(
                item.events,
                stamp,
                level,
                lines,
                profile.password,
                profile.path,
              ),
            }
          : item,
      ),
    );
  }
  function reportFailure(
    profile: Connection,
    raw: string,
    attempt?: number,
    retryAt?: number,
    topics?: string,
  ) {
    const detail = redact(raw, profile.password, profile.path);
    const stamp = new Date().toLocaleString();
    const diagnosis = failureInfo(raw, !!topics);
    const packet = topics
      ? raw.match(/MQTT (SUBACK 0x[\da-f]{2})/i)?.[1]
      : raw.match(/^(?:连接失败|连接中断): MQTT (\w+ 0x[\da-f]{2})/i)?.[1];
    record(
      profile,
      "错误",
      `${tr(diagnosis.stage)} · MQTT ${profile.version} · ${detail} · ${tr(diagnosis.hint)}`,
    );
    setConnections((prev) =>
      prev.map((item) =>
        item.id !== profile.id
          ? item
          : {
              ...item,
              failureHidden: item.failure?.detail === detail && item.failureHidden,
              failure: nextFailure(item.failure, {
                detail,
                stamp,
                attempt,
                retryAt,
                topics,
                diagnosis,
                packet,
                version: profile.version,
              }),
            },
      ),
    );
  }
  function reportSubscriptions(profile: Connection, failures: SubscriptionFailure[]) {
    const rejectedTopics = failures.map((f) => f.topic).sort();
    patchProfile(profile.id, { rejectedTopics });
    if (failures.length) {
      const lines = failures.map((f) => f.topic + " · " + f.detail).sort();
      reportFailure(
        profile,
        lines.join(" | "),
        undefined,
        undefined,
        redact(rejectedTopics.join(", "), profile.password, profile.path),
      );
    } else {
      patchProfile(profile.id, { failure: undefined });
    }
  }
  function start(profile: Connection) {
    if (!supported(profile)) {
      patchProfile(profile.id, { connectionFailed: true });
      return reportFailure(profile, "连接失败：桌面端仅支持 MQTT 3.1.1 和 5.0");
    }
    if (sessions.current.has(profile.id)) return;
    const id = crypto.randomUUID();
    patchProfile(profile.id, {
      mqttState: "connecting",
      online: false,
      connectionFailed: false,
    });
    let topics: Sub[] = [];
    let skippedEnabled: { subscription: Sub; error: string }[] = [];
    try {
      const resolved = resolveSubscriptionsSafe(profile.subscriptions, profile.variables);
      topics = resolved.active;
      skippedEnabled = resolved.skipped.filter((item) => item.subscription.enabled);
    } catch (error) {
      record(profile, "警告", tr("部分订阅解析失败，已跳过：{{error}}", { error: String(error) }));
    }
    if (skippedEnabled.length) {
      record(
        profile,
        "警告",
        ...skippedEnabled.map((item) =>
          tr("暂不订阅 {{topic}}（{{error}}）", {
            topic: item.subscription.topic,
            error: item.error,
          }),
        ),
      );
    }
    let retries = 0;
    const close = connectMQTT(
      profile.id,
      id,
      {
        host: profile.host,
        protocol: profile.protocol,
        path: profile.path,
        caPem: profile.caPem,
        will: profile.will,
        port: Number(profile.port),
        clientId: profile.client,
        username: profile.username,
        password: profile.password,
        timeout: Number(profile.timeout),
        version: profile.version,
        sessionExpiry: profile.version === "5.0" ? profile.sessionExpiry : 0,
        cleanSession: profile.clean,
        keepAlive: Number(profile.keepAlive),
        autoReconnect: profile.autoReconnect,
        retrySeconds: Number(profile.interval),
      },
      filters(topics),
      ({
        state,
        detail,
        message,
        elapsedMs,
        sessionPresent,
        subscriptionCount,
        failures,
        attempt,
        retryAt,
        publishError,
      }) => {
        if (sessions.current.get(profile.id)?.id !== id) return;
        if (publishError) record(profile, "错误", publishError);
        if (state === "connecting") {
          const action = retries ? tr("第 {{retries}} 次自动重连", { retries }) : tr("正在连接");
          record(
            profile,
            "信息",
            `${action} ${profile.host}:${profile.port} · MQTT ${profile.version} / ${profile.protocol.toUpperCase()}`,
          );
        } else if (state === "online") {
          statsStore.setOnline(profile.id);
          const result = retries ? tr("自动重连成功") : tr("连接成功");
          retries = 0;
          record(
            profile,
            "信息",
            `${result}${profile.version === "5.0" ? " · CONNACK 0x00" : ""} · ${elapsedMs ?? 0} ms · ${sessionPresent ? tr("已恢复会话") : tr("新会话")} · ${tr("有效订阅 {{count}} 个", { count: subscriptionCount ?? 0 })}`,
          );
        }
        if (state === "online") reportSubscriptions(profile, failures ?? []);
        if (detail) reportFailure(profile, detail, attempt, retryAt);
        if (state === "retrying") {
          statsStore.recordUnexpectedDisconnect(profile.id);
          retries++;
          record(
            profile,
            "警告",
            tr("{{interval}} 秒后进行第 {{retries}} 次自动重连", {
              interval: profile.interval,
              retries,
            }),
          );
        }
        if (message) appendTo(profile.id, [message]);
        if (state) {
          if (state === "offline") {
            const session = sessions.current.get(profile.id);
            sessions.current.delete(profile.id);
            session?.close();
            if (detail) statsStore.recordUnexpectedDisconnect(profile.id);
            else statsStore.setManualOffline(profile.id);
          }
          patchProfile(profile.id, {
            mqttState: state,
            connectionFailed: state === "offline" && !!detail,
            online: state === "online",
          });
        }
        if (state === "connecting") {
          setConnections((prev) =>
            prev.map((item) =>
              item.id === profile.id && item.failure
                ? { ...item, failure: { ...item.failure, retryAt: undefined } }
                : item,
            ),
          );
        }
      },
    );
    sessions.current.set(profile.id, { id, close });
  }
  function stop(profile: Connection, reason = tr("手动断开连接")) {
    statsStore.setManualOffline(profile.id);
    if (sessions.current.has(profile.id)) record(profile, "信息", reason);
    const session = sessions.current.get(profile.id);
    sessions.current.delete(profile.id);
    session?.close();
    patchProfile(profile.id, {
      mqttState: "offline",
      online: false,
      connectionFailed: false,
      failure: undefined,
      rejectedTopics: [],
    });
  }
  const nextRetry = Math.min(...connections.map((item) => item.retryAt || Infinity));
  useEffect(() => {
    if (!Number.isFinite(nextRetry)) return;
    const id = window.setTimeout(
      () => {
        const stamp = time();
        const nowMs = Date.now();
        for (const item of connectionsRef.current) {
          if (item.retryAt && item.retryAt <= nextRetry) statsStore.setOnline(item.id, nowMs);
        }
        setConnections((prev) =>
          prev.map((item) => {
            if (item.retryAt && item.retryAt <= nextRetry) {
              return {
                ...item,
                online: true,
                retryAt: 0,
                events: appendEvents(
                  item.events,
                  stamp,
                  "信息",
                  [tr("模拟自动重连成功")],
                  item.password,
                ),
              };
            }
            return item;
          }),
        );
      },
      Math.max(0, nextRetry - Date.now()),
    );
    return () => clearTimeout(id);
  }, [nextRetry]);
  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    void loadProfiles<SavedProfile>()
      .then(async (profiles) => {
        let drafts: Draft[] = [];
        try {
          drafts = await loadDrafts();
        } catch (error) {
          tell(tr("读取草稿失败：{{error}}", { error: String(error) }));
        }
        if (!active) return;
        const restored = new Map<string, Message[]>();
        for (const { id } of profiles) {
          if (!active) return;
          try {
            const rows = await readMessages(id, {
              live: true,
              direction: "all",
              topic: "",
              from: 0,
              to: 0,
              before: 0,
              limit: liveMessageLimit,
            });
            const messages = rows.reverse().map(({ id, ...message }) => ({
              ...message,
              id: `archive-${id}`,
              stamp: time(new Date(message.timestamp)),
            }));
            restored.set(id, appendLiveMessages([], messages));
          } catch (error) {
            tell(tr("读取消息失败：{{error}}", { error: String(error) }));
          }
        }
        if (!active) return;
        const draftMap = new Map(drafts.map((draft) => [draft.profileId, draft]));
        const loaded = profiles.map((profile) => {
          const logs = restored.get(profile.id) ?? [];
          const base = {
            ...connection("", ""),
            ...profile,
            logs,
            totals: countMessages(logs),
            quickCommands: profile.quickCommands ?? [],
            variables: profile.variables ?? {},
            real: true,
          };
          const draft = draftMap.get(profile.id);
          return draft
            ? {
                ...base,
                target: draft.topic,
                literalTopic: draft.literalTopic === true,
                body: draft.payload,
                payloadTemplate: draft.payloadTemplate === true,
                format: draft.format,
                qos: draft.qos,
                retain: draft.retain,
              }
            : base;
        });
        for (const profile of loaded) statsStore.restoreMessages(profile.id, profile.logs);
        setConnections((prev) => [...prev, ...loaded]);
      })
      .then(() => {
        if (active) signalReady();
      })
      .catch((error) => {
        if (active) tell(tr("读取连接配置失败：{{error}}", { error: String(error) }));
      })
      .finally(() => {
        if (active) setProfilesReady(true); // Allow recovery even if profile loading failed.
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!showDemos) return;
    const localizeDemoLabels = () => {
      for (const item of connectionsRef.current) {
        if (
          demoNameSources[item.id] &&
          matchesSource(item.group, demoGroupSource) &&
          item.group !== tr(demoGroupSource)
        )
          localStorage.setItem(demoKey(item.id), tr(demoGroupSource));
      }
      setConnections((prev) =>
        prev.map((item) => {
          const source = demoNameSources[item.id];
          const name = source && matchesSource(item.name, source) ? tr(source) : item.name;
          const group = matchesSource(item.group, demoGroupSource)
            ? tr(demoGroupSource)
            : item.group;
          if (name === item.name && group === item.group) return item;
          return { ...item, name, group };
        }),
      );
    };
    i18n.on("languageChanged", localizeDemoLabels);
    return () => {
      i18n.off("languageChanged", localizeDemoLabels);
    };
  }, []);
  return { stop, sessions, start, record, filters, reportSubscriptions };
}
