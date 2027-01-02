import { type LogEntry } from "./connectionEvents";

import { type Failure } from "./connectionFailure";
import { liveMessageLimit, countMessages, type PayloadFormat } from "./payload";
import { formatStamp } from "./archive";

import { type Will, type ProfileSubscription as Sub } from "./profileTransfer";

import {
  loadBrowserDrafts,
  isDesktop,
  type MQTTState,
  type Message,
  type Preferences,
} from "./desktop";

import { validateVariables, type Variables } from "./topicVariables";
import { loadDemoCommands, type QuickCommand } from "./quickCommands";

import i18n, { textKey, tr } from "./i18n";

export const palette = ["#347cf5", "#9461df", "#ec922e", "#13a590", "#e66080"];
export const time = formatStamp;
export const bytes = (s: string) => new TextEncoder().encode(s).length;
const topics = [
  "factory/line01/telemetry",
  "factory/line01/status",
  "factory/line01/alarm",
  "factory/line01/command",
];
const subs: Sub[] = topics
  .slice(0, 3)
  .map((topic, i) => ({ topic, color: palette[i], qos: 0, enabled: true }));
export function matches(pattern: string, topic: string) {
  const parts = pattern.split("/"),
    path = topic.split("/");
  if (topic.startsWith("$") && !pattern.startsWith("$")) return false;
  return (
    parts.every((p, i) => p === "#" || (i < path.length && (p === "+" || p === path[i]))) &&
    (parts.at(-1) === "#" || parts.length === path.length)
  );
}
function sample(i: number) {
  const kind = [0, 1, 3, 0, 2, 0, 1, 3][i % 8];
  const timestamp = Date.now() - i * 3571;
  return {
    id: crypto.randomUUID(),
    sent: kind === 3,
    topic: topics[kind],
    qos: 0,
    retain: false,
    timestamp,
    stamp: time(new Date(timestamp)),
    text: JSON.stringify(
      [
        {
          temperature: +(24.6 + i * 0.1).toFixed(1),
          humidity: 58 + (i % 5),
          pressure: 101.3,
        },
        { device: "PLC-01", status: "online", rssi: -61 },
        { level: "warn", code: 102, message: tr("电压波动") },
        { cmd: "read", target: "sensor_01" },
      ][kind],
    ),
  };
}
const benchmark = new URLSearchParams(location.search).get("benchmark");
export const replayRate = benchmark === "100" || benchmark === "1000" ? Number(benchmark) : 0;
export const showDemos = !isDesktop || benchmark === "sample" || replayRate > 0;
export const logLimit = replayRate ? 100_000 : liveMessageLimit;
export const seed = Array.from({ length: showDemos ? 24 : 0 }, (_, i) => sample(i)).reverse();
export function connection(name: string, host: string, online = false, logs: Message[] = []) {
  const id: string = crypto.randomUUID();
  return {
    id,
    group: "",
    real: false,
    mqttState: "offline" as MQTTState,
    failure: undefined as Failure | undefined,
    failureHidden: false,
    rejectedTopics: [] as string[],
    connectionFailed: false,
    username: "",
    password: "",
    timeout: "10",
    name,
    host,
    online,
    logs,
    lastViewed: 0,
    restore: "unloaded" as "unloaded" | "loading" | "ready" | "failed",
    totals: countMessages(logs),
    unread: 0,
    events: [] as LogEntry[],
    port: "1883",
    protocol: "mqtt",
    path: "/mqtt",
    caPem: "",
    will: null as Will | null,
    version: "3.1.1",
    client: "mqdesk_" + Math.random().toString(36).slice(2, 8),
    quickCommands: [] as QuickCommand[],
    variables: {} as Variables,
    subscriptions: logs.length ? subs : [],
    target: "",
    literalTopic: false,
    body: "",
    payloadTemplate: false,
    qos: 0,
    keepAlive: "60",
    sessionExpiry: 0,
    clean: true,
    autoReconnect: true,
    interval: "5",
    retryAt: 0,
    retain: false,
    format: "JSON" as PayloadFormat,
  };
}
export type Connection = ReturnType<typeof connection>;

export function statusClass(profile: Connection) {
  if (profile.online) return "green";
  if (profile.retryAt || profile.mqttState === "retrying") return "retrying";
  if (profile.mqttState === "connecting") return "connecting";
  return profile.connectionFailed ? "failed" : "";
}

export function profileSettings({
  quickCommands,
  variables,
  id,
  group,
  name,
  host,
  port,
  protocol,
  path,
  caPem,
  will,
  version,
  client,
  username,
  timeout,
  keepAlive,
  sessionExpiry,
  clean,
  autoReconnect,
  interval,
}: Connection) {
  return {
    quickCommands,
    variables,
    id,
    group,
    name,
    host,
    port,
    protocol,
    path,
    caPem,
    will,
    version,
    client,
    username,
    timeout,
    keepAlive,
    sessionExpiry,
    clean,
    autoReconnect,
    interval,
  };
}

export type SavedProfile = ReturnType<typeof profileSettings> &
  Pick<Connection, "password" | "subscriptions">;
