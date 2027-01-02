import { formats, type PayloadFormat } from "./payload";
import { tr } from "./i18n";
import type { SubscriptionFailure } from "./connectionFailure";

export type PublishProperties = {
  payloadFormat?: number;
  messageExpiry?: number;
  contentType?: string;
  responseTopic?: string;
  correlationData?: string;
  topicAlias?: number;
  subscriptionIdentifier?: number;
  user?: [string, string][];
};

export type Message = {
  properties?: PublishProperties;
  binary?: string;
  format?: PayloadFormat;
  size?: number;
  id: string;
  sent: boolean;
  topic: string;
  qos: number;
  retain: boolean;
  stamp: string;
  timestamp?: number;
  text: string;
};

const desktop = (
  window as Window & {
    mygo?: {
      call(method: string, ...args: unknown[]): Promise<unknown>;
      callWith?(method: string, args: unknown[], options: { signal: AbortSignal }): Promise<unknown>;
      channel<T>(receive: (value: T) => void): { close(): void };
      platform: string;
      window: {
        minimize(): Promise<void>;
        toggleMaximize(): Promise<void>;
        toggleFullScreen(): Promise<void>;
        isMaximized(): Promise<boolean>;
        close(): Promise<void>;
      };
    };
  }
).mygo;

export function desktopCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return desktop!.call(`Desktop.${method}`, ...args) as Promise<T>;
}

export function desktopCallWithSignal<T>(method: string, signal: AbortSignal, ...args: unknown[]): Promise<T> {
  if (!desktop?.callWith) return desktopCall<T>(method, ...args);
  return desktop.callWith(`Desktop.${method}`, args, { signal }) as Promise<T>;
}

export type SaveFileResult = { canceled: boolean; path: string };

export async function saveFile(
  name: string,
  text: string,
  type = "application/json",
): Promise<SaveFileResult> {
  if (desktop) {
    const path = await desktopCall<string>("SaveFile", name, text);
    return { canceled: !path, path };
  }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
  return { canceled: false, path: name };
}

export const isDesktop = !!desktop;
export const isLinux = desktop?.platform === "linux";
export const isWindows = desktop?.platform === "win32";
export function updateChannel(receive: (p: { bytes: number; speed: number; retry: number }) => void) {
  return desktop!.channel(receive);
}
export const isMac = desktop?.platform === "darwin";
export const desktopWindow =
  isMac || desktop?.platform === "win32" ? desktop?.window : undefined;

export function loadProfiles<T>() {
  return desktop!.call("Desktop.Profiles") as Promise<T[]>;
}

export function moveProfiles(groups: Record<string, string>) {
  return desktop!.call("Desktop.MoveProfiles", groups);
}

export function saveProfile(settings: object, password: string) {
  return desktop!.call("Desktop.SaveProfile", settings, password);
}

export type Preferences = {
  theme: "light" | "dark" | "system";
  closeToTray: boolean;
  historyLimit: number;
  language: "zh-CN" | "en-US";
};

export const DEFAULT_HISTORY_LIMIT = 500;
export const MIN_HISTORY_LIMIT = 1;
export const MAX_HISTORY_LIMIT = 100_000;

export function loadPreferences() {
  return desktop!.call("Desktop.GetPreferences") as Promise<Preferences>;
}

export function savePreferences(preferences: Preferences) {
  return desktop!.call("Desktop.SavePreferences", preferences);
}

export type Draft = {
  literalTopic?: boolean;
  payloadTemplate?: boolean;
  profileId: string;
  topic: string;
  payload: string;
  format: PayloadFormat;
  qos: number;
  retain: boolean;
  updatedAt: number;
};

const draftsKey = "mqdesk.drafts";

function validDraft(value: unknown): value is Draft {
  if (!value || typeof value !== "object") return false;
  const draft = value as Draft;
  return (
    typeof draft.profileId === "string" &&
    !!draft.profileId.trim() &&
    typeof draft.topic === "string" &&
    typeof draft.payload === "string" &&
    formats.includes(draft.format) &&
    [0, 1, 2].includes(draft.qos) &&
    typeof draft.retain === "boolean"
  );
}