const historyEnd = Date.now();
const demoGroupKey = "mqdesk.demoGroup";
export const demoKey = (id: string) => `${demoGroupKey}.${id}`;
export const demoGroup = (id: string) =>
  localStorage.getItem(demoKey(id)) ?? localStorage.getItem(demoGroupKey) ?? tr("调试环境");
export const demoNameSources: Record<string, string> = {
  "demo-0": "工厂网关",
  "demo-1": "本地调试",
  "demo-2": "EMQX 公共测试",
};
export const demoGroupSource = "调试环境";
export function matchesSource(value: string, source: string) {
  if (value === source) return true;
  const key = textKey(source);
  return ["zh-CN", "en-US"].some((lng) => {
    const translated = i18n.getResource(lng, "translation", key);
    return typeof translated === "string" && translated === value;
  });
}
const browserDrafts = new Map(loadBrowserDrafts().map((draft) => [draft.profileId, draft]));
function demoVariables(id: string): Variables {
  try {
    return validateVariables(
      Object.entries(JSON.parse(localStorage.getItem(`mqdesk.variables.${id}`) ?? "{}")),
    );
  } catch {
    return {};
  }
}
export const initial: Connection[] = !showDemos
  ? []
  : [
      connection(
        tr("工厂网关"),
        "192.168.1.100",
        true,
        replayRate
          ? Array.from({ length: logLimit }, (_, i) => ({
              ...seed[i % seed.length],
              id: `history-${i}`,
              topic: topics[0],
              timestamp: historyEnd - (logLimit - i) * 100,
              stamp: time(new Date(historyEnd - (logLimit - i) * 100)),
              text: JSON.stringify({
                sequence: i,
                temperature: 24.6,
                humidity: 58,
              }),
            }))
          : seed,
      ),
      connection(tr("本地调试"), "127.0.0.1", true, seed.slice(4, 10)),
      connection(tr("EMQX 公共测试"), "broker.emqx.io"),
    ].map((profile, index) => {
      const id = `demo-${index}`;
      const draft = browserDrafts.get(id);
      return {
        ...profile,
        subscriptions: inSavedOrder(
          profile.subscriptions,
          storedNames(`mqdesk.subscriptionOrder.${id}`),
          (row) => row.topic,
        ),
        quickCommands: loadDemoCommands(id),
        variables: demoVariables(id),
        group: demoGroup(id),
        id,
        ...(draft
          ? {
              target: draft.topic,
              literalTopic: draft.literalTopic === true,
              body: draft.payload,
              payloadTemplate: draft.payloadTemplate === true,
              format: draft.format,
              qos: draft.qos,
              retain: draft.retain,
            }
          : {}),
      };
    });
export const groupsKey = "mqdesk.groups";
export const pinsKey = "mqdesk.pinnedConnections";
export const connectionOrderKey = "mqdesk.connectionOrder";
export function inSavedOrder<T>(rows: T[], order: string[], key: (row: T) => string) {
  if (!order.length) return rows;
  const rank = new Map(order.map((id, index) => [id, index]));
  return rows
    .slice()
    .sort((a, b) => (rank.get(key(a)) ?? order.length) - (rank.get(key(b)) ?? order.length));
}
export function storedNames(key: string): string[] {
  try {
    const names = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(names)
      ? names.filter((name) => typeof name === "string" && name.trim())
      : [];
  } catch {
    return [];
  }
}
export function supported(profile: Connection) {
  return (
    ["mqtt", "mqtts", "ws", "wss"].includes(profile.protocol) &&
    (profile.version === "3.1.1" || profile.version === "5.0")
  );
}
export const blankConnection = connection("", "");
export const hiddenDemoKey = (id: string) => `mqdesk.hidden.${id}`;
export const tolerantKey = "mqdesk.tolerantJson";
export const preferencesKey = "mqdesk.preferences";
export const sidebarRatioKey = "mqdesk.subscriptionRatio";
export const minSectionHeight = 100;

export function sidebarSection(ratio: number) {
  return {
    flex: `${ratio * 100} 1 0px`,
    minHeight: `min(${minSectionHeight}px, 20%)`,
    maxHeight: "none",
  };
}

export const historyLimitKey = "mqdesk.historyLimit";
export const defaultPreferences: Preferences = {
  theme: "light",
  language: "zh-CN",
  closeToTray: false,
  historyLimit: 500,
};

export function browserPreferences(): Preferences {
  const theme = localStorage.getItem(preferencesKey);
  const storedLanguage = localStorage.getItem("mqdesk.language");
  const storedLimit = Number(localStorage.getItem(historyLimitKey));
  return {
    ...defaultPreferences,
    theme: theme === "dark" || theme === "system" ? theme : "light",
    language: storedLanguage === "en-US" ? "en-US" : "zh-CN",
    historyLimit:
      Number.isInteger(storedLimit) && storedLimit >= 1 && storedLimit <= 100000
        ? storedLimit
        : 500,
  };
}
export const receiveViewKey = "mqdesk.receiveView";