function normalizeDraft(draft: Draft): Draft {
  if (!validDraft(draft)) throw new Error(tr("草稿内容无效"));
  return {
    profileId: draft.profileId.trim(),
    topic: draft.topic,
    literalTopic: draft.literalTopic === true,
    payloadTemplate: draft.payloadTemplate === true,
    payload: draft.payload,
    format: draft.format,
    qos: draft.qos,
    retain: draft.retain,
    updatedAt: draft.updatedAt > 0 ? draft.updatedAt : Date.now(),
  };
}

export function loadBrowserDrafts(): Draft[] {
  try {
    const stored = JSON.parse(localStorage.getItem(draftsKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter(validDraft) : [];
  } catch {
    return [];
  }
}

export function saveBrowserDraft(draft: Draft) {
  const normalized = normalizeDraft(draft);
  const drafts = loadBrowserDrafts();
  const index = drafts.findIndex(
    (item) => item.profileId === normalized.profileId,
  );
  if (index >= 0) drafts[index] = normalized;
  else drafts.push(normalized);
  localStorage.setItem(draftsKey, JSON.stringify(drafts));
}

export function loadDrafts(): Promise<Draft[]> {
  if (desktop) return desktop.call("Desktop.Drafts") as Promise<Draft[]>;
  return Promise.resolve(loadBrowserDrafts());
}

export async function saveDraft(draft: Draft) {
  if (desktop) {
    await desktop.call("Desktop.SaveDraft", draft);
    return;
  }
  saveBrowserDraft(draft);
}

export type HistoryEntry = {
  id: number;
  profileId: string;
  topic: string;
  payload: string;
  format: PayloadFormat;
  qos: number;
  retain: boolean;
  sentAt: number;
};

const historyKey = "mqdesk.history";

function validHistoryEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as HistoryEntry;
  return (
    typeof entry.id === "number" &&
    typeof entry.profileId === "string" &&
    !!entry.profileId.trim() &&
    typeof entry.topic === "string" &&
    typeof entry.payload === "string" &&
    formats.includes(entry.format) &&
    [0, 1, 2].includes(entry.qos) &&
    typeof entry.retain === "boolean" &&
    typeof entry.sentAt === "number"
  );
}

function historyLimit(limit: number) {
  return Number.isInteger(limit) && limit >= 1 && limit <= MAX_HISTORY_LIMIT
    ? limit
    : DEFAULT_HISTORY_LIMIT;
}

function browserHistoryAll(): HistoryEntry[] {
  try {
    const stored = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter(validHistoryEntry) : [];
  } catch {
    return [];
  }
}

export function browserPublishHistory(
  profileId: string,
  limit: number,
): HistoryEntry[] {
  return browserHistoryAll()
    .filter((entry) => entry.profileId === profileId)
    .sort((a, b) => b.sentAt - a.sentAt || b.id - a.id)
    .slice(0, historyLimit(limit));
}

export function addBrowserHistory(
  entry: Omit<HistoryEntry, "id">,
  limit: number,
): HistoryEntry {
  const all = browserHistoryAll();
  const full: HistoryEntry = {
    ...entry,
    id: all.reduce((max, item) => Math.max(max, item.id), 0) + 1,
  };
  all.push(full);
  const size = historyLimit(limit);
  const target = all
    .filter((item) => item.profileId === entry.profileId)
    .sort((a, b) => b.sentAt - a.sentAt || b.id - a.id);
  if (target.length > size) {
    const keep = new Set(target.slice(0, size).map((item) => item.id));
    const kept = all.filter(
      (item) => item.profileId !== entry.profileId || keep.has(item.id),
    );
    localStorage.setItem(historyKey, JSON.stringify(kept));
  } else {
    localStorage.setItem(historyKey, JSON.stringify(all));
  }
  return full;
}

export function pruneBrowserHistory(limit: number) {
  const size = historyLimit(limit);
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of browserHistoryAll()) {
    const items = groups.get(entry.profileId) ?? [];
    items.push(entry);
    groups.set(entry.profileId, items);
  }
  const kept: HistoryEntry[] = [];
  for (const items of groups.values()) {
    items.sort((a, b) => b.sentAt - a.sentAt || b.id - a.id);
    kept.push(...items.slice(0, size));
  }
  localStorage.setItem(historyKey, JSON.stringify(kept));
}

export function loadPublishHistory(profileId: string) {
  return desktop!.call("Desktop.PublishHistory", profileId) as Promise<
    HistoryEntry[]
  >;
}

export type ScheduledPublish = {
  id: string;
  profileId: string;
  name: string;
  topic: string;
  payload: string;
  payloadTemplate?: boolean;
  format: PayloadFormat;
  qos: number;
  retain: boolean;
  intervalMs: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
};

export type ScheduledTask = ScheduledPublish & {
  nextRun: number;
  lastRun: number;
  lastError: string;
};

const scheduledKey = "mqdesk.scheduledTasks";
export const MIN_SCHEDULED_INTERVAL_MS = 100;
export const MAX_SCHEDULED_INTERVAL_MS = 86_400_000;

function validScheduled(value: unknown): value is ScheduledPublish {
  if (!value || typeof value !== "object") return false;
  const task = value as ScheduledPublish;
  return (
    typeof task.id === "string" &&
    typeof task.profileId === "string" &&
    typeof task.name === "string" &&
    typeof task.topic === "string" &&
    task.topic.trim().length > 0 &&
    !/[+#\0]/.test(task.topic) &&
    typeof task.payload === "string" &&
    formats.includes(task.format) &&
    [0, 1, 2].includes(task.qos) &&
    typeof task.retain === "boolean" &&
    Number.isInteger(task.intervalMs) &&
    task.intervalMs >= MIN_SCHEDULED_INTERVAL_MS &&
    task.intervalMs <= MAX_SCHEDULED_INTERVAL_MS &&
    typeof task.enabled === "boolean"
  );
}

function normalizeScheduled(task: ScheduledPublish): ScheduledPublish {
  const id = task.id.trim();
  const profileId = task.profileId.trim();
  const topic = task.topic.trim();
  if (!id) throw new Error(tr("定时任务 ID 不能为空"));
  if (!profileId) throw new Error(tr("定时任务所属连接不能为空"));
  if (!topic || /[+#\0]/.test(topic))
    throw new Error(tr("发布主题不能为空或包含通配符"));
  if (!formats.includes(task.format)) throw new Error(tr("不支持的定时任务格式"));
  if (!Number.isInteger(task.qos) || task.qos < 0 || task.qos > 2)
    throw new Error(tr("QoS 必须为 0、1 或 2"));
  if (
    !Number.isInteger(task.intervalMs) ||
    task.intervalMs < MIN_SCHEDULED_INTERVAL_MS ||
    task.intervalMs > MAX_SCHEDULED_INTERVAL_MS
  )
    throw new Error(tr("定时任务间隔必须在 100ms 到 24h 之间"));
  const now = Date.now();
  return {
    id,
    profileId,
    name: task.name.trim() || topic,
    topic,
    payload: task.payload,
    payloadTemplate: task.payloadTemplate === true,
    format: task.format,
    qos: task.qos,
    retain: task.retain,
    intervalMs: task.intervalMs,
    enabled: task.enabled,
    createdAt: task.createdAt > 0 ? task.createdAt : now,
    updatedAt: now,
  };
}

export function loadLocalScheduledTasks(): ScheduledPublish[] {
  try {
    const stored = JSON.parse(localStorage.getItem(scheduledKey) ?? "[]");
    return Array.isArray(stored) ? stored.filter(validScheduled) : [];
  } catch {
    return [];
  }
}

export function saveLocalScheduledTask(task: ScheduledPublish) {
  const normalized = normalizeScheduled(task);
  const tasks = loadLocalScheduledTasks();
  const index = tasks.findIndex((item) => item.id === normalized.id);
  if (index >= 0) {
    normalized.createdAt = tasks[index].createdAt || normalized.createdAt;
    tasks[index] = normalized;
  } else tasks.push(normalized);
  localStorage.setItem(scheduledKey, JSON.stringify(tasks));
  return normalized;
}

export function deleteLocalScheduledTask(id: string) {
  const tasks = loadLocalScheduledTasks().filter((item) => item.id !== id);
  localStorage.setItem(scheduledKey, JSON.stringify(tasks));
  return tasks;
}

export function deleteBrowserProfileData(profileId: string) {
  localStorage.removeItem(`mqdesk.quick.${profileId}`);
  localStorage.setItem(
    draftsKey,
    JSON.stringify(
      loadBrowserDrafts().filter((item) => item.profileId !== profileId),
    ),
  );
  localStorage.setItem(
    historyKey,
    JSON.stringify(
      browserHistoryAll().filter((item) => item.profileId !== profileId),
    ),
  );
  localStorage.setItem(
    scheduledKey,
    JSON.stringify(
      loadLocalScheduledTasks().filter((item) => item.profileId !== profileId),
    ),
  );
}

export function loadScheduledTasks(profileId: string) {
  return desktop!.call("Desktop.ScheduledTasks", profileId) as Promise<
    ScheduledTask[]
  >;
}

export function saveScheduledTask(task: ScheduledPublish) {
  return desktop!.call("Desktop.SaveScheduledTask", task);
}

export function deleteScheduledTask(id: string) {
  return desktop!.call("Desktop.DeleteScheduledTask", id);
}

export function runScheduledTask(id: string) {
  return desktop!.call("Desktop.RunScheduledTask", id);
}

export function deleteProfile(id: string) {
  return desktop!.call("Desktop.DeleteProfile", id);
}

export function importProfiles(profiles: object[]) {
  return desktop!.call("Desktop.ImportProfiles", profiles);
}

export function persistQuickCommands(id: string, commands: object[]) {
  return desktop!.call("Desktop.SaveQuickCommands", id, commands);
}

export function persistVariables(
  id: string,
  variables: Record<string, string>,
) {
  return desktop!.call("Desktop.SaveVariables", id, variables);
}

export function persistSubscriptions(id: string, subscriptions: object[]) {
  return desktop!.call("Desktop.SaveSubscriptions", id, subscriptions);
}

export type Favorite = {
  id: string;
  profileId: string;
  name: string;
  topic: string;
  payload: string;
  payloadTemplate?: boolean;
  qos: number;
  retain: boolean;
  format: PayloadFormat;
  createdAt: number;
};

const favoritesKey = "mqdesk.favorites";

function browserFavorites(): Favorite[] {
  try {
    const stored = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

export function loadFavorites(): Promise<Favorite[]> {
  if (desktop) return desktop.call("Desktop.Favorites") as Promise<Favorite[]>;
  return Promise.resolve(browserFavorites());
}

export async function saveFavorite(favorite: Favorite) {
  if (desktop) {
    await desktop.call("Desktop.SaveFavorite", favorite);
    return;
  }
  if (
    !favorite.id.trim() ||
    !favorite.topic ||
    /[+#\0]/.test(favorite.topic) ||
    ![0, 1, 2].includes(favorite.qos) ||
    !formats.includes(favorite.format)
  ) {
    throw new Error(tr("收藏内容无效"));
  }
  const favorites = browserFavorites();
  const normalized = {
    ...favorite,
    name: favorite.name.trim() || favorite.topic,
    createdAt: favorite.createdAt > 0 ? favorite.createdAt : Date.now(),
  };
  const index = favorites.findIndex((item) => item.id === favorite.id);
  if (index >= 0) favorites[index] = normalized;
  else favorites.push(normalized);
  localStorage.setItem(favoritesKey, JSON.stringify(favorites));
}

export async function deleteFavorite(id: string) {
  if (desktop) {
    await desktop.call("Desktop.DeleteFavorite", id);
    return;
  }
  localStorage.setItem(
    favoritesKey,
    JSON.stringify(browserFavorites().filter((item) => item.id !== id)),
  );
}

export type MQTTConfig = {
  protocol: string;
  path: string;
  caPem: string;
  will: import("./profileTransfer").Will | null;
  host: string;
  port: number;
  clientId: string;
  username: string;
  password: string;
  version: string;
  sessionExpiry: number;
  cleanSession: boolean;
  keepAlive: number;
  timeout: number;
  autoReconnect: boolean;
  retrySeconds: number;
};
export type MQTTState = "connecting" | "online" | "retrying" | "offline";
type MQTTEvent = {
  failures?: SubscriptionFailure[];
  attempt?: number;
  retryAt?: number;
  state?: MQTTState;
  detail?: string;
  message?: Message;
  elapsedMs?: number;
  sessionPresent?: boolean;
  subscriptionCount?: number;
  publishError?: string;
};

export function connectMQTT(
  profileId: string,
  id: string,
  config: MQTTConfig,
  filters: Record<string, number>,
  receive: (event: MQTTEvent) => void,
) {
  if (!desktop) throw new Error(tr("请在 MQDesk 桌面端连接 Broker"));
  let active = true;
  const channel = desktop.channel<MQTTEvent>((event) => {
    if (active) receive(event);
  });
  const close = () => {
    if (!active) return;
    active = false;
    channel.close();
  };
  void desktop
    .call("Desktop.Connect", profileId, id, config, filters, channel)
    .then(
      () => {
        if (active) receive({ state: "offline" });
      },
      (error) => {
        if (active) receive({ state: "offline", detail: String(error) });
      },
    )
    .finally(close);
  return close;
}

export function retryMQTT(id: string, attempt: number) {
  return desktop!.call("Desktop.RetryNow", id, attempt);
}

export function setMQTTSubscriptions(
  id: string,
  filters: Record<string, number>,
) {
  return desktop!.call("Desktop.SetSubscriptions", id, filters) as Promise<SubscriptionFailure[] | null>;
}

export function publishMQTT(
  id: string,
  profileId: string,
  format: PayloadFormat,
  topic: string,
  qos: number,
  retain: boolean,
  text: string,
) {
  return desktop!.call(
    "Desktop.Publish",
    id,
    profileId,
    topic,
    format,
    qos,
    retain,
    text,
  ) as Promise<Message>;
}

export function signalReady() {
  if (desktop) {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void desktop.call("Desktop.Ready").catch(console.error);
      }),
    );
  }
}

export function streamMessages(
  topic: string,
  rate: number,
  receive: (messages: Message[]) => void,
  failed: () => void,
) {
  if (!desktop) {
    const timer = window.setInterval(() => {
      const text = JSON.stringify({
        temperature: +(22 + Math.random() * 5).toFixed(1),
        humidity: 58,
        pressure: 101.3,
      });
      const now = new Date();
      receive([
        {
          id: crypto.randomUUID(),
          topic,
          text,
          sent: false,
          qos: 0,
          retain: false,
          timestamp: now.getTime(),
          stamp:
            now.toTimeString().slice(0, 8) +
            "." +
            String(now.getMilliseconds()).padStart(3, "0"),
        },
      ]);
    }, 1500);
    return () => window.clearInterval(timer);
  }

  let active = true;
  const channel = desktop.channel<Message[]>((messages) => {
    if (active) receive(messages);
  });
  void desktop.call("Desktop.Stream", topic, rate, channel).catch((error) => {
    if (active) {
      console.error(error);
      failed();
    }
  });
  return () => {
    active = false;
    channel.close();
  };
}
