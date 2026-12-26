import {
  Fragment,
  startTransition,
  ViewTransition,
  useState,
  useRef,
  useEffect,
  useMemo,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { connectionList, togglePin } from "./connectionList";
import { useRowSort } from "./useRowSort";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Download,
  Plus,
  PanelLeft, Rows2, Rows3,
  ChevronDown, ChevronUp, Maximize2, Minimize2, CircleAlert,
  PanelRight,
  Power,
  SlidersHorizontal,
  Radio,
  Server,
  ChevronRight,
  ArrowDown,
  ArrowDownLeft,
  ArrowUpRight,
  Search,
  ListFilter,
  FilterX,
  Pin,
  PinOff,
  Pause,
  Play,
  Copy,
  Link,
  SquarePen,
  FolderPlus,
  Trash2,
  Send,
  Zap,
  Check,
  LoaderCircle,
  Braces,
  X,
  FolderOpen,
  History,
  Menu,
  Ellipsis,
  Settings as SettingsIcon,
  ArrowLeft,
  Star,
  Bookmark,
  Clock,
} from "lucide-react";
import { initReactI18next, useTranslation } from "react-i18next";
import { Editor, type EditorHandle } from "./Editor";
import {
  TemplateInsertMenu,
  TemplatePreviewBox,
  TemplatePreviewButton,
  TemplateToggleLabel,
} from "./TemplateControls";
import {
  detectDynamicVariables,
  formatJsonTemplate,
  renderPayloadTemplate,
  supportsPayloadTemplate,
  templateCounter,
  templateSourceKey,
} from "./payloadTemplate";
import {
  appendEvents,
  subscriptionChanges,
  type Level,
  type LogEntry,
} from "./connectionEvents";
import { ConnectionLog } from "./ConnectionLog";
import { FailureSummary } from "./FailureSummary";
import { failureInfo, nextFailure, redact, type Failure, type SubscriptionFailure } from "./connectionFailure";
import {
  appendLiveMessages,
  liveMessageLimit,
  views,
  viewLabel,
  type View,
  countMessages,
  displayPayload,
  inputSize,
  simulatedPayload,
  type PayloadFormat,
} from "./payload";
import { readMessages, clearLiveMessages, formatStamp } from "./archive";
import { MessageArchive } from "./MessageArchive";
import { FilterPresets, presetKey } from "./FilterPresets";
import { useMessageSearch } from "./useMessageSearch";
import { SideDetail, useSideDetail } from "./SideDetail";
import { MessageList } from "./MessageList";
import { messageDraft, snapshotDraft, type ComposerDraft } from "./messageDraft";
import "./messageDraft.css";
import { formatPayload } from "./formatPayload";
import { TitleBar } from "./TitleBar";
import { BrandMark } from "./BrandMark";
import { Modal, dismissModal } from "./Modal";
import {
  FavoritesDialog,
  SaveFavoriteDialog,
  type FavoriteDraft,
} from "./Favorites";
import {
  ContextMenu,
  type MenuTarget,
  SubscriptionMenu,
  type SubscriptionMenuTarget,
} from "./SubscriptionMenu";
import {
  validateWill,
  type Will,
  type ParsedBackup,
  type ProfileSubscription as Sub,
} from "./profileTransfer";
import { brokerAddress, defaultPorts, parseBrokerPaste } from "./brokerAddress";
import {
  addBrowserHistory,
  browserPublishHistory,
  connectMQTT,
  retryMQTT,
  deleteBrowserProfileData,
  deleteFavorite,
  deleteProfile,
  importProfiles,
  loadBrowserDrafts,
  loadDrafts,
  loadFavorites,
  loadLocalScheduledTasks,
  loadPublishHistory,
  loadScheduledTasks,
  pruneBrowserHistory,
  saveBrowserDraft,
  saveDraft,
  saveFavorite,
  saveLocalScheduledTask,
  saveScheduledTask,
  isDesktop,
  isMac,
  loadPreferences,
  loadProfiles,
  persistQuickCommands,
  persistVariables,
  persistSubscriptions,
  publishMQTT,
  savePreferences,
  moveProfiles,
  saveProfile,
  setMQTTSubscriptions,
  signalReady,
  streamMessages,
  type Draft,
  type Favorite,
  type HistoryEntry,
  type MQTTState,
  type Message,
  type Preferences,
  type ScheduledPublish,
  type ScheduledTask,
} from "./desktop";
import "./style.css";
import "./dark.css";
import "./messageRows.css";
import "./motion.css";
import "./connectionList.css";
import { PublishActions, usePublishLayout } from "./PublishLayout";
import "./publishLayout.css";
import "./workspace.css";
import "./inspector.css";
import { EmptyState } from "./EmptyState";
import {
  previewTopic,
  resolveSubscriptionsSafe,
  resolveTopic,
  validateTopic,
  validateVariables,
  type Variables,
} from "./topicVariables";
import {
  loadDemoCommands,
  newCommand,
  validateCommand,
  type QuickCommand,
} from "./quickCommands";
import { QuickWorkspace } from "./QuickWorkspace";
import { VariableForm } from "./VariableForm";
import { ScheduledDialog } from "./Scheduled";
import { StatsDialog } from "./StatsPanel";
import { MessageStatsStore } from "./messageStats";
import { QuickPalette } from "./QuickPalette";
import {
  detectMacPlatform,
  matchShortcutAction,
  shortcutHint,
} from "./shortcuts";
import { Settings } from "./Settings";
import { useUpdates } from "./useUpdates";
import { version } from "./package.json";
import i18n, { textKey, tr } from "./i18n";

i18n.use(initReactI18next);
initReactI18next.init?.(i18n);
const palette = ["#347cf5", "#9461df", "#ec922e", "#13a590", "#e66080"];
const time = formatStamp;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const topics = [
  "factory/line01/telemetry",
  "factory/line01/status",
  "factory/line01/alarm",
  "factory/line01/command",
];
const subs: Sub[] = topics
  .slice(0, 3)
  .map((topic, i) => ({ topic, color: palette[i], qos: 0, enabled: true }));
function matches(pattern: string, topic: string) {
  const parts = pattern.split("/"),
    path = topic.split("/");
  if (topic.startsWith("$") && !pattern.startsWith("$")) return false;
  return (
    parts.every(
      (p, i) => p === "#" || (i < path.length && (p === "+" || p === path[i])),
    ) &&
    (parts.at(-1) === "#" || parts.length === path.length)
  );
}
function sample(i: number) {
  const kind = [0, 1, 3, 0, 2, 0, 1, 3][i % 8];
  return {
    id: crypto.randomUUID(),
    sent: kind === 3,
    topic: topics[kind],
    qos: 0,
    retain: false,
    stamp: time(new Date(Date.now() - i * 3571)),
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
const replayRate = benchmark === "100" || benchmark === "1000" ? Number(benchmark) : 0;
const showDemos = !isDesktop || benchmark === "sample" || replayRate > 0;
const logLimit = replayRate ? 100_000 : liveMessageLimit;
const seed = Array.from({ length: showDemos ? 24 : 0 }, (_, i) => sample(i)).reverse();
function connection(
  name: string,
  host: string,
  online = false,
  logs: Message[] = [],
) {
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
type Connection = ReturnType<typeof connection>;

function statusClass(profile: Connection) {
  if (profile.online) return "green";
  if (profile.retryAt || profile.mqttState === "retrying") return "retrying";
  if (profile.mqttState === "connecting") return "connecting";
  return profile.connectionFailed ? "failed" : "";
}

function profileSettings({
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

type SavedProfile = ReturnType<typeof profileSettings> &
  Pick<Connection, "password" | "subscriptions">;
const historyEnd = Date.now();
const demoGroupKey = "mqdesk.demoGroup";
const demoKey = (id: string) => `${demoGroupKey}.${id}`;
const demoGroup = (id: string) =>
  localStorage.getItem(demoKey(id)) ??
  localStorage.getItem(demoGroupKey) ??
  tr("调试环境");
const demoNameSources: Record<string, string> = {
  "demo-0": "工厂网关",
  "demo-1": "本地调试",
  "demo-2": "EMQX 公共测试",
};
const demoGroupSource = "调试环境";
function matchesSource(value: string, source: string) {
  if (value === source) return true;
  const key = textKey(source);
  return ["zh-CN", "en-US"].some((lng) => {
    const translated = i18n.getResource(lng, "translation", key);
    return typeof translated === "string" && translated === value;
  });
}
const browserDrafts = new Map(
  loadBrowserDrafts().map((draft) => [draft.profileId, draft]),
);
function demoVariables(id: string): Variables {
  try {
    return validateVariables(
      Object.entries(
        JSON.parse(localStorage.getItem(`mqdesk.variables.${id}`) ?? "{}"),
      ),
    );
  } catch {
    return {};
  }
}
const initial: Connection[] = !showDemos ? [] : [
  connection(
    tr("工厂网关"),
    "192.168.1.100",
    true,
    replayRate
      ? Array.from({ length: logLimit }, (_, i) => ({
          ...seed[i % seed.length],
          id: `history-${i}`,
          topic: topics[0],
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
const groupsKey = "mqdesk.groups";
const pinsKey = "mqdesk.pinnedConnections";
const connectionOrderKey = "mqdesk.connectionOrder";
function inSavedOrder<T>(rows: T[], order: string[], key: (row: T) => string) {
  if (!order.length) return rows;
  const rank = new Map(order.map((id, index) => [id, index]));
  return rows
    .slice()
    .sort(
      (a, b) =>
        (rank.get(key(a)) ?? order.length) - (rank.get(key(b)) ?? order.length),
    );
}
function storedNames(key: string): string[] {
  try {
    const names = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(names)
      ? names.filter((name) => typeof name === "string" && name.trim())
      : [];
  } catch {
    return [];
  }
}
function supported(profile: Connection) {
  return (
    ["mqtt", "mqtts", "ws", "wss"].includes(profile.protocol) &&
    (profile.version === "3.1.1" || profile.version === "5.0")
  );
}
const blankConnection = connection("", "");
const hiddenDemoKey = (id: string) => `mqdesk.hidden.${id}`;
const tolerantKey = "mqdesk.tolerantJson";
const preferencesKey = "mqdesk.preferences";
const sidebarRatioKey = "mqdesk.subscriptionRatio";
const minSectionHeight = 100;

function sidebarSection(ratio: number) {
  return {
    flex: `${ratio * 100} 1 0px`,
    minHeight: `min(${minSectionHeight}px, 20%)`,
    maxHeight: "none",
  };
}

const historyLimitKey = "mqdesk.historyLimit";
const defaultPreferences: Preferences = {
  theme: "light",
  language: "zh-CN",
  closeToTray: false,
  historyLimit: 500,
};

function browserPreferences(): Preferences {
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
function Icon({
  title,
  children,
  onClick,
  active = false,
}: {
  title: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      className={"icon " + (active ? "active" : "")}
      aria-label={title}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
const receiveViewKey = "mqdesk.receiveView";
function App() {
  const [receiveView, setReceiveView] = useState<View>(() =>
    views.find((v) => v === localStorage.getItem(receiveViewKey)) ?? "Text",
  );
  const updates = useUpdates();
  const { t } = useTranslation();
  const [connections, setConnections] = useState(() =>
      initial.filter(
        (profile) => !localStorage.getItem(hiddenDemoKey(profile.id)),
      ),
    ),
    [selectedId, select] = useState(""),
    [hidden, toggle] = useState(false),
    [drawer, open] = useState(false),
    [groupTarget, setGroupTarget] = useState(""),
    [createdGroups, setCreatedGroups] = useState(() => storedNames(groupsKey)),
    [folded, setFolded] = useState<string[]>([]),
    [filter, filterBy] = useState(""),
    [query, search] = useState(""),
    [exclude, setExclude] = useState(""),
    [excludeOpen, setExcludeOpen] = useState(false),
    [regex, setRegex] = useState(false),
    [matchCase, setMatchCase] = useState(false),
    [direction, show] = useState("全部"),
    [expanded, setExpanded] = useState(
      () => new Set<string>(seed.slice(-1).map((message) => message.id)),
    ),
    [messagePage, setMessagePage] = useState<"live" | "archive" | "events">("live"),
    [paused, pause] = useState<false | "manual" | "auto">(false),
    [modal, dialog] = useState(""),
    [editing, edit] = useState(-1),
    [note, notice] = useState<ReactNode>(null),
    [profilesReady, setProfilesReady] = useState(!isDesktop),
    [savingProfile, setSavingProfile] = useState(false),
    [tolerant, setTolerant] = useState(
      () => localStorage.getItem(tolerantKey) !== "false",
    ),
    [settingsOpen, setSettingsOpen] = useState(false),
    [favorites, setFavorites] = useState<Favorite[]>([]),
    [favoriteDraft, setFavoriteDraft] = useState<FavoriteDraft | null>(null),
    [quickOpen, setQuickOpen] = useState(
      () => localStorage.getItem("mqdesk.quickOpen") === "1",
    ),
    [favoritesOpen, setFavoritesOpen] = useState(false),
    [statsOpen, setStatsOpen] = useState(false),
    [paletteOpen, setPaletteOpen] = useState(false),
    [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]),
    [historyLoading, setHistoryLoading] = useState(false),
    [simTasks, setSimTasks] = useState<ScheduledPublish[]>(() =>
      loadLocalScheduledTasks(),
    ),
    [simStatus, setSimStatus] = useState<
      Record<string, { nextRun: number; lastRun: number; lastError: string }>
    >({}),
    [realScheduled, setRealScheduled] = useState<ScheduledTask[]>([]),
    [scheduledOpen, setScheduledOpen] = useState(false),
    [preferences, setPreferences] = useState(
      isDesktop ? defaultPreferences : browserPreferences,
    ),
    [navMenu, setNavMenu] = useState<
      (MenuTarget & ({ id: string } | { group: string })) | null
    >(null),
    [subscriptionMenu, setSubscriptionMenu] =
      useState<SubscriptionMenuTarget | null>(null),
    [auto, simulate] = useState(false);
  const c =
      connections.find((item) => item.id === selectedId) ??
      connections[0] ??
      blankConnection,
    timer = useRef<number>(0);
  const side = useSideDetail(c.id);
  const isMessagePage = messagePage === "live" || messagePage === "archive";
  const layout = usePublishLayout();
  const publishFolded = layout.mode === "folded";
  const maximized = layout.mode === "maximized";
  const [emptyTopic, setEmptyTopic] = useState(false);
  const topicInput = useRef<HTMLInputElement>(null);
  useEffect(() => setEmptyTopic(false), [c.id, c.target]);
  const split = !maximized && side.enabled && !side.overlay && isMessagePage && connections.length > 0;
  const [sidebarRatio, setSidebarRatio] = useState(() => {
    const ratio = Number(localStorage.getItem(sidebarRatioKey));
    return ratio > 0 && ratio < 1 ? ratio : null;
  });
  const dragOffset = useRef(0);
  function resizeSidebar(bar: HTMLElement, delta: number) {
    const top = bar.previousElementSibling!.getBoundingClientRect().height;
    const bottom = bar.nextElementSibling!.getBoundingClientRect().height;
    const total = top + bottom;
    if (total <= 2 * minSectionHeight) return;
    const height = Math.max(
      minSectionHeight,
      Math.min(total - minSectionHeight, bottom - delta),
    );
    const ratio = height / total;
    setSidebarRatio(ratio);
    localStorage.setItem(sidebarRatioKey, String(ratio));
  }

  const subscriptionWrites = useRef(new Set<string>());
  const profileWrite = useRef(false);
  const favoriteWrite = useRef(false);
  const sessions = useRef(new Map<string, { id: string; close: () => void }>());
  const [undoFill, setUndoFill] = useState<ComposerDraft | null>(null);
  const statsButtonRef = useRef<HTMLButtonElement>(null);
  const liveSearchRef = useRef<HTMLInputElement>(null);
  const paletteReturnFocusRef = useRef<HTMLElement | null>(null);
  const macPlatform = isMac || detectMacPlatform();
  const statsStoreRef = useRef<MessageStatsStore | null>(null);
  if (!statsStoreRef.current) {
    statsStoreRef.current = new MessageStatsStore();
  }
  const statsStore = statsStoreRef.current;
  const statsSeededRef = useRef(new Set<string>());
  useEffect(() => {
    for (const item of connections) {
      if (statsSeededRef.current.has(item.id)) continue;
      statsSeededRef.current.add(item.id);
      if (item.logs.length) statsStore.recordMessages(item.id, item.logs);
      if (item.online) statsStore.setOnline(item.id);
    }
  }, [connections, statsStore]);
  const [editorVersion, setEditorVersion] = useState(0);
  const [templatePreviewOpen, setTemplatePreviewOpen] = useState(false);
  const [dismissedTemplateHint, setDismissedTemplateHint] = useState("");
  const editorRef = useRef<EditorHandle>(null);
  useEffect(() => {
    setUndoFill(null);
    setTemplatePreviewOpen(false);
    setDismissedTemplateHint("");
  }, [c.id]);
  const draftTimer = useRef(0);
  const draftPending = useRef<{ id: string; draft: Draft } | null>(null);
  const activeIdRef = useRef(c.id);
  const connectionsRef = useRef(connections);
  const preferencesRef = useRef(preferences);
  activeIdRef.current = c.id;
  connectionsRef.current = connections;
  preferencesRef.current = preferences;
  const patchProfile = (id: string, data: Partial<Connection>) =>
    setConnections((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...data } : item)),
    );
  const patch = (data: Partial<Connection>) => {
    if (data.target !== undefined && data.literalTopic === undefined)
      data = { ...data, literalTopic: false };
    patchProfile(c.id, data);
    if (
      c.id &&
      (
        [
          "target",
          "body",
          "payloadTemplate",
          "format",
          "qos",
          "retain",
        ] as const
      ).some((key) => key in data)
    ) {
      setUndoFill(null);
      scheduleDraftSave({
        literalTopic: data.literalTopic ?? c.literalTopic,
        payloadTemplate: data.payloadTemplate ?? c.payloadTemplate,
        profileId: c.id,
        topic: data.target ?? c.target,
        payload: data.body ?? c.body,
        format: data.format ?? c.format,
        qos: data.qos ?? c.qos,
        retain: data.retain ?? c.retain,
        updatedAt: Date.now(),
      });
    }
  };
  const filters = (subs: Sub[]) =>
    Object.fromEntries(
      subs.filter((s) => s.enabled).map((s) => [s.topic, s.qos]),
    );
  const { sortable, showRoot, rootDrop, connectionRow } = useRowSort(
    moveConnection,
    (source, parent) =>
      changeGroup(source.split("/").at(-1)!, { source, parent }),
    (group) =>
      setFolded((prev) =>
        prev.includes(group) ? prev.filter((path) => path !== group) : prev,
      ),
  );
  const [connectionOrder, setConnectionOrder] = useState(() =>
    storedNames(connectionOrderKey),
  );
  const orderedConnections = inSavedOrder(
    connections,
    connectionOrder,
    (row) => row.id,
  );
  function saveOrder(
    key: string,
    names: string[],
    update: (names: string[]) => void,
  ) {
    if (profileWrite.current) return tell(tr("正在保存，请稍候"));
    try {
      localStorage.setItem(key, JSON.stringify(names));
      update(names);
    } catch (error) {
      tell(tr("保存排序失败：{{error}}", { error: String(error) }));
    }
  }
  const paths = new Set<string>();
  for (const path of [
    ...connections.map((item) => item.group),
    ...createdGroups,
  ]) {
    let prefix = "";
    for (const part of path.split("/")) {
      prefix = prefix ? `${prefix}/${part}` : part;
      if (prefix) paths.add(prefix);
    }
  }
  // Traverse siblings in saved order so moving a folder carries its subtree.
  const parentOf = (path: string) => path.substring(0, path.lastIndexOf("/"));
  const children = new Map<string, string[]>();
  for (const path of new Set([...createdGroups, ...[...paths].sort()])) {
    const parent = parentOf(path);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(path);
  }
  const groups: string[] = [];
  const pending = [...(children.get("") ?? [])].reverse();
  while (pending.length) {
    const path = pending.pop()!;
    groups.push(path);
    pending.push(...[...(children.get(path) ?? [])].reverse());
  }
  const [pins, setPins] = useState(() => storedNames(pinsKey));
  const [connectionQuery, setConnectionQuery] = useState<string | null>(null);
  const [cursor, setCursor] = useState(-1);
  const searchInput = useRef<HTMLInputElement>(null);
  const { sections, filtering, count } = connectionList(
    orderedConnections, groups, folded, pins, connectionQuery ?? "",
  );
  const results = connectionQuery === null ? [] : sections.flatMap(
    (section) => section.collapsed ? [] : section.items,
  );
  const highlighted = results[cursor]?.id;
  useEffect(() => {
    if (highlighted) document.querySelector(".nav.search-hit")?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);
  function updateSearch(value: string | null) {
    if (value !== null) searchInput.current?.closest("section")?.scrollTo(0, 0);
    setConnectionQuery(value);
    setCursor(-1);
  }
  async function moveConnection(
    id: string,
    group: string,
    target?: string,
    after = false,
  ) {
    if (profileWrite.current) return tell(tr("正在保存，请稍候"));
    const item = connections.find((row) => row.id === id);
    if (!item || target === id) return;
    const order = orderedConnections
      .map((row) => row.id)
      .filter((key) => key !== id);
    const index =
      target === undefined
        ? order.length
        : order.indexOf(target) + Number(after);
    order.splice(index, 0, id);
    if (item.group === group)
      return saveOrder(connectionOrderKey, order, setConnectionOrder);

    profileWrite.current = true;
    setSavingProfile(true);
    try {
      localStorage.setItem(connectionOrderKey, JSON.stringify(order));
      if (item.real) await moveProfiles({ [id]: group });
      else localStorage.setItem(demoKey(id), group);
      setConnectionOrder(order);
      patchProfile(id, { group });
      setFolded((prev) => prev.filter((path) => path !== group));
    } catch (error) {
      tell(tr("移动连接失败：{{error}}", { error: String(error) }));
      localStorage.setItem(connectionOrderKey, JSON.stringify(connectionOrder));
    } finally {
      profileWrite.current = false;
      setSavingProfile(false);
    }
  }
  async function changeGroup(
    name: string,
    relocation?: { source: string; parent: string },
  ) {
    if (profileWrite.current) return;
    const source = relocation?.source ?? groupTarget;
    const deleting = !relocation && modal === "删除分组";
    const creating =
      !relocation && (modal === "新建分组" || modal === "新建子分组");
    const parent = relocation?.parent ?? (creating ? source : parentOf(source));
    if (
      relocation &&
      (parent === parentOf(source) ||
        parent === source ||
        parent.startsWith(source + "/"))
    )
      return;
    const dest = deleting ? parent : [parent, name].filter(Boolean).join("/");
    if (
      !deleting &&
      (!name || name.includes("/") || name === "根目录" || paths.has(dest))
    )
      return tell(tr("名称不能为空、包含 /、使用根目录或与同级分组重名"));
    const affected = (path: string) =>
      !creating && (path === source || path.startsWith(source + "/"));
    const move = (path: string) =>
      !affected(path)
        ? path
        : deleting
          ? parent
          : dest + path.slice(source.length);
    const next = deleting
      ? groups.filter((path) => !affected(path))
      : creating
        ? [...groups, dest]
        : relocation
          ? [
              ...groups.filter((path) => !affected(path)),
              ...groups.filter(affected).map(move),
            ]
          : groups.map(move);
    const changes = Object.fromEntries(
      connections
        .filter((item) => item.real && affected(item.group))
        .map((item) => [item.id, move(item.group)]),
    );
    profileWrite.current = true;
    setSavingProfile(true);
    const oldDemos = initial
      .map(({ id }) => ({ id, group: demoGroup(id) }))
      .filter((row) => affected(row.group));
    try {
      localStorage.setItem(groupsKey, JSON.stringify(next));
      for (const row of oldDemos)
        localStorage.setItem(demoKey(row.id), move(row.group));
      if (Object.keys(changes).length) await moveProfiles(changes);
      setConnections((prev) =>
        prev.map((item) =>
          affected(item.group) ? { ...item, group: move(item.group) } : item,
        ),
      );
      setCreatedGroups(next);
      setFolded((prev) =>
        prev.filter((path) => !affected(path) && !dest.startsWith(path + "/")),
      );
      dialog("");
    } catch (error) {
      tell(tr("保存分组失败：{{error}}", { error: String(error) }));
      localStorage.setItem(groupsKey, JSON.stringify(createdGroups));
      for (const row of oldDemos)
        localStorage.setItem(demoKey(row.id), row.group);
    } finally {
      profileWrite.current = false;
      setSavingProfile(false);
    }
  }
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
              failureHidden:
                item.failure?.detail === detail && item.failureHidden,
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
  function reportSubscriptions(
    profile: Connection,
    failures: SubscriptionFailure[],
  ) {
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
      const resolved = resolveSubscriptionsSafe(
        profile.subscriptions,
        profile.variables,
      );
      topics = resolved.active;
      skippedEnabled = resolved.skipped.filter((item) => item.subscription.enabled);
    } catch (error) {
      record(
        profile,
        "警告",
        tr("部分订阅解析失败，已跳过：{{error}}", { error: String(error) }),
      );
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
          const action = retries
            ? tr("第 {{retries}} 次自动重连", { retries })
            : tr("正在连接");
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
            sessions.current.delete(profile.id);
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
          setConnections((prev) => prev.map((item) => item.id === profile.id && item.failure
            ? { ...item, failure: { ...item.failure, retryAt: undefined } } : item));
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
    patchProfile(profile.id, { mqttState: "offline", online: false, connectionFailed: false, failure: undefined, rejectedTopics: [] });
  }
  async function retrySubscriptions(session: { id: string }) {
    subscriptionWrites.current.add(c.id);
    try {
      const failures = await setMQTTSubscriptions(session.id, filters(actualSubs));
      if (sessions.current.get(c.id) === session)
        reportSubscriptions(c, failures ?? []);
    } catch (error) {
      if (sessions.current.get(c.id) === session)
        tell(redact(String(error), c.password, c.path));
    } finally {
      subscriptionWrites.current.delete(c.id);
    }
  }
  async function reorderSubscriptions(subscriptions: Sub[]) {
    if (subscriptionWrites.current.has(c.id))
      return tell(tr("正在更新订阅，请稍候"));
    subscriptionWrites.current.add(c.id);
    try {
      if (c.real) await persistSubscriptions(c.id, subscriptions);
      else
        localStorage.setItem(
          `mqdesk.subscriptionOrder.${c.id}`,
          JSON.stringify(subscriptions.map((row) => row.topic)),
        );
      patch({ subscriptions });
    } catch (error) {
      tell(tr("保存订阅排序失败：{{error}}", { error: String(error) }));
    } finally {
      subscriptionWrites.current.delete(c.id);
    }
  }
  async function saveSubscriptions(
    subscriptions: Sub[],
    variables?: Variables,
  ) {
    let next: Sub[];
    let skippedEnabled: { subscription: Sub; error: string }[] = [];
    try {
      const resolved = resolveSubscriptionsSafe(
        subscriptions,
        variables ?? c.variables,
      );
      next = resolved.active;
      skippedEnabled = resolved.skipped.filter((item) => item.subscription.enabled);
    } catch (error) {
      return tell((error as Error).message);
    }
    const session = sessions.current.get(c.id);
    if (subscriptionWrites.current.has(c.id))
      return tell(tr("正在更新订阅，请稍候"));
    const action = variables ? tr("保存变量") : tr("保存订阅");
    subscriptionWrites.current.add(c.id);
    let applied = false;
    let failures: SubscriptionFailure[] = [];
    try {
      if (session) {
        failures = (await setMQTTSubscriptions(session.id, filters(next))) ?? [];
        applied = true;
      }
      if (c.real) {
        if (variables) await persistVariables(c.id, variables);
        else await persistSubscriptions(c.id, subscriptions);
      } else if (variables) {
        localStorage.setItem(
          `mqdesk.variables.${c.id}`,
          JSON.stringify(variables),
        );
      }
    } catch (error) {
      if (applied && session && sessions.current.get(c.id) === session) {
        try {
          await setMQTTSubscriptions(session.id, filters(actualSubs));
        } catch {
          stop(c, tr("恢复订阅失败，已断开连接"));
        }
      }
      const reason = tr("{{action}}失败：{{error}}", {
        action,
        error: redact(String(error), c.password, c.path),
      });
      record(c, "错误", reason);
      return tell(reason);
    } finally {
      subscriptionWrites.current.delete(c.id);
    }
    if (session && sessions.current.get(c.id) === session && (c.online || failures.length))
      reportSubscriptions(c, failures);
    record(
      c,
      "信息",
      ...subscriptionChanges(actualSubs, next, c.online, failures).slice(-1000),
    );
    if (skippedEnabled.length) {
      record(
        c,
        "警告",
        ...skippedEnabled.map((item) =>
          tr("暂不订阅 {{topic}}（{{error}}）", {
            topic: item.subscription.topic,
            error: item.error,
          }),
        ),
      );
      tell(
        skippedEnabled.length === 1
          ? tr("已保存；{{topic}} 缺少变量，暂不订阅（{{error}}）", {
              topic: skippedEnabled[0].subscription.topic,
              error: skippedEnabled[0].error,
            })
          : tr("已保存；{{count}} 个订阅缺少变量，暂不订阅", {
              count: skippedEnabled.length,
            }),
      );
    }
    if (variables) patch({ variables });
    else if (subscriptions.length < c.subscriptions.length)
      startTransition(() => patch({ subscriptions }));
    else patch({ subscriptions });
    if (!subscriptions.some((item) => item.enabled && item.topic === filter))
      filterBy("");
    close();
  }
  const nextRetry = Math.min(
    ...connections.map((item) => item.retryAt || Infinity),
  );
  useEffect(() => {
    if (!Number.isFinite(nextRetry)) return;
    const id = window.setTimeout(
      () => {
        const stamp = time();
        const nowMs = Date.now();
        setConnections((prev) =>
          prev.map((item) => {
            if (item.retryAt && item.retryAt <= nextRetry) {
              statsStore.setOnline(item.id, nowMs);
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
  const tell = (s: string) => {
    notice(<output key={performance.now()}>{s}</output>);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => notice(""), 2400);
  };
  function scheduleDraftSave(draft: Draft) {
    draftPending.current = { id: draft.profileId, draft };
    window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      void flushDraft();
    }, 300);
  }
  async function flushDraft() {
    window.clearTimeout(draftTimer.current);
    draftTimer.current = 0;
    const pending = draftPending.current;
    if (!pending) return;
    draftPending.current = null;
    const profile = connectionsRef.current.find(
      (item) => item.id === pending.id,
    );
    if (!profile) return;
    try {
      if (profile.real && isDesktop) await saveDraft(pending.draft);
      else saveBrowserDraft(pending.draft);
    } catch (error) {
      tell(tr("保存草稿失败：{{error}}", { error: String(error) }));
    }
  }
  useEffect(() => {
    let active = true;
    void loadFavorites()
      .then((items) => {
        if (active) setFavorites(items);
      })
      .catch((error) => {
        if (active)
          tell(tr("读取收藏失败：{{error}}", { error: String(error) }));
      });
    return () => {
      active = false;
    };
  }, []);
  const favoriteKey = (
    favorite: Pick<
      Favorite,
      | "profileId"
      | "topic"
      | "payload"
      | "payloadTemplate"
      | "qos"
      | "retain"
      | "format"
    >,
  ) =>
    JSON.stringify([
      favorite.profileId,
      favorite.topic,
      favorite.payload,
      favorite.payloadTemplate === true,
      favorite.qos,
      favorite.retain,
      favorite.format,
    ]);
  function favoriteFromComposer() {
    if (!c.target.trim() || /[+#\0]/.test(c.target))
      return tell(tr("发布主题不能为空或包含通配符"));
    setFavoriteDraft({
      topic: c.target,
      payload: c.body,
      payloadTemplate: c.payloadTemplate,
      qos: c.qos,
      retain: c.retain,
      format: c.format,
    });
  }
  function fillFromMessage(message: Message) {
    const draft = messageDraft(message);
    if (!draft) return tell(tr("原始消息内容缺失或损坏，已保留草稿"));
    notice(null);
    if (publishFolded) layout.change("normal");
    patch(draft);
    if (side.overlay) side.select(undefined);
    setUndoFill(snapshotDraft(c));
    setMessagePage("live");
    setEditorVersion((version) => version + 1);
  }
  function favoriteFromMessage(message: Message) {
    let format: PayloadFormat = message.binary ? "Hex" : "Text";
    try {
      JSON.parse(message.text);
      format = "JSON";
    } catch {}
    setFavoriteDraft({
      topic: message.topic,
      payload: displayPayload(message),
      qos: message.qos,
      retain: message.retain,
      format,
    });
  }
  async function saveFavoriteDraft(name: string, global: boolean) {
    if (!favoriteDraft || favoriteWrite.current) return false;
    const favorite: Favorite = {
      id: crypto.randomUUID(),
      profileId: global ? "" : c.id,
      ...favoriteDraft,
      name: name.trim() || favoriteDraft.topic,
      createdAt: Date.now(),
    };
    if (favorites.some((item) => favoriteKey(item) === favoriteKey(favorite))) {
      tell(tr("该收藏已存在"));
      return false;
    }
    favoriteWrite.current = true;
    try {
      await saveFavorite(favorite);
      setFavorites((prev) => [...prev, favorite]);
      tell(global ? tr("已保存为全局收藏") : tr("已保存收藏"));
      return true;
    } catch (error) {
      tell(tr("保存收藏失败：{{error}}", { error: String(error) }));
      return false;
    } finally {
      favoriteWrite.current = false;
    }
  }
  async function updateFavorite(favorite: Favorite) {
    if (favoriteWrite.current) return false;
    const normalized = {
      ...favorite,
      name: favorite.name.trim() || favorite.topic,
    };
    if (
      favorites.some(
        (item) =>
          item.id !== normalized.id &&
          favoriteKey(item) === favoriteKey(normalized),
      )
    ) {
      tell(tr("该收藏已存在"));
      return false;
    }
    favoriteWrite.current = true;
    try {
      await saveFavorite(normalized);
      setFavorites((prev) =>
        prev.map((item) => (item.id === normalized.id ? normalized : item)),
      );
      tell(tr("收藏已更新"));
      return true;
    } catch (error) {
      tell(tr("更新收藏失败：{{error}}", { error: String(error) }));
      return false;
    } finally {
      favoriteWrite.current = false;
    }
  }
  async function removeFavorite(id: string) {
    if (favoriteWrite.current) return false;
    favoriteWrite.current = true;
    try {
      await deleteFavorite(id);
      setFavorites((prev) => prev.filter((item) => item.id !== id));
      tell(tr("已删除收藏"));
      return true;
    } catch (error) {
      tell(tr("删除收藏失败：{{error}}", { error: String(error) }));
      return false;
    } finally {
      favoriteWrite.current = false;
    }
  }
  function applyFavorite(favorite: Favorite | QuickCommand) {
    if (publishFolded) layout.change("normal");
    patch({
      target: favorite.topic,
      body: favorite.payload,
      payloadTemplate: favorite.payloadTemplate === true,
      qos: favorite.qos,
      retain: favorite.retain,
      format: favorite.format,
    });
    tell(
      tr("已填充{{type}}「{{name}}」", {
        type: "profileId" in favorite ? tr("收藏") : tr("快捷指令"),
        name: favorite.name,
      }),
    );
  }
  const close = () => {
    if (!profileWrite.current && !subscriptionWrites.current.has(c.id))
      dialog("");
  };
  const switchTo = (id: string) => {
    void flushDraft();
    activeIdRef.current = id;
    select(id);
    setConnections((prev) =>
      prev.some((item) => item.id === id && item.unread > 0)
        ? prev.map((item) => (item.id === id ? { ...item, unread: 0 } : item))
        : prev,
    );
    setSubscriptionMenu(null);
    setSettingsOpen(false);
    setScheduledOpen(false);
    clearMessageFilters();
    setExpanded(new Set());
    pause(false);
    open(false);
    simulate(false);
  };
  const [density, setDensity] = useState(() => {
    const saved = localStorage.getItem("mqdesk.messageDensity");
    return saved === "compact" || saved === "relaxed" ? saved : "standard";
  });
  const readingPosition = useRef<{ id: string; offset: number } | null>(null);
  const backupPicker = useRef<HTMLInputElement>(null);
  function openSettings() {
    void flushDraft();
    open(false);
    setSettingsOpen(true);
  }
  async function changePreferences(next: Preferences) {
    localStorage.setItem("mqdesk.language", next.language);
    if (next.language !== i18n.language)
      void i18n.changeLanguage(next.language);
    if (isDesktop) await savePreferences(next);
    else {
      localStorage.setItem(preferencesKey, next.theme);
      localStorage.setItem(historyLimitKey, String(next.historyLimit));
    }
    pruneBrowserHistory(next.historyLimit);
    setPreferences(next);
  }
  async function addImportedProfiles(
    profiles: SavedProfile[],
    importedGroups: string[] = [],
    extras: Pick<
      ParsedBackup,
      "favorites" | "scheduledTasks" | "preferences" | "profileIdMap"
    > = {},
  ) {
    const next = [...new Set([...createdGroups, ...importedGroups])];
    if (importedGroups.length)
      localStorage.setItem(groupsKey, JSON.stringify(next));
    try {
      if (isDesktop && profiles.length) await importProfiles(profiles);
    } catch (error) {
      if (importedGroups.length)
        localStorage.setItem(groupsKey, JSON.stringify(createdGroups));
      throw error;
    }
    if (importedGroups.length) setCreatedGroups(next);
    setConnections((prev) => [
      ...prev,
      ...profiles.map((profile) => ({
        ...connection("", ""),
        ...profile,
        real: isDesktop,
      })),
    ]);
    setFolded([]);
    if (extras.favorites?.length) {
      const importedFavorites: Favorite[] = [];
      for (const favorite of extras.favorites) {
        const mapped = favorite.profileId
          ? extras.profileIdMap?.[favorite.profileId]
          : "";
        if (favorite.profileId && !mapped) continue;
        const nextFavorite: Favorite = {
          ...favorite,
          id: crypto.randomUUID(),
          profileId: mapped ?? "",
          createdAt: favorite.createdAt > 0 ? favorite.createdAt : Date.now(),
        };
        await saveFavorite(nextFavorite);
        importedFavorites.push(nextFavorite);
      }
      if (importedFavorites.length)
        setFavorites((prev) => [...prev, ...importedFavorites]);
    }
    if (extras.scheduledTasks?.length) {
      let imported = 0;
      for (const task of extras.scheduledTasks) {
        const profileId = extras.profileIdMap?.[task.profileId];
        if (!profileId) continue;
        const now = Date.now();
        const nextTask: ScheduledPublish = {
          ...task,
          id: crypto.randomUUID(),
          profileId,
          createdAt: task.createdAt > 0 ? task.createdAt : now,
          updatedAt: now,
        };
        if (isDesktop) await saveScheduledTask(nextTask);
        else saveLocalScheduledTask(nextTask);
        imported++;
      }
      if (imported) {
        if (isDesktop) setRealScheduled(await loadScheduledTasks(""));
        else setSimTasks(loadLocalScheduledTasks());
      }
    }
    if (extras.preferences) await changePreferences(extras.preferences);
  }
  const menuConnection =
    navMenu && "id" in navMenu
      ? connections.find((item) => item.id === navMenu.id)
      : undefined;
  async function copyAddress(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      tell(tr("已复制到剪贴板"));
    } catch {
      tell(tr("复制失败，请检查剪贴板权限"));
    }
  }
  async function cloneConnection(source: Connection) {
    const { id, client } = connection("", "");
    try {
      await addImportedProfiles([
        {
          ...profileSettings(source),
          id,
          client,
          name: tr("{{name}} 副本", { name: source.name }),
          password: source.password,
          subscriptions: source.subscriptions.map((s) => ({ ...s })),
        },
      ]);
      switchTo(id);
      tell(tr("已复制配置"));
    } catch (error) {
      tell(tr("复制配置失败：{{error}}", { error: String(error) }));
    }
  }
  async function removeConnection() {
    if (profileWrite.current) return;
    if (quickWrites.current.has(c.id)) return tell(tr("正在保存快捷指令，请稍候"));
    if (subscriptionWrites.current.has(c.id))
      return tell(tr("正在更新订阅，请稍候"));
    if (draftPending.current?.id === c.id) {
      draftPending.current = null;
      window.clearTimeout(draftTimer.current);
      draftTimer.current = 0;
    }
    profileWrite.current = true;
    setSavingProfile(true);
    try {
      if (c.real) await deleteProfile(c.id);
      else {
        deleteBrowserProfileData(c.id);
        setSimTasks(loadLocalScheduledTasks());
        if (initial.some((profile) => profile.id === c.id))
          localStorage.setItem(hiddenDemoKey(c.id), "1");
      }
      statsStore.deleteConnection(c.id);
      statsSeededRef.current.delete(c.id);
      try {
        localStorage.removeItem(presetKey(c.id));
      } catch {
        tell(tr("无法删除筛选方案"));
      }
      if (pins.includes(c.id)) {
        const next = togglePin(pins, c.id);
        setPins(next);
        try {
          localStorage.setItem(pinsKey, JSON.stringify(next));
        } catch (error) {
          tell(tr("保存排序失败：{{error}}", { error: String(error) }));
        }
      }
      stop(c);
      const remaining = connections.filter((profile) => profile.id !== c.id);
      setConnections((current) =>
        current.filter((profile) => profile.id !== c.id),
      );
      switchTo(remaining[0]?.id ?? "");
      dialog("");
      tell(tr("已删除连接"));
    } catch (error) {
      tell(tr("删除连接失败：{{error}}", { error: String(error) }));
    } finally {
      profileWrite.current = false;
      setSavingProfile(false);
    }
  }
  const { active: actualSubs, byTemplate: actualSubMap, skipped: skippedSubs } =
    useMemo(() => {
      try {
        return resolveSubscriptionsSafe(c.subscriptions, c.variables);
      } catch {
        // Older profiles may contain conflicting or invalid templates.
        const active: Sub[] = [];
        const byTemplate = new Map<string, string>();
        const skipped: { subscription: Sub; error: string }[] = [];
        for (const sub of c.subscriptions) {
          try {
            const topic = resolveTopic(sub.topic, c.variables, true);
            active.push({ ...sub, topic });
            byTemplate.set(sub.topic, topic);
          } catch (error) {
            skipped.push({ subscription: sub, error: (error as Error).message });
          }
        }
        return { active, byTemplate, skipped };
      }
    }, [c.subscriptions, c.variables]);
  const skippedSubMap = useMemo(
    () => new Map(skippedSubs.map((item) => [item.subscription.topic, item.error])),
    [skippedSubs],
  );
  const [subQuery, setSubQuery] = useState<string | null>(null);
  const [compactSubs, setCompactSubs] = useState(() => localStorage.getItem("mqdesk.compactSubs") !== "0");
  useEffect(() => setSubQuery(null), [c.id]);
  const shownSubs = useMemo(() => {
    const term = subQuery?.trim().toLowerCase();
    return term ? c.subscriptions.filter(s => [s.alias, s.topic, actualSubMap.get(s.topic)]
      .some(value => value?.toLowerCase().includes(term))) : c.subscriptions;
  }, [subQuery, c.subscriptions, actualSubMap]);
  const actualFilter = actualSubMap.get(filter);
  const target = useMemo(
    () => c.literalTopic ? { topic: c.target } : previewTopic(c.target, c.variables),
    [c.target, c.variables, c.literalTopic],
  );
  const sub = c.subscriptions[editing];
  const menuIndex = c.subscriptions.findIndex(
    (item) => item.topic === subscriptionMenu?.topic,
  );
  const menuSub = c.subscriptions[menuIndex];
  const payloadSize = useMemo(
    () => inputSize(c.format, c.body),
    [c.format, c.body],
  );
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
  const currentScheduled = (scheduledByProfile.get(c.id) ?? []).filter(
    (task) => task.enabled,
  );
  const nextScheduledAt = currentScheduled.reduce(
    (next, task) =>
      task.nextRun > 0 && (!next || task.nextRun < next) ? task.nextRun : next,
    0,
  );
  function toggleMessage(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (!next.delete(id)) next.add(id);
      if (next.size <= logLimit) return next;
      return new Set(c.logs.filter((m) => next.has(m.id)).map((m) => m.id));
    });
  }
  function clearMessageFilters() {
    filterBy("");
    search("");
    show("全部");
    setExclude("");
    setExcludeOpen(false);
    setMatchCase(false);
    setRegex(false);
  }
  const { search: matcher, revision, badQuery, badExclude, searching, timedOut } = useMessageSearch(
    { query, exclude, matchCase, regex }, receiveView, c.id, c.logs,
  );
  const scope = useMemo(() => (m: Message) =>
    (!filter || (!!actualFilter && matches(actualFilter, m.topic))) &&
    (direction === "全部" || m.sent === (direction === "发送")),
  [filter, actualFilter, direction]);
  const messageFilter = !!filter || direction !== "全部" || !!query || !!exclude;
  const visible = useMemo(
    () => messageFilter || matcher.asyncSearch ? c.logs.filter(m => scope(m) && matcher.matches(m)) : c.logs,
    [c.logs, messageFilter, scope, matcher, revision],
  );
  const [pendingMessages, setPendingMessages] = useState(0);
  // Count the complete incoming batch before retention trims it.
  const pausedView = useRef<{ id: string; scope: typeof scope; matcher: typeof matcher } | null>(null);
  useLayoutEffect(() => {
    pausedView.current = paused ? { id: c.id, scope, matcher } : null;
    setPendingMessages(0);
  }, [c.id, paused, scope, matcher]);
  const simulationTopic = (
    actualSubs.find(
      (s) => s.enabled && (!filter || s.topic === actualFilter),
    ) ?? actualSubs.find((s) => s.enabled)
  )?.topic.replace(/[+#]/g, "01");
  function insertSentBeforeEcho(previous: Message[], sent: Message) {
    const next = appendLiveMessages(previous, [sent]);
    const idx = next.length - 1;
    let target = idx;
    for (let i = idx - 1; i >= 0; i--) {
      const m = next[i];
      if (m.sent || m.stamp < sent.stamp) break;
      if (
        m.topic === sent.topic &&
        m.text === sent.text &&
        m.binary === sent.binary
      ) {
        target = i;
      }
    }
    if (target < idx) {
      next.splice(idx, 1);
      next.splice(target, 0, sent);
    }
    return next;
  }
  function appendTo(id: string, items: Message[], beforeEcho = false) {
    if (items.length) statsStore.recordMessages(id, items);
    const view = pausedView.current;
    if (view?.id === id) {
      const scoped = items.filter(view.scope);
      const add = (added: number) => {
        if (added && pausedView.current === view) setPendingMessages(count => count + added);
      };
      if (view.matcher.asyncSearch) view.matcher.scan(scoped, add);
      else add(scoped.filter(view.matcher.matches).length);
    }
    const received =
      id !== activeIdRef.current
        ? items.reduce((count, message) => count + (message.sent ? 0 : 1), 0)
        : 0;
    setConnections((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              logs: replayRate
                ? item.logs.concat(items).slice(-logLimit)
                : beforeEcho && items.length === 1 && items[0].sent
                  ? insertSentBeforeEcho(item.logs, items[0])
                  : appendLiveMessages(item.logs, items),
              totals: countMessages(items, item.totals),
              unread: received
                ? Math.min(1000, item.unread + received)
                : item.unread,
            }
          : item,
      ),
    );
  }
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
    const m: Message = {
      id: crypto.randomUUID(),
      topic: input.topic,
      qos: input.qos,
      retain: input.retain,
      ...simulatedPayload(input.format, input.payload),
      format: input.format,
      sent: true,
      stamp: time(),
    };
    const echo = resolveSubscriptionsSafe(
      profile.subscriptions,
      profile.variables,
    ).active.find((s) => s.enabled && matches(s.topic, input.topic));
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
    const profile = connectionsRef.current.find(
      (item) => item.id === task.profileId,
    );
    if (!profile || profile.real || !profile.online)
      throw new Error(tr("MQTT 连接已断开"));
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
    const flush = () => {
      void flushDraft();
    };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
      void flushDraft();
    };
  }, []);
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
              live: true, direction: "all", topic: "", from: 0, to: 0,
              before: 0, limit: liveMessageLimit,
            });
            restored.set(id, rows.reverse().map(({ id, timestamp, ...message }) => ({
              ...message, id: `archive-${id}`, stamp: time(new Date(timestamp)),
            })));
          } catch (error) {
            tell(tr("读取消息失败：{{error}}", { error: String(error) }));
          }
        }
        if (!active) return;
        const draftMap = new Map(
          drafts.map((draft) => [draft.profileId, draft]),
        );
        setConnections((prev) => [
          ...prev,
          ...profiles.map((profile) => {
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
          }),
        ]);
      })
      .then(() => { if (active) signalReady(); })
      .catch((error) => {
        if (active)
          tell(tr("读取连接配置失败：{{error}}", { error: String(error) }));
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
      setConnections((prev) =>
        prev.map((item) => {
          const source = demoNameSources[item.id];
          const name =
            source && matchesSource(item.name, source)
              ? tr(source)
              : item.name;
          const group = matchesSource(item.group, demoGroupSource)
            ? tr(demoGroupSource)
            : item.group;
          if (name === item.name && group === item.group) return item;
          if (source && group !== item.group)
            localStorage.setItem(demoKey(item.id), group);
          return { ...item, name, group };
        }),
      );
    };
    i18n.on("languageChanged", localizeDemoLabels);
    return () => {
      i18n.off("languageChanged", localizeDemoLabels);
    };
  }, []);
  useEffect(() => {
    if (!isDesktop) return;
    void loadPreferences()
      .then((loaded) => {
        const merged = { ...defaultPreferences, ...loaded };
        setPreferences(merged);
        if (merged.language !== i18n.language)
          void i18n.changeLanguage(merged.language);
      })
      .catch((error) =>
        tell(tr("读取设置失败：{{error}}", { error: String(error) })),
      );
  }, []);
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        preferences.theme === "system"
          ? dark.matches
            ? "dark"
            : "light"
          : preferences.theme;
    };
    apply();
    if (preferences.theme !== "system") return;
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [preferences.theme]);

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
  useEffect(() => {
    if (!auto || !c.online) return;
    if (!simulationTopic) {
      simulate(false);
      return;
    }
    return streamMessages(
      simulationTopic,
      replayRate,
      (items) => appendTo(c.id, items),
      () => {
        simulate(false);
        tell(tr("模拟推送已中断"));
      },
    );
  }, [auto, c.online, c.id, simulationTopic]);
  async function openHistory() {
    void flushDraft();
    dialog("发送历史");
    setHistoryEntries([]);
    setHistoryLoading(true);
    try {
      const items =
        c.real && isDesktop
          ? await loadPublishHistory(c.id)
          : browserPublishHistory(c.id, preferences.historyLimit);
      setHistoryEntries(items);
    } catch (error) {
      tell(tr("读取发送历史失败：{{error}}", { error: String(error) }));
      setHistoryEntries([]);
    } finally {
      setHistoryLoading(false);
    }
  }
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
          prev[task.id]
            ? { ...prev, [task.id]: { ...prev[task.id], nextRun: 0 } }
            : prev,
        );
        continue;
      }
      const profile = connectionsRef.current.find(
        (item) => item.id === task.profileId,
      );
      if (!profile || profile.real || !profile.online) {
        setSimStatus((prev) =>
          prev[task.id]
            ? { ...prev, [task.id]: { ...prev[task.id], nextRun: 0 } }
            : prev,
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
        const current = connectionsRef.current.find(
          (item) => item.id === task.profileId,
        );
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
  const [sendState, setSendState] = useState<"idle" | "pending" | "sent">(
    "idle",
  );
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
    () =>
      favorites.filter((item) => !item.profileId || item.profileId === c.id),
    [favorites, c.id],
  );
  const draftSaved = useMemo(() => availableFavorites.some(f =>
    f.topic === c.target && f.payload === c.body && f.format === c.format &&
    f.qos === c.qos && f.retain === c.retain && !!f.payloadTemplate === !!c.payloadTemplate
  ), [availableFavorites, c.target, c.body, c.format, c.qos, c.retain, c.payloadTemplate]);
  const [sendingFavorite, setSendingFavorite] = useState("");
  async function publish(
    input: Pick<
      Favorite,
      "topic" | "payload" | "payloadTemplate" | "format" | "qos" | "retain"
    >,
    literalTopic = false,
    source = "composer",
  ) {
    if (!c.online) throw new Error(tr("请先连接"));
    const topic = literalTopic ? validateTopic(input.topic) : resolveTopic(input.topic, c.variables);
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
    appendTo(c.id, [{ ...message, format: input.format }], true);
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
      else
        localStorage.setItem(
          `mqdesk.quick.${c.id}`,
          JSON.stringify(quickCommands),
        );
      patch({ quickCommands });
    } finally {
      quickWrites.current.delete(c.id);
    }
  }
  async function sendQuick(item: QuickCommand) {
    try {
      await publish(item, false, `quick:${item.id}`);
    } catch (error) {
      publishFailed(item.topic, error);
      throw error;
    }
  }
  async function sendFavorite(favorite: Favorite) {
    if (sendingFavorite || (favorite.profileId && favorite.profileId !== c.id))
      return;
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
    if (c.real)
      sendTimer.current = window.setTimeout(() => setSendState("pending"), 200);
    try {
      const result = await publish({
        topic: c.target,
        payload: c.body,
        payloadTemplate: c.payloadTemplate,
        format: c.format,
        qos: c.qos,
        retain: c.retain,
      }, c.literalTopic, "composer");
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
  const shortcutStateRef = useRef({
    c,
    settingsOpen,
    messagePage,
    profilesReady,
    query,
    visible,
    expanded,
    side,
    format,
    favoriteFromComposer,
    favoriteFromMessage,
    dialog,
    search,
    setExpanded,
    setSettingsOpen,
    setMessagePage,
    setPaletteOpen,
  });
  shortcutStateRef.current = {
    c,
    settingsOpen,
    messagePage,
    profilesReady,
    query,
    visible,
    expanded,
    side,
    format,
    favoriteFromComposer,
    favoriteFromMessage,
    dialog,
    search,
    setExpanded,
    setSettingsOpen,
    setMessagePage,
    setPaletteOpen,
  };
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const action = matchShortcutAction(event, macPlatform);
      if (!action || action === "send") return;
      const st = shortcutStateRef.current;
      const target = event.target instanceof Element ? event.target : null;
      const hasOpenOverlay = () =>
        !!document.querySelector(
          "dialog[open], :popover-open, .subscription-menu, .template-menu, .cm-tooltip-autocomplete",
        );

      if (action === "escape") {
        if (event.defaultPrevented || hasOpenOverlay()) return;
        if (st.settingsOpen) {
          event.preventDefault();
          st.setSettingsOpen(false);
          if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
          return;
        }
        if (st.messagePage !== "live") {
          event.preventDefault();
          st.setMessagePage("live");
          if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
          return;
        }
        if (st.side.enabled && st.side.selected) {
          // SideDetail handles closing its own panel and restoring focus.
          return;
        }
        if (st.expanded.size > 0) {
          event.preventDefault();
          st.setExpanded(new Set());
        }
        return;
      }

      // Block workspace shortcuts when any modal dialog or settings view is active.
      if (document.querySelector("dialog[open]") || st.settingsOpen) return;

      if (action === "quickPalette") {
        event.preventDefault();
        paletteReturnFocusRef.current =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        st.setPaletteOpen(true);
        return;
      }

      if (action === "newConnection") {
        if (!st.profilesReady) return;
        event.preventDefault();
        st.dialog("新建连接");
        return;
      }

      if (action === "search") {
        // Defer to editor's built-in search if one is active.
        if (
          target?.closest(".cm-editor") &&
          target.closest(".cm-editor")?.querySelector(".cm-search")
        )
          return;
        if (st.messagePage === "archive") {
          const input = document.querySelector<HTMLInputElement>(
            'input[data-archive-search="true"]',
          );
          if (input) {
            event.preventDefault();
            input.focus();
            input.select();
          }
          return;
        }
        if (liveSearchRef.current) {
          event.preventDefault();
          liveSearchRef.current.focus();
          liveSearchRef.current.select();
        }
        return;
      }

      if (action === "formatJson") {
        if (
          target?.closest(".publish .cm-editor") &&
          st.c.format === "JSON" &&
          st.c.body
        ) {
          event.preventDefault();
          st.format();
        }
        return;
      }

      if (action === "favorite") {
        if (target?.closest(".publish")) {
          event.preventDefault();
          st.favoriteFromComposer();
          return;
        }
        if (st.messagePage !== "live") return;
        if (target?.closest(".side-detail") && st.side.selected) {
          event.preventDefault();
          st.favoriteFromMessage(st.side.selected);
          return;
        }
        const rowId = target
          ?.closest("article[data-message-id]")
          ?.getAttribute("data-message-id");
        if (rowId) {
          const found = st.visible.find((m) => m.id === rowId);
          if (found) {
            event.preventDefault();
            st.favoriteFromMessage(found);
          }
        }
        return;
      }

      if (action === "navPrev" || action === "navNext") {
        if (st.messagePage !== "live" || !st.visible.length) return;
        if (
          target?.closest(
            "input, textarea, select, [contenteditable='true'], .cm-editor",
          )
        )
          return;
        const delta = action === "navNext" ? 1 : -1;
        const focusedId = target
          ?.closest("article[data-message-id]")
          ?.getAttribute("data-message-id");
        const activeId = st.side.enabled
          ? (st.side.selected?.id ?? focusedId)
          : focusedId;
        let idx = activeId
          ? st.visible.findIndex((m) => m.id === activeId)
          : -1;
        if (idx < 0) idx = delta > 0 ? 0 : st.visible.length - 1;
        else idx = Math.max(0, Math.min(st.visible.length - 1, idx + delta));
        const nextMsg = st.visible[idx];
        if (!nextMsg) return;
        event.preventDefault();
        if (st.side.enabled) st.side.select(nextMsg);
        const rowEl = document.querySelector<HTMLElement>(
          `article[data-message-id="${CSS.escape(nextMsg.id)}"]`,
        );
        rowEl?.scrollIntoView({ block: "nearest" });
        if (!st.side.enabled) {
          rowEl?.querySelector<HTMLButtonElement>("button.entry")?.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [macPlatform]);
  return (
    <>
      <div
        className={
          "shell " +
          (isDesktop ? "desktop-shell " : "") +
          (isMac ? "mac-shell " : "") +
          (hidden ? "hiddenSide " : "") +
          (drawer ? "drawer" : "")
        }
      >
        {isDesktop && <TitleBar onError={tell}>{updates.status}</TitleBar>}
        {updates.dialog}
        <button
          className="shade"
          aria-label={tr("收起侧栏")}
          onClick={() => open(false)}
        />
        <aside lang={i18n.language}>
          {!isDesktop && (
            <header className="brand">
              <span className="logo">
                <BrandMark />
              </span>
              MQ Desk
              <div className="grow" />
              <Icon
                title={tr("收起导航")}
                onClick={() => {
                  toggle(true);
                  open(false);
                }}
              >
                <PanelLeft />
              </Icon>
            </header>
          )}
          <section
            onKeyDown={(event) => {
              if (event.key === "Escape" && connectionQuery !== null && !event.nativeEvent.isComposing) {
                event.preventDefault();
                updateSearch(null);
              }
            }}
            style={
              connections.length && sidebarRatio
                ? sidebarSection(1 - sidebarRatio)
                : undefined
            }
          >
            <header className="connections-heading" {...(!filtering && rootDrop)}>
              {showRoot && !filtering ? (
                tr("移到根目录")
              ) : (
                <>{t("connections")}<small aria-live="polite">{count}</small>
                  <Icon title={tr("搜索连接")} active={connectionQuery !== null}
                    onClick={() => updateSearch(connectionQuery === null ? "" : null)}>
                    <Search />
                  </Icon>
                </>
              )}
              <div className="grow" />
              {isDesktop && (
                <Icon
                  title={tr("收起导航")}
                  onClick={() => {
                    toggle(true);
                    open(false);
                  }}
                >
                  <PanelLeft />
                </Icon>
              )}
              <button
                className="icon create-trigger"
                title={tr("新建")}
                aria-label={tr("新建")}
                popoverTarget="create-menu"
                disabled={!profilesReady}
              >
                <Plus />
              </button>
              <div id="create-menu" className="create-menu" popover="auto">
                {["新建连接", "新建分组"].map((action) => (
                  <button
                    key={action}
                    onClick={(event) => {
                      event.currentTarget.parentElement!.hidePopover();
                      setGroupTarget("");
                      dialog(action);
                    }}
                  >
                    {action === "新建连接" ? <Server /> : <FolderOpen />}{" "}
                    {tr(action)}
                  </button>
                ))}
              </div>
              {connectionQuery !== null && (
                <label className="search connection-search">
                  <input
                    autoFocus
                    ref={searchInput}
                    aria-label={tr("搜索连接")}
                    placeholder={tr("名称、主机或 Client ID")}
                    value={connectionQuery}
                    onChange={(event) => updateSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      if (results.length && event.key === "Enter") {
                        event.preventDefault();
                        switchTo(highlighted ?? results[0].id);
                      } else if (results.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
                        event.preventDefault();
                        const step = event.key === "ArrowDown" ? 1 : -1;
                        const start = cursor < 0 && step < 0 ? 0 : cursor;
                        setCursor((start + step + results.length) % results.length);
                      }
                    }}
                  />
                  <Icon title={tr("清空搜索")} onClick={() => { updateSearch(""); searchInput.current?.focus(); }}><X /></Icon>
                </label>
              )}
            </header>
            {filtering && !count && <p role="status">{tr("没有匹配的连接")}</p>}
            {sections.map(({ group, pinned, collapsed, items }) => (
                <Fragment key={pinned ? "pins" : "group:" + group}>
                  {group && (
                    <button
                      className="folder"
                      {...(!filtering && sortable(
                        `folder:${parentOf(group)}`,
                        group,
                        groups,
                        (path) => path,
                        (next) => saveOrder(groupsKey, next, setCreatedGroups),
                        group,
                      ))}
                      style={{
                        paddingLeft: 7 + 16 * (group.split("/").length - 1),
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setGroupTarget(group);
                        setNavMenu({
                          group,
                          anchor: event.currentTarget,
                          x: event.clientX,
                          y: event.clientY,
                        });
                      }}
                      aria-expanded={!collapsed}
                      aria-disabled={filtering}
                      onClick={() =>
                        !filtering && setFolded((current) =>
                          current.includes(group)
                            ? current.filter((name) => name !== group)
                            : [...current, group],
                        )
                      }
                    >
                      <ChevronRight />
                      <FolderOpen />{" "}
                      <span title={group}>{group.split("/").at(-1)}</span>
                    </button>
                  )}
                  <div
                    className="group-connections"
                    inert={collapsed}
                    aria-hidden={collapsed}
                  >
                    <div>
                      {items.map((item) => {
                          const scheduledCount = (
                            scheduledByProfile.get(item.id) ?? []
                          ).filter((task) => task.enabled).length;
                          const unreadLabel =
                            item.unread > 999 ? "999+" : String(item.unread);
                          return (
                            <button
                              key={item.id}
                              {...(!filtering && !pinned && connectionRow(item.id, group))}
                              aria-label={item.name}
                              aria-description={item.failure ? tr("失败详情") : undefined}
                              title={pinned ? item.group || tr("根目录") : undefined}
                              className={
                                "nav " +
                                (highlighted === item.id ? "search-hit " : "") +
                                (group ? "" : "root-connection ") +
                                (c.id === item.id ? "chosen" : "")
                              }
                              style={
                                group
                                  ? {
                                      paddingLeft:
                                        7 + 16 * group.split("/").length,
                                    }
                                  : undefined
                              }
                              onContextMenu={(event) => {
                                event.preventDefault();
                                setNavMenu({
                                  id: item.id,
                                  anchor: event.currentTarget,
                                  x: event.clientX,
                                  y: event.clientY,
                                });
                              }}
                              onClick={() => {
                                switchTo(item.id);
                                if (item.failure) patchProfile(item.id, { failureHidden: false });
                              }}
                            >
                              {pinned ? <Pin /> : <Server />}
                              <span>{item.name}
                                {pinned && <small className="pin-path">{item.group || tr("根目录")}</small>}
                              </span>
                              {item.unread > 0 && (
                                <small
                                  className="unread-nav-badge"
                                  title={tr("{{count}} 条未读消息", {
                                    count: unreadLabel,
                                  })}
                                >
                                  {unreadLabel}
                                </small>
                              )}
                              {scheduledCount > 0 && (
                                <small
                                  className={
                                    "scheduled-nav-badge" +
                                    (item.online ? " active" : "")
                                  }
                                  title={
                                    item.online
                                      ? tr("{{count}} 个定时任务运行中", {
                                          count: scheduledCount,
                                        })
                                      : tr(
                                          "{{count}} 个定时任务等待连接",
                                          { count: scheduledCount },
                                        )
                                  }
                                >
                                  <Clock />
                                  {scheduledCount}
                                </small>
                              )}
                              {item.failure && <small className="failure-toggle">{tr("失败详情")}</small>}
                              <i className={statusClass(item)} />
                            </button>
                          );
                        })}
                    </div>
                  </div>
                </Fragment>
              ))}
          </section>
          {connections.length > 0 && (
            <>
              <div
                className="sidebar-splitter"
                role="separator"
                aria-label={tr("调整连接和订阅高度")}
                title={tr("拖动调整高度，双击恢复自动布局")}
                tabIndex={0}
                onPointerDown={(event) => {
                  if (event.button !== 0 || !event.isPrimary) return;
                  const bar = event.currentTarget;
                  dragOffset.current =
                    event.clientY - bar.getBoundingClientRect().top;
                  bar.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  const bar = event.currentTarget;
                  if (!bar.hasPointerCapture(event.pointerId)) return;
                  const delta =
                    event.clientY -
                    bar.getBoundingClientRect().top -
                    dragOffset.current;
                  if (Math.abs(delta) >= 1) resizeSidebar(bar, delta);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown")
                    return;
                  event.preventDefault();
                  resizeSidebar(
                    event.currentTarget,
                    event.key === "ArrowUp" ? -16 : 16,
                  );
                }}
                onDoubleClick={() => {
                  setSidebarRatio(null);
                  localStorage.removeItem(sidebarRatioKey);
                }}
              />
              <section
                className="subs" data-compact={compactSubs}
                style={sidebarRatio ? sidebarSection(sidebarRatio) : undefined}
              >
                <header>{t("ui.subscriptions")}<small>{c.subscriptions.length}</small>
                  <div className="grow" />
                  <Icon title={tr("搜索订阅")} active={subQuery !== null}
                    onClick={() => setSubQuery(subQuery === null ? "" : null)}><Search /></Icon>
                  <Icon title={compactSubs ? tr("双行显示订阅") : tr("单行显示订阅")}
                    onClick={() => {
                      localStorage.setItem("mqdesk.compactSubs", compactSubs ? "0" : "1");
                      setCompactSubs(!compactSubs);
                    }}>{compactSubs ? <Rows2 /> : <Rows3 />}</Icon>
                  <Icon
                    title={tr("添加订阅")}
                    onClick={() => {
                      edit(-1);
                      dialog("添加订阅");
                    }}
                  >
                    <Plus />
                  </Icon>
                  {subQuery !== null && <div className="search sub-search">
                    <input type="search" autoFocus aria-label={tr("搜索订阅")} placeholder={tr("主题或别名")}
                      value={subQuery} onChange={e => setSubQuery(e.target.value)}
                      onKeyDown={e => {
                        if(e.key === "Escape" && !e.nativeEvent.isComposing){
                          e.preventDefault(); e.stopPropagation(); setSubQuery(null);
                        }
                      }}/>
                    <Icon title={tr("关闭搜索")} onClick={() => setSubQuery(null)}><X /></Icon>
                  </div>}
                </header>
                {!!c.subscriptions.length && !shownSubs.length && <EmptyState icon={Search} title={tr("没有匹配的订阅")}>
                  <button className="link" onClick={() => setSubQuery("")}>{tr("清空搜索")}</button>
                </EmptyState>}
                {shownSubs.map((s) => (
                  <ViewTransition
                    key={s.topic}
                    enter="side-row"
                    exit="side-row"
                    update="none"
                  >
                    <div
                      {...sortable(
                        `subscription:${c.id}`,
                        s.topic,
                        c.subscriptions,
                        (row) => row.topic,
                        reorderSubscriptions,
                      )}
                      className={
                        "subscription " + (filter === s.topic ? "chosen" : "")
                      }
                      onContextMenu={(event) => {
                        event.preventDefault();
                        const anchor =
                          event.currentTarget.querySelector("button")!;
                        const bounds = anchor.getBoundingClientRect();
                        setSubscriptionMenu({
                          topic: s.topic,
                          anchor,
                          x: event.clientX || bounds.left,
                          y: event.clientY || bounds.bottom,
                        });
                      }}
                    >
                      <button
                        className="grow"
                        title={
                          s.topic.includes("${")
                            ? `${s.topic} → ${actualSubMap.get(s.topic) ?? skippedSubMap.get(s.topic) ?? tr("请配置变量")}`
                            : s.topic
                        }
                        onClick={() => {
                          setMessagePage("live");
                          filterBy(filter === s.topic ? "" : s.topic);
                          open(false);
                        }}
                      >
                        {s.enabled && c.rejectedTopics.includes(actualSubMap.get(s.topic) ?? s.topic)
                          ? <CircleAlert className="sub-error" />
                          : <i style={{ background: s.enabled ? s.color : "transparent" }} data-disabled={!s.enabled} />}
                        <span className="sub-name"><bdi>{s.alias || s.topic}</bdi></span>
                        <small title={tr("QoS {{qos}}", { qos: s.qos })}>
                          {!s.enabled ? tr("已禁用")
                            : c.rejectedTopics.includes(actualSubMap.get(s.topic) ?? s.topic) ? tr("订阅失败")
                            : skippedSubMap.has(s.topic) ? tr("待设变量")
                            : compactSubs ? `Q${s.qos}` : tr("QoS {{qos}}", { qos: s.qos })}
                        </small>
                      </button>
                      <button
                        className="icon"
                        title={tr("订阅操作 {{topic}}", {
                          topic: s.topic,
                        })}
                        aria-label={tr("订阅操作 {{topic}}", {
                          topic: s.topic,
                        })}
                        aria-haspopup="menu"
                        aria-expanded={subscriptionMenu?.topic === s.topic}
                        onClick={(event) => {
                          const anchor = event.currentTarget;
                          const bounds = anchor.getBoundingClientRect();
                          setSubscriptionMenu({
                            topic: s.topic,
                            anchor,
                            x: bounds.right,
                            y: bounds.bottom,
                          });
                        }}
                      >
                        <Ellipsis />
                      </button>
                    </div>
                  </ViewTransition>
                ))}
                {!c.subscriptions.length && (
                  <EmptyState icon={Radio} title={tr("暂无订阅")}>
                  <button
                    className="link"
                    onClick={() => {
                      edit(-1);
                      dialog("添加订阅");
                    }}
                  >
                    {tr("添加第一条订阅")}
                  </button>
                  </EmptyState>
                )}
              </section>
              {!c.real && (
                <footer>
                  <Radio /> <span>{tr("本地模拟")}</span>
                  <div className="grow" />
                  <button
                    className="link"
                    disabled={!c.online}
                    onClick={() => {
                      statsStore.recordUnexpectedDisconnect(c.id);
                      record(
                        c,
                        "警告",
                        c.autoReconnect
                          ? tr("模拟网络中断，{{interval}} 秒后重连", {
                              interval: c.interval,
                            })
                          : tr("模拟网络中断，自动重连已关闭"),
                      );
                      patch({
                        online: false,
                        retryAt: c.autoReconnect
                          ? Date.now() + Number(c.interval) * 1000
                          : 0,
                      });
                      tell(
                        c.autoReconnect
                          ? tr("模拟网络中断，{{interval}} 秒后重连", {
                              interval: c.interval,
                            })
                          : tr("模拟网络中断，自动重连已关闭"),
                      );
                    }}
                  >
                    {tr("模拟掉线")}
                  </button>
                  <button
                    className="link"
                    disabled={
                      !c.online || !c.subscriptions.some((s) => s.enabled)
                    }
                    onClick={() => simulate(!auto)}
                  >
                    {auto ? tr("停止推送") : tr("模拟推送")}
                  </button>
                </footer>
              )}
            </>
          )}
          <button className="sidebar-settings" title={t("settings")} onClick={openSettings}>
            <SettingsIcon /> {t("settings")}
          </button>
        </aside>
        {navMenu && "group" in navMenu && (
          <ContextMenu
            target={navMenu}
            label={tr("分组操作 {{group}}", { group: navMenu.group })}
            dismiss={() => setNavMenu(null)}
            items={[
              [<Server />, tr("新建连接"), () => dialog("新建连接")],
              [
                <FolderPlus />,
                tr("新建子分组"),
                () => dialog("新建子分组"),
              ],
              [
                <SquarePen />,
                tr("重命名"),
                () => dialog("重命名分组"),
              ],
              [
                <Trash2 />,
                tr("删除分组"),
                () => dialog("删除分组"),
                true,
              ],
            ]}
          />
        )}
        {navMenu && menuConnection && (
          <ContextMenu
            target={navMenu}
            label={tr("连接操作 {{name}}", { name: menuConnection.name })}
            dismiss={() => setNavMenu(null)}
            items={[
              [
                <Link />,
                tr("复制链接"),
                () => copyAddress(brokerAddress(menuConnection)),
              ],
              [<Copy />, tr("复制Host"), () => copyAddress(menuConnection.host)],
              [
                pins.includes(menuConnection.id) ? <PinOff /> : <Pin />,
                pins.includes(menuConnection.id) ? tr("取消置顶") : tr("置顶"),
                () => saveOrder(pinsKey, togglePin(pins, menuConnection.id), setPins),
              ],
              [<Copy />, tr("复制配置"), () => cloneConnection(menuConnection)],
              [
                <SquarePen />,
                tr("编辑"),
                () => {
                  switchTo(menuConnection.id);
                  dialog("连接设置");
                },
              ],
              [
                <Trash2 />,
                tr("删除"),
                () => {
                  switchTo(menuConnection.id);
                  dialog("删除连接");
                },
                true,
              ],
            ]}
          />
        )}
        {subscriptionMenu && menuSub && (
          <SubscriptionMenu
            target={subscriptionMenu}
            enabled={menuSub.enabled}
            copy={() => void copyAddress(menuSub.topic)}
            dismiss={() =>
              setSubscriptionMenu((current) =>
                current === subscriptionMenu ? null : current,
              )
            }
            edit={() => {
              edit(menuIndex);
              dialog("编辑订阅");
            }}
            toggle={() =>
              void saveSubscriptions(
                c.subscriptions.map((item) =>
                  item === menuSub ? { ...item, enabled: !item.enabled } : item,
                ),
              )
            }
            remove={() =>
              void saveSubscriptions(
                c.subscriptions.filter((item) => item !== menuSub),
              )
            }
          />
        )}
        <main ref={side.main} data-density={density} className={split ? 'split-details' : undefined}
          data-publish={layout.mode}
          style={{
            gridTemplateColumns: split ? `minmax(0, 1fr) 12px ${side.width}px` : undefined,
            "--publish-height": layout.height ? layout.height + "px" : undefined,
          } as React.CSSProperties}>
          {settingsOpen && (
            <section className="panel workspace-page settings-page" aria-label={t("settings")}>
              <header>
                <Icon title={tr("返回工作台")} onClick={() => setSettingsOpen(false)}>
                  <ArrowLeft />
                </Icon>
                <h2>{t("settings")}</h2>
              </header>
              <Settings
                updates={updates.settings}
                picker={backupPicker}
                groups={groups.filter(
                  (group) =>
                    !showDemos ||
                    createdGroups.includes(group) ||
                    !matchesSource(group, demoGroupSource),
                )}
                density={density}
                onDensityChange={value => {
                  const list = document.querySelector('.message-panel .messages');
                  if (list) {
                    const top = list.getBoundingClientRect().top;
                    const row = Array.from(list.querySelectorAll<HTMLElement>('article, details'))
                      .find(item => item.getBoundingClientRect().bottom > top);
                    if (row?.dataset.messageId && paused) {
                      readingPosition.current = { id: row.dataset.messageId, offset: top - row.getBoundingClientRect().top };
                    } else if (row?.tagName === 'DETAILS') {
                      const before = row.getBoundingClientRect().top;
                      requestAnimationFrame(() => { list.scrollTop += row.getBoundingClientRect().top - before; });
                    }
                  }
                  localStorage.setItem("mqdesk.messageDensity", value);
                  setDensity(value);
                }}
                preferences={preferences}
                tolerant={tolerant}
                onToleranceChange={(enabled) => {
                  localStorage.setItem(tolerantKey, String(enabled));
                  setTolerant(enabled);
                }}
                onPreferencesChange={changePreferences}
                profiles={connections
                  .filter(
                    (profile) =>
                      !initial.some((demo) => demo.id === profile.id),
                  )
                  .map((profile) => ({
                    ...profileSettings(profile),
                    password: profile.password,
                    subscriptions: profile.subscriptions,
                  }))}
                favorites={favorites}
                scheduledTasks={isDesktop ? realScheduled : simTasks}
                onImport={(backup) =>
                  addImportedProfiles(backup.profiles, backup.groups, backup)
                }
                version={version}
                tell={tell}
              />
            </section>
          )}
          {!connections.length ? (
            <section className="panel workspace-page">
              <header className="welcome-header">
                <button
                  className="mobile"
                  aria-label={tr("打开导航")}
                  onClick={() => open(!drawer)}
                >
                  <Menu />
                </button>
                {hidden && (
                  <button
                    className="desktop"
                    aria-label={tr("展开导航")}
                    onClick={() => toggle(false)}
                  >
                    <PanelLeft />
                  </button>
                )}
              </header>
              {profilesReady && (
                <div className="welcome">
                  <BrandMark />
                  <h1>{t("welcome")}</h1>
                  <p>{t("welcomeHint")}</p>
                  <div className="welcome-actions">
                    <button
                      className="btn primary"
                      onClick={() => {
                        setGroupTarget("");
                        dialog("新建连接");
                      }}
                    >
                      <Plus /> {t("newConnection")}
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        flushSync(openSettings);
                        const picker = backupPicker.current;
                        picker?.parentElement?.scrollIntoView({ block: "center" });
                        picker?.click();
                      }}
                    >
                      <Download /> {t("backup.import")}
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : (
            <>
              <header className="connection">
                <button
                  className="mobile"
                  onClick={() => {
                    toggle(false);
                    open(true);
                  }}
                  aria-label={tr("打开导航")}
                >
                  <Menu />
                </button>
                {hidden && (
                  <button
                    className="desktop"
                    onClick={() => toggle(false)}
                    aria-label={tr("展开导航")}
                  >
                    <PanelLeft />
                  </button>
                )}
                <div className="connection-info grow min-w-0">
                  <div className="name">
                    <h1 title={c.name}>{c.name}</h1>
                    <b className={c.online ? "online" : ""}>
                      <i className={statusClass(c)} />
                      {c.online
                        ? tr("已连接")
                        : c.retryAt || c.mqttState === "retrying"
                          ? tr("等待重连")
                          : c.mqttState === "connecting"
                            ? tr("连接中")
                            : c.connectionFailed
                              ? tr("连接失败")
                              : tr("未连接")}
                    </b>
                    {c.failure && (
                      <button className="failure-toggle" aria-expanded={!c.failureHidden}
                        aria-label={tr("失败详情") + " ×" + c.failure.count}
                        title={tr("失败详情") + " ×" + c.failure.count}
                        aria-controls={c.failureHidden ? undefined : "connection-failure"}
                        onClick={() => patch({ failureHidden: !c.failureHidden })}>
                        <CircleAlert /><span>{tr("失败详情")} ×{c.failure.count}</span>
                      </button>
                    )}
                  </div>
                  <div className="broker-info">
                    <button className="broker-link"
                      title={brokerAddress(c)}
                      aria-label={tr("复制链接") + " " + brokerAddress(c)}
                      onClick={() => copyAddress(brokerAddress(c))}>
                      {brokerAddress(c, false).replace(/^mqtt:\/\//, "")}
                    </button>
                    <span className="broker-version">· MQTT {c.version}</span>
                  </div>
                </div>
                <button
                  ref={statsButtonRef}
                  type="button"
                  className="stats stats-trigger"
                  aria-haspopup="dialog"
                  aria-expanded={statsOpen}
                  title={tr("查看消息统计详情")}
                  onClick={() => setStatsOpen(true)}
                >
                  <ArrowDownLeft />{t("ui.received")}<strong>{c.totals.rx}</strong> {c.totals.rxBytes} B
                  <em />
                  <ArrowUpRight />{t("ui.send")}<strong>{c.totals.tx}</strong> {c.totals.txBytes} B
                </button>
                <button
                  className="variables-button"
                  title={tr("连接变量")}
                  aria-label={tr("连接变量")}
                  onClick={() => dialog("连接变量")}
                >
                  <Braces />
                  <span>{t("ui.variables")}</span>
                  {Object.keys(c.variables).length || null}
                </button>
                <Icon title={tr("连接设置")} onClick={() => dialog("连接设置")}>
                  <SlidersHorizontal />
                </Icon>
                <button
                  className={c.online ? "btn red" : "btn primary"}
                  onClick={() => {
                    if (c.real) {
                      if (subscriptionWrites.current.has(c.id))
                        return tell(tr("正在更新订阅，请稍候"));
                      if (sessions.current.has(c.id))
                        stop(
                          c,
                          c.online
                            ? tr("手动断开连接")
                            : c.mqttState === "retrying"
                              ? tr("取消重连")
                              : tr("取消连接"),
                        );
                      else start(c);
                      return;
                    }
                    record(
                      c,
                      "信息",
                      c.online
                        ? tr("手动断开模拟连接")
                        : c.retryAt
                          ? tr("取消重连")
                          : tr("模拟连接成功"),
                    );
                    const nextOnline = !c.online && !c.retryAt;
                    if (nextOnline) statsStore.setOnline(c.id);
                    else statsStore.setManualOffline(c.id);
                    patch({ online: nextOnline, retryAt: 0 });
                    simulate(false);
                  }}
                >
                  <Power />
                  {c.online
                    ? tr("断开")
                    : c.retryAt || c.mqttState === "retrying"
                      ? tr("取消重连")
                      : c.mqttState === "connecting"
                        ? tr("取消连接")
                        : tr("连接")}
                </button>
              </header>
              <section className="panel message-panel">
                <nav className="message-pages">
                  {(["live", "archive", "events"] as const).map((page) => (
                    <button key={page} aria-pressed={messagePage === page}
                      onClick={() => {
                        if (page !== messagePage) side.select(undefined);
                        setMessagePage(page);
                      }}>
                      {page === "live" ? t("ui.messageHistory") : page === "archive" ? t("ui.history") : t("connectionLog")}
                    </button>
                  ))}
                  {isMessagePage && <button className="mode-toggle"
                    title={side.enabled ? tr("行内展开") : tr("右侧详情")}
                    aria-label={side.enabled ? tr("行内展开") : tr("右侧详情")}
                    onClick={side.toggle}><PanelRight /><span>{side.enabled ? tr("行内展开") : tr("右侧详情")}</span></button>}
                </nav>
              {c.failure && !c.failureHidden && (
                <FailureSummary key={c.id} failure={c.failure} name={redact(c.name, c.password, c.path)}
                  connecting={c.mqttState === "connecting" || subscriptionWrites.current.has(c.id)}
                  edit={() => dialog("连接设置")}
                  logs={() => { setMessagePage("events"); patch({ failureHidden: true }); }}
                  stop={() => stop(c, tr("取消重连"))}
                  retry={() => {
                    if (subscriptionWrites.current.has(c.id)) return;
                    const session = sessions.current.get(c.id);
                    if (c.failure?.attempt && session) {
                      void retryMQTT(session.id, c.failure.attempt).catch(() => tell(tr("重试失败")));
                    } else if (session && c.online && c.failure?.topics) {
                      void retrySubscriptions(session);
                    } else if (!session) start(c);
                  }} />
              )}
              {messagePage === "archive" ? (
                <MessageArchive key={c.id} profileId={c.id} name={c.name}
                  maximize={() => side.setExpanded(true)}
                  sideMode={side.enabled} selectedId={side.selected?.id} select={side.select}
                  fill={fillFromMessage} real={c.real} logs={c.logs} defaultView={receiveView}
                  tolerant={tolerant} tell={tell} />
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
                      <span className="match-count" title={tr("匹配 {{shown}} / 共 {{total}} 条", { shown: visible.length, total: c.logs.length })}>
                        <span>{tr("匹配 {{shown}} / 共 {{total}} 条", { shown: visible.length, total: c.logs.length })}</span>
                        <span>{visible.length} / {c.logs.length}</span>
                      </span>
                      {(messageFilter || matchCase || regex) && (
                        <button className="icon clear-filters" title={tr("清除全部筛选")} aria-label={tr("清除全部筛选")} onClick={clearMessageFilters}><FilterX /></button>
                      )}
                    </div>
                    <div className="grow" />
                    <select
                      aria-label={t("receiveEncoding")}
                      title={t("receiveEncoding")}
                      value={receiveView}
                      onChange={(e) => {
                        const view = e.target.value as View;
                        setReceiveView(view);
                        localStorage.setItem(receiveViewKey, view);
                      }}
                    >
                      {views.map((v) => <option key={v} value={v}>{viewLabel(v)}</option>)}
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
                          if (
                            e.key === "Escape" &&
                            query &&
                            !e.nativeEvent.isComposing
                          ) {
                            e.preventDefault();
                            e.stopPropagation();
                            search("");
                          }
                        }}
                      />
                      <button className={matchCase ? "icon active" : "icon"}
                        title={tr("区分大小写")} aria-label={tr("区分大小写")} aria-pressed={matchCase}
                        onClick={() => setMatchCase(!matchCase)}>Aa</button>
                      <button className={regex ? "icon active" : "icon"}
                        title={tr("正则表达式")} aria-label={tr("正则表达式")} aria-pressed={regex}
                        onClick={() => setRegex(!regex)}>.*</button>
                    </div>
                    <button className={excludeOpen || exclude ? "icon active" : "icon"}
                      title={tr("内容排除")} aria-label={tr("内容排除")} aria-expanded={excludeOpen}
                      onClick={() => setExcludeOpen(!excludeOpen)}><ListFilter /></button>
                    <FilterPresets key={c.id} id={c.id} subscriptions={actualSubMap}
                      current={{ filter, direction, query, exclude, matchCase, regex }}
                      invalid={badQuery || badExclude || timedOut || (!!filter && !actualFilter)}
                      apply={preset => {
                        filterBy(preset.filter);
                        show(preset.direction);
                        search(preset.query);
                        setExclude(preset.exclude);
                        setExcludeOpen(!!preset.exclude);
                        setMatchCase(preset.matchCase);
                        setRegex(preset.regex);
                      }} />
                    <div className="stream-controls">
                      <button className="follow-toggle" data-paused={!!paused}
                        title={paused ? tr("恢复跟随") : tr("暂停滚动")}
                        aria-label={paused ? tr("恢复跟随") : tr("暂停滚动")}
                        onClick={() => pause(paused ? false : "manual")}>
                        {paused ? <Play /> : <Pause />}
                        <span>{paused ? tr("已暂停") : tr("跟随中")}</span>
                      </button>
                      <button className="icon" title={tr("更多消息操作")} aria-label={tr("更多消息操作")}
                        popoverTarget="message-actions" onClick={event => {
                          const rect = event.currentTarget.getBoundingClientRect();
                          const menu = document.getElementById("message-actions")!;
                          menu.style.right = window.innerWidth - rect.right + "px";
                          menu.style.top = rect.bottom + 4 + "px";
                        }}>
                        <Ellipsis />
                      </button>
                      <div id="message-actions" popover="auto" className="create-menu">
                        <button onClick={event => {
                          event.currentTarget.parentElement!.hidePopover();
                          dialog("清空记录");
                        }}><Trash2 /> {t("ui.clearRecords")}</button>
                      </div>
                    </div>
                  </header>
                  <div className="message-filters">
                    {filter && <button className="chip" onClick={() => filterBy("")}>
                      <span>{actualFilter ?? filter}</span><X />
                    </button>}
                    {excludeOpen ? (
                      <label className="search">
                        <input autoFocus type="search" aria-invalid={badExclude} aria-label={tr("内容排除")}
                          placeholder={tr("隐藏正文包含该内容的消息")} value={exclude}
                          onChange={(e) => setExclude(e.target.value)} />
                      </label>
                    ) : exclude && (
                      <button className="chip" title={exclude} onClick={() => setExclude("")}>
                        <span>{tr("内容排除")} · {exclude}</span><X />
                      </button>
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
                    density={density}
                    readingPosition={readingPosition}
                    maximize={() => side.setExpanded(true)}
                    sideMode={side.enabled}
                    selectedId={side.selected?.id}
                    select={side.select}
                    messages={visible}
                    matcher={matcher}
                    clearFilters={clearMessageFilters}
                    receiveView={receiveView}
                    searchStatus={searching ? tr("正在搜索…") : timedOut ? "" : undefined}
                    hasLogs={c.logs.length > 0}
                    emptyState={
                      !c.online ? <EmptyState icon={Power} title={tr("未连接")}>{tr("连接后可查看实时消息")}</EmptyState>
                      : !c.subscriptions.length ? <EmptyState icon={Radio} title={tr("暂无订阅")}>
                        <button className="link" onClick={() => {edit(-1);dialog("添加订阅")}}>{tr("订阅主题")}</button>
                      </EmptyState>
                      : <EmptyState title={tr("等待消息")}>{tr("收到或发送的消息将在这里显示")}</EmptyState>
                    }
                    paused={paused}
                    pause={pause}
                    tolerant={tolerant}
                    expanded={expanded}
                    toggleMessage={toggleMessage}
                    colorFor={(topic) =>
                      actualSubs.find((s) => matches(s.topic, topic))?.color ||
                      "#8c98ac"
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
              <div
                className="panel-splitter"
                role="separator"
                aria-label={tr("调整消息记录和发布消息高度")}
                tabIndex={0}
                {...layout.splitter}
              />
              <section
                className="panel publish" aria-label={t("ui.publishMessage")}
                onKeyDownCapture={(event) => {
                  if (publishFolded || !event.currentTarget.contains(event.target as Node))
                    return;
                  if (
                    (event.ctrlKey || event.metaKey) &&
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!event.repeat) send();
                  }
                }}
              >
                {publishFolded && (
                  <div className="publish-summary">
                    <button aria-label={tr("展开发送区")} aria-expanded={false}
                      onClick={() => layout.change("normal")}>
                      <ChevronUp />{t("ui.publishMessage")}
                      <code>{c.target}</code><small>{c.format} · {payloadSize}</small>
                    </button>
                    <button className="quick-toggle" aria-label={tr("快捷指令")}
                      title={tr("快捷指令")} onClick={() => {
                        layout.change("normal");
                        toggleQuick(true);
                      }}>
                      <Zap /><span>{tr("快捷")}</span>
                    </button>
                  </div>
                )}
                <header>
                  <Icon title={tr("折叠发送区")} onClick={() => layout.change("folded")}><ChevronDown /></Icon>
                  <Icon title={maximized ? tr("还原发送区") : tr("最大化发送区")}
                    onClick={() => layout.change(maximized ? "normal" : "maximized")}>
                    {maximized ? <Minimize2 /> : <Maximize2 />}
                  </Icon>
                  <button
                    className="quick-toggle"
                    aria-expanded={quickOpen}
                    aria-label={tr("快捷指令")}
                    title={tr("快捷指令")}
                    onClick={() => toggleQuick(!quickOpen)}
                  >
                    <Zap />
                    <span>{tr("快捷")}</span>
                  </button>
                  <label className="topic">
                    <span>Topic</span>
                    <input
                      ref={topicInput}
                      placeholder={tr("请输入发布主题")}
                      aria-invalid={emptyTopic}
                      aria-describedby={emptyTopic ? "topic-error" : undefined}
                      aria-label={tr("发布主题")}
                      value={c.target}
                      onChange={(e) => patch({
                        target: e.target.value,
                        literalTopic: c.literalTopic && e.target.value.includes("${"),
                      })}
                    />
                  </label>
                  <label>
                    QoS
                    <select
                      value={c.qos}
                      onChange={(e) => patch({ qos: +e.target.value })}
                    >
                      {[0, 1, 2].map((q) => (
                        <option key={q}>{q}</option>
                      ))}
                    </select>
                  </label>
                  <label className="retain-control"
                    title={tr("开启后，服务器会保留该主题的最后一条消息。发送空消息可清除保留消息。")}>
                    Retain
                    <input
                      type="checkbox"
                      role="switch"
                      checked={c.retain}
                      onChange={(e) => patch({ retain: e.target.checked })}
                    />
                  </label>
                </header>
                {emptyTopic && <div id="topic-error" className="topic-preview variable-error" role="alert">{tr("请输入发布主题")}</div>}
                {c.target.includes("${") && (
                  <div
                    className={`topic-preview ${target.error ? "variable-error" : ""}`}
                    title={target.error ?? target.topic}
                  >
                    {target.error ?? tr("实际主题 {{topic}}", { topic: target.topic })}
                  </div>
                )}
                {quickOpen && (
                  <QuickWorkspace
                    key={`quick-${c.id}`}
                    commands={c.quickCommands}
                    variables={c.variables}
                    clientId={c.client}
                    online={c.online}
                    favorites={availableFavorites}
                    draft={{
                      topic: c.target,
                      payload: c.body,
                      payloadTemplate: c.payloadTemplate,
                      format: c.format,
                      qos: c.qos,
                      retain: c.retain,
                    }}
                    save={saveCommands}
                    send={sendQuick}
                    apply={applyFavorite}
                    favorite={setFavoriteDraft}
                    tell={tell}
                  />
                )}
                <Editor
                  ref={editorRef}
                  key={c.id + ":" + editorVersion}
                  focusOnMount={!!undoFill}
                  value={c.body}
                  structured={c.format === "JSON"}
                  templateEnabled={
                    c.payloadTemplate && supportsPayloadTemplate(c.format)
                  }
                  variables={c.variables}
                  clientId={c.client}
                  onChange={(body) => patch({ body })}
                />
                {!c.payloadTemplate &&
                  supportsPayloadTemplate(c.format) &&
                  (() => {
                    const detected = detectDynamicVariables(
                      c.body,
                      c.format,
                      c.variables,
                    );
                    const sig = `${c.id}:${detected.join(",")}`;
                    if (!detected.length || dismissedTemplateHint === sig)
                      return null;
                    return (
                      <div className="template-hint-bar" role="status">
                        <span>
                          {tr("检测到动态变量")} <code>{detected.join(" ")}</code>
                        </span>
                        <span className="grow" />
                        <button
                          type="button"
                          className="template-hint-action"
                          onClick={() => patch({ payloadTemplate: true })}
                        >
                          {tr("一键开启")}
                        </button>
                        <button
                          type="button"
                          className="icon"
                          title={tr("忽略提示")}
                          aria-label={tr("忽略提示")}
                          onClick={() => setDismissedTemplateHint(sig)}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    );
                  })()}
                {templatePreviewOpen &&
                  c.payloadTemplate &&
                  supportsPayloadTemplate(c.format) && (
                    <TemplatePreviewBox
                      template={c.body}
                      format={c.format}
                      variables={c.variables}
                      clientId={c.client}
                      nextSeq={templateCounter.peek(
                        templateSourceKey(c.id, "composer"),
                      )}
                      onClose={() => setTemplatePreviewOpen(false)}
                    />
                  )}
                <footer>
                  <select
                    aria-label={tr("消息格式")}
                    value={c.format}
                    onChange={(e) => {
                      const next = e.target.value as PayloadFormat;
                      const prevSupported = supportsPayloadTemplate(c.format);
                      const nextSupported = supportsPayloadTemplate(next);
                      patch({ format: next });
                      if (c.payloadTemplate && prevSupported && !nextSupported) {
                        setTemplatePreviewOpen(false);
                        tell(
                          tr("HEX/Base64 暂不支持动态变量，当前按原始字节处理；切回 Text/JSON 后恢复"),
                        );
                      } else if (
                        c.payloadTemplate &&
                        !prevSupported &&
                        nextSupported
                      ) {
                        tell(tr("已恢复动态变量解析"));
                      }
                    }}
                  >
                    <option>JSON</option>
                    <option>Text</option>
                    <option value="Hex">HEX</option>
                    <option>Base64</option>
                  </select>
                  <TemplateToggleLabel
                    format={c.format}
                    checked={c.payloadTemplate}
                    onChange={(enabled) => {
                      patch({ payloadTemplate: enabled });
                      if (!enabled) setTemplatePreviewOpen(false);
                    }}
                  />
                  {c.payloadTemplate && supportsPayloadTemplate(c.format) && (
                    <>
                      <TemplateInsertMenu
                        variables={c.variables}
                        onInsert={(expr) => editorRef.current?.insertText(expr)}
                      />
                      <TemplatePreviewButton
                        open={templatePreviewOpen}
                        onClick={() => setTemplatePreviewOpen((v) => !v)}
                      />
                    </>
                  )}
                  <PublishActions compact={side.available - (split ? side.width + 12 : 0) <
                    (c.payloadTemplate ? 870 : 655) + (i18n.language === "en-US" ? 140 : 0)}>
                    {c.format === "JSON" && (
                      <button
                        onClick={format}
                        title={`${tr("格式化")} (${shortcutHint("formatJson", macPlatform)})`}
                      >
                        <Braces />
                        {tr("格式化")}
                      </button>
                    )}
                    <em className="publish-divider" />
                    <button onClick={() => void openHistory()}>
                      <History />
                      {tr("历史")}
                    </button>
                    <button
                      className={
                        currentScheduled.length > 0 ? "scheduled-running" : ""
                      }
                      onClick={() => setScheduledOpen(true)}
                      title={
                        currentScheduled.length > 0
                          ? c.online
                            ? nextScheduledAt
                              ? tr(
                                  "{{count}} 个定时任务运行中，下次 {{time}}",
                                  {
                                    count: currentScheduled.length,
                                    time: new Date(
                                      nextScheduledAt,
                                    ).toLocaleTimeString(
                                      i18n.language === "en-US"
                                        ? "en-US"
                                        : "zh-CN",
                                      { hour12: false },
                                    ),
                                  },
                                )
                              : tr("{{count}} 个定时任务运行中", {
                                  count: currentScheduled.length,
                                })
                            : tr("{{count}} 个定时任务等待连接后运行", {
                                count: currentScheduled.length,
                              })
                          : undefined
                      }
                    >
                      <Clock />
                      {tr("定时")}
                      {currentScheduled.length > 0 &&
                        ` (${currentScheduled.length})`}
                    </button>
                    <button onClick={() => setFavoritesOpen(true)}>
                      <Bookmark />
                      {tr("收藏夹")}
                      <small>{availableFavorites.length}</small>
                    </button>
                    <div className="grow" />
                    <button
                      className="save-draft" aria-label={tr("收藏")}
                      onClick={favoriteFromComposer}
                      title={`${draftSaved ? tr("已收藏") : tr("收藏")} (${shortcutHint("favorite", macPlatform)})`}
                    >
                      <Star fill={draftSaved ? "currentColor" : "none"} />
                      <span>{tr("收藏")}</span>
                    </button>
                  </PublishActions>
                  <small>{payloadSize}</small>
                  <button
                    className="primary btn"
                    aria-label={t("ui.send")}
                    onClick={send}
                    disabled={!c.online}
                  >
                    {sendState === "sent" ? (
                      <Check />
                    ) : sendState === "pending" ? (
                      <LoaderCircle />
                    ) : (
                      <Send />
                    )}
                    <span aria-live="polite">
                      {sendState === "sent"
                        ? tr("已发送")
                        : sendState === "pending"
                          ? tr("发送中")
                          : tr("发送")}
                    </span>
                    <kbd>{macPlatform ? "⌘ ↵" : "Ctrl ↵"}</kbd>
                  </button>
                </footer>
              </section>
              {!maximized && side.enabled && isMessagePage && !settingsOpen && (
                <SideDetail panel={side} archive={messagePage === "archive"} logs={c.logs} visible={visible} matcher={matcher}
                  receiveView={receiveView} tolerant={tolerant} fill={fillFromMessage}
                  favorite={messagePage === "archive" ? undefined : favoriteFromMessage} tell={tell} />
              )}
            </>
          )}
        </main>
        {modal && (
          <Modal key={modal} title={tr(modal)} close={close}>
            {modal === "连接变量" ? (
              <VariableForm
                variables={c.variables}
                subscriptions={c.subscriptions}
                scheduled={currentScheduled}
                save={(values) => saveSubscriptions(c.subscriptions, values)}
              />
            ) : modal === "删除分组" ? (
              <>
                <p>
                  {tr(
                    "删除「{{name}}」及其所有子分组？所有连接将移到上一级。",
                    { name: groupTarget },
                  )}
                </p>
                <footer>
                  <button
                    className="btn"
                    onClick={dismissModal}
                    disabled={savingProfile}
                  >{t("backup.cancel")}</button>
                  <button
                    className="btn danger"
                    onClick={() => changeGroup("")}
                    disabled={savingProfile}
                  >
                    {tr("确认删除")}
                  </button>
                </footer>
              </>
            ) : ["新建分组", "新建子分组", "重命名分组"].includes(modal) ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = String(
                    new FormData(event.currentTarget).get("group"),
                  ).trim();
                  void changeGroup(name);
                }}
              >
                <label>
                  {tr("分组名称")}
                  <input
                    name="group"
                    defaultValue={
                      modal === "重命名分组"
                        ? groupTarget.split("/").at(-1)
                        : ""
                    }
                    autoFocus
                    required
                  />
                </label>
                <footer>
                  <button type="button" className="btn" onClick={dismissModal}>{t("backup.cancel")}</button>
                  <button className="primary btn" disabled={savingProfile}>
                    {modal === "重命名分组" ? tr("保存") : tr("创建")}
                  </button>
                </footer>
              </form>
            ) : modal === "删除连接" ? (
              <>
                <p>
                  {tr("删除「{{name}}」及其订阅配置？此操作无法撤销。", {
                    name: c.name,
                  })}
                </p>
                <footer>
                  <button
                    className="btn"
                    onClick={dismissModal}
                    disabled={savingProfile}
                  >{t("backup.cancel")}</button>
                  <button
                    className="btn danger"
                    onClick={() => void removeConnection()}
                    disabled={savingProfile}
                  >
                    {savingProfile ? tr("正在删除…") : tr("确认删除")}
                  </button>
                </footer>
              </>
            ) : modal === "清空记录" ? (
              <>
                <p>
                  {tr(
                    "清空当前连接的实时消息并重置收发统计？已保存的历史消息不受影响。",
                  )}
                </p>
                <footer>
                  <button className="btn" onClick={dismissModal}>{t("backup.cancel")}</button>
                  <button
                    className="btn danger"
                    onClick={async () => {
                      try {
                        if (c.real) await clearLiveMessages(c.id);
                      } catch (error) {
                        tell(tr("操作失败：{{error}}", { error: String(error) }));
                        return;
                      }
                      setExpanded(new Set());
                      side.select(undefined);
                      pause(false);
                      statsStore.resetTraffic(c.id);
                      patch({ logs: [], totals: countMessages([]) });
                      close();
                    }}
                  >
                    {tr("确认清空")}
                  </button>
                </footer>
              </>
            ) : modal === "发送历史" ? (
              <div className="history">
                {historyLoading ? (
                  <p className="history-state">{tr("加载中…")}</p>
                ) : !historyEntries.length ? (
                  <EmptyState icon={History} title={tr("暂无发送记录")} />
                ) : (
                  historyEntries.map((entry) => (
                    <button
                      key={entry.id}
                      onClick={() => {
                        if (publishFolded) layout.change("normal");
                        patch({
                          target: entry.topic,
                          body: entry.payload,
                          payloadTemplate: false,
                          qos: entry.qos,
                          retain: entry.retain,
                          format: entry.format,
                        });
                        close();
                      }}
                    >
                      <p title={entry.topic}>
                        {time(new Date(entry.sentAt))}　{entry.topic}
                      </p>
                      <p>{entry.payload}</p>
                    </button>
                  ))
                )}
              </div>
            ) : modal.includes("订阅") ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  const topics = String(data.get("topic"))
                    .split("\n")
                    .map((line) => line.trim())
                    .filter(Boolean);
                  if (!topics.length) return tell(tr("请输入订阅主题"));
                  const alias = String(data.get("alias")).trim();
                  if (alias && topics.length > 1)
                    return tell(tr("批量添加时请留空别名，保存后可逐条编辑"));
                  const seen = new Set(
                    c.subscriptions
                      .filter((s) => s !== sub)
                      .map((s) => s.topic),
                  );
                  for (const topic of topics) {
                    if (
                      seen.has(topic) ||
                      bytes(topic) > 65535 ||
                      topic.includes("\0") ||
                      topic
                        .split("/")
                        .some(
                          (t, i, a) =>
                            (t.includes("+") && t !== "+") ||
                            (t.includes("#") &&
                              (t !== "#" || i !== a.length - 1)),
                        )
                    )
                      return tell(tr("请检查主题是否重复或通配符位置是否正确"));
                    seen.add(topic);
                  }
                  const values = topics.map((topic) => ({
                    topic,
                    alias: alias || undefined,
                    color: String(data.get("color")),
                    enabled: data.has("enabled"),
                    qos: Number(data.get("qos")),
                  }));
                  void saveSubscriptions(
                    sub
                      ? c.subscriptions.map((s) => (s === sub ? values[0] : s))
                      : [...c.subscriptions, ...values],
                  );
                }}
              >
                <label>
                  {tr("订阅主题")}
                  {sub ? (
                    <input
                      autoFocus
                      required
                      name="topic"
                      defaultValue={sub.topic}
                    />
                  ) : (
                    <textarea
                      autoFocus
                      required
                      name="topic"
                      rows={3}
                      placeholder="factory/+/telemetry"
                      spellCheck={false}
                    />
                  )}
                  {!sub && (
                    <small>{tr("每行一个 Topic，批量添加时共用下方设置")}</small>
                  )}
                </label>
                <label>
                  {tr("显示别名")}
                  <input
                    name="alias"
                    defaultValue={sub?.alias}
                    placeholder={
                      sub ? tr("可选") : tr("可选，仅限单条订阅")
                    }
                  />
                </label>
                <label>
                  QoS
                  <select name="qos" defaultValue={sub?.qos ?? 0}>
                    <option>0</option>
                    <option>1</option>
                    <option>2</option>
                  </select>
                </label>
                <label>
                  {tr("启用订阅")}
                  <input
                    role="switch"
                    type="checkbox"
                    name="enabled"
                    defaultChecked={sub?.enabled ?? true}
                  />
                </label>
                <div className="colors">
                  {tr("标记颜色")}{" "}
                  {palette.map((color) => (
                    <input
                      key={color}
                      aria-label={color}
                      style={{ background: color }}
                      type="radio"
                      name="color"
                      value={color}
                      defaultChecked={
                        color ===
                        (sub?.color ?? palette[c.subscriptions.length % 5])
                      }
                    />
                  ))}
                </div>
                <footer>
                  {sub && (
                    <button
                      className="link red"
                      type="button"
                      onClick={() =>
                        void saveSubscriptions(
                          c.subscriptions.filter((s) => s !== sub),
                        )
                      }
                    >
                      {tr("取消订阅")}
                    </button>
                  )}
                  <div className="grow" />
                  <button type="button" className="btn" onClick={dismissModal}>{t("backup.cancel")}</button>
                  <button className="primary btn">{t("ui.save")}</button>
                </footer>
              </form>
            ) : (
              <ConnectionForm
                groups={groups}
                initialGroup={groupTarget}
                current={modal === "连接设置" ? c : undefined}
                saving={savingProfile}
                save={async (v, saveOnly) => {
                  if (
                    profileWrite.current ||
                    quickWrites.current.has(v.id) ||
                    subscriptionWrites.current.has(v.id)
                  )
                    return;
                  if (v.real) {
                    profileWrite.current = true;
                    setSavingProfile(true);
                    try {
                      await saveProfile(profileSettings(v), v.password);
                    } catch (error) {
                      return tell(
                        tr("保存连接失败：{{error}}", {
                          error: String(error),
                        }),
                      );
                    } finally {
                      profileWrite.current = false;
                      setSavingProfile(false);
                    }
                  }
                  setFolded((prev) =>
                    prev.filter(
                      (name) =>
                        name !== v.group && !v.group.startsWith(name + "/"),
                    ),
                  );
                  if (modal === "连接设置") {
                    const {
                      group,
                      name,
                      host,
                      port,
                      protocol,
                      client,
                      version,
                      autoReconnect,
                      interval,
                      keepAlive,
                      clean,
                      username,
                      password,
                      timeout,
                    } = v;
                    const reconnect = c.real && sessions.current.has(c.id);
                    if (reconnect) stop(c, tr("连接设置已修改，断开原连接"));
                    patch({
                      failure: undefined,
                      connectionFailed: false,
                      path: v.path,
                      caPem: v.caPem,
                      sessionExpiry: v.sessionExpiry,
                      will: v.will,
                      group,
                      name,
                      host,
                      port,
                      protocol,
                      client,
                      version,
                      autoReconnect,
                      interval,
                      keepAlive,
                      clean,
                      username,
                      password,
                      timeout,
                      retryAt: !autoReconnect
                        ? 0
                        : c.retryAt && interval !== c.interval
                          ? Date.now() + Number(interval) * 1000
                          : c.retryAt,
                    });
                    if (reconnect && supported(v)) start(v);
                  } else {
                    setConnections((prev) => [...prev, v]);
                    switchTo(v.id);
                    if (!saveOnly && v.real && supported(v)) start(v);
                  }
                  close();
                }}
                remove={
                  modal === "连接设置" ? () => dialog("删除连接") : undefined
                }
              />
            )}
            {note}
          </Modal>
        )}
        {favoritesOpen && (
          <FavoritesDialog
            favorites={favorites}
            currentId={c.id}
            currentName={c.name}
            note={note}
            apply={applyFavorite}
            send={sendFavorite}
            addQuick={async (favorite) => {
              try {
                await saveCommands([...c.quickCommands, newCommand(favorite)]);
                toggleQuick(true);
                tell(tr("已添加快捷指令「{{name}}」", { name: favorite.name }));
              } catch (error) {
                tell(String(error));
              }
            }}
            sending={sendingFavorite}
            variables={c.variables}
            update={updateFavorite}
            remove={removeFavorite}
            close={() => {
              if (!favoriteWrite.current) setFavoritesOpen(false);
            }}
          />
        )}
        {favoriteDraft && (
          <SaveFavoriteDialog
            draft={favoriteDraft}
            connectionId={c.id}
            connectionName={c.name}
            note={note}
            save={saveFavoriteDraft}
            close={() => {
              if (!favoriteWrite.current) setFavoriteDraft(null);
            }}
          />
        )}
        {scheduledOpen && (
          <ScheduledDialog
            profileId={c.id}
            variables={c.variables}
            clientId={c.client}
            profileName={c.name}
            real={c.real}
            online={c.online}
            draft={{
              topic: c.target,
              payload: c.body,
              payloadTemplate: c.payloadTemplate,
              format: c.format,
              qos: c.qos,
              retain: c.retain,
            }}
            simTasks={simTasks
              .filter((task) => task.profileId === c.id)
              .map((task) => {
                const status = simStatus[task.id];
                return {
                  ...task,
                  nextRun:
                    task.enabled && c.online && status ? status.nextRun : 0,
                  lastRun: status?.lastRun ?? 0,
                  lastError: status?.lastError ?? "",
                };
              })}
            refreshSim={() => setSimTasks(loadLocalScheduledTasks())}
            runSimNow={runSimTaskNow}
            onChange={() => {
              if (!isDesktop || !profilesReady) return;
              void loadScheduledTasks("")
                .then(setRealScheduled)
                .catch(() => {});
            }}
            note={note}
            tell={tell}
            close={() => setScheduledOpen(false)}
          />
        )}
        {statsOpen && (
          <StatsDialog
            connectionId={c.id}
            connectionName={c.name}
            statsStore={statsStore}
            close={() => {
              setStatsOpen(false);
              window.requestAnimationFrame(() =>
                statsButtonRef.current?.focus(),
              );
            }}
          />
        )}
        {paletteOpen && (
          <QuickPalette
            connections={connections}
            groups={createdGroups}
            pins={pins}
            currentId={c.id}
            commands={c.quickCommands}
            onSelectConnection={(id) => switchTo(id)}
            onApplyCommand={(cmd) => applyFavorite(cmd)}
            close={() => {
              setPaletteOpen(false);
              window.requestAnimationFrame(() =>
                paletteReturnFocusRef.current?.focus(),
              );
            }}
          />
        )}
        {!modal && !favoritesOpen && !favoriteDraft && !scheduledOpen && !statsOpen && !paletteOpen &&
          (note || (undoFill && (
            <output className="message-fill">
              {tr("已填入发布区")} ·{" "}
              <button onClick={() => {
                patch(undoFill);
                setEditorVersion((version) => version + 1);
              }}>
                {tr("撤销")}
              </button>
            </output>
          )))}
      </div>
    </>
  );
}
function ConnectionForm({
  initialGroup,
  groups,
  current,
  save,
  saving,
  remove,
}: {
  initialGroup: string;
  groups: string[];
  current?: Connection;
  save: (v: Connection, saveOnly: boolean) => void;
  saving: boolean;
  remove?: () => void;
}) {
  const { t } = useTranslation();
  const [draft, set] = useState(
    () =>
      current ?? {
        ...connection("", "", !isDesktop),
        group: initialGroup,
        real: isDesktop,
      },
  );
  const [paste, setPaste] = useState<ReturnType<typeof parseBrokerPaste>>(null);
  const [focus] = useState(current?.failure?.diagnosis.field ?? "name");
  const ws = draft.protocol === "ws" || draft.protocol === "wss";
  const tls = draft.protocol === "mqtts" || draft.protocol === "wss";
  const [error, setError] = useState("");
  const will = draft.will;
  function updateWill(change: Partial<Will>) {
    if (will) set({ ...draft, will: { ...will, ...change } });
  }
  return (
    <form
      className="connection-form"
      onSubmit={(e) => {
        e.preventDefault();
        try {
          if (will) validateWill(will);
          if (
            tls &&
            draft.caPem.trim() &&
            !/^(?:\s*-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+-----END CERTIFICATE-----\s*)+$/.test(
              draft.caPem,
            )
          )
            throw new Error(tr("请仅粘贴 PEM 格式的 CA 证书，勿包含私钥"));
        } catch (err) {
          return setError((err as Error).message);
        }
        const { submitter } = e.nativeEvent as SubmitEvent;
        const saveOnly = submitter?.getAttribute("value") === "save-only";
        save({
          ...draft,
          path: ws ? draft.path : "/mqtt",
          caPem: tls ? draft.caPem.trim() : "",
          sessionExpiry: draft.version === "5.0" ? draft.sessionExpiry : 0,
          interval: draft.interval || "5",
        }, saveOnly);
      }}
    >
      <div className="connection-fields">
        <div className="address">
          <label>
            {tr("连接名称")}
            <input
              required
              autoFocus={focus === "name"}
              pattern=".*\S.*"
              placeholder={tr("开发环境")}
              value={draft.name}
              onChange={(e) => set({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            {tr("分组")}
            <select
              value={draft.group}
              onChange={(event) => set({ ...draft, group: event.target.value })}
            >
              <option value="">{tr("根目录")}</option>
              {groups.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="address" onChange={() => setPaste(null)}>
          <label>
            {tr("协议")}
            <select
              value={draft.protocol}
              onChange={(e) =>
                set({
                  ...draft,
                  protocol: e.target.value,
                  port: defaultPorts[
                    e.target.value as keyof typeof defaultPorts
                  ],
                })
              }
            >
              {Object.keys(defaultPorts).map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            {tr("主机地址")}
            <input
              required
              placeholder={draft.real ? "broker.example.com" : "localhost"}
              pattern="\S+"
              autoFocus={focus === "host"}
              value={draft.host}
              onPaste={(event) => {
                const result = parseBrokerPaste(
                  event.clipboardData.getData("text/plain"),
                  draft,
                );
                if (!result) return;
                event.preventDefault();
                setPaste(result);
                if (result.address) set({ ...draft, ...result.address });
              }}
              onChange={(e) => set({ ...draft, host: e.target.value })}
            />
          </label>
          <label>
            {tr("端口")}
            <input
              required
              type="number"
              min="1"
              max="65535"
              autoFocus={focus === "port"}
              value={draft.port}
              onChange={(e) => set({ ...draft, port: e.target.value })}
            />
          </label>
        </div>
        {ws && (
          <label>
            {tr("WebSocket 路径")}
            <input
              required
              pattern="/[^#\s]*"
              placeholder="/mqtt"
              autoFocus={focus === "path"}
              value={draft.path}
              onChange={(e) => {
                setPaste(null);
                set({ ...draft, path: e.target.value });
              }}
            />
          </label>
        )}
        {paste && (
          <div
            role={paste.error ? "alert" : "status"}
            className={`flex flex-wrap items-center gap-2 mt-2 text-sm ${paste.error ? "red" : ""}`}
          >
            {paste.error ??
              (ws
                ? tr("已识别协议、主机、端口和 WebSocket 路径")
                : tr("已识别协议、主机和端口"))}
            {paste.previous && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  set({ ...draft, ...paste.previous });
                  setPaste(null);
                }}
              >
                {tr("撤销")}
              </button>
            )}
          </div>
        )}
        {tls && (
          <label>
            {tr("CA 证书（PEM，可选）")}
            <textarea
              name="topic"
              rows={3}
              spellCheck={false}
              placeholder={tr("留空使用系统信任库，始终校验服务器证书和主机名")}
              autoFocus={focus === "caPem"}
              value={draft.caPem}
              onChange={(e) => set({ ...draft, caPem: e.target.value })}
            />
          </label>
        )}
        <label>
          Client ID
          <input
            required
            autoFocus={focus === "client"}
            value={draft.client}
            onChange={(e) => set({ ...draft, client: e.target.value })}
          />
        </label>
        {draft.real && (
          <>
            <div className="address">
              <label>
                {tr("用户名")}
                <input
                  autoComplete="off"
                  autoFocus={focus === "username"}
                  value={draft.username}
                  onChange={(e) => set({ ...draft, username: e.target.value })}
                />
              </label>
              <label>
                {tr("密码")}
                <input
                  type="password"
                  autoComplete="new-password"
                  value={draft.password}
                  onChange={(e) => set({ ...draft, password: e.target.value })}
                />
              </label>
            </div>
            <label>
              {tr("连接超时（秒）")}
              <input
                type="number"
                min="1"
                max="120"
                required
                value={draft.timeout}
                onChange={(e) => set({ ...draft, timeout: e.target.value })}
              />
            </label>
          </>
        )}
        <div className="address">
          <label>
            {tr("MQTT 版本")}
            <select
              autoFocus={focus === "version"}
              value={draft.version}
              onChange={(e) => set({ ...draft, version: e.target.value })}
            >
              {draft.version === "3.1" && <option>3.1</option>}
              <option>3.1.1</option>
              <option>5.0</option>
            </select>
          </label>
          <label>
            {tr("Keep Alive（秒）")}
            <input
              type="number"
              required
              min="0"
              max="65535"
              title={tr("0 表示关闭心跳")}
              value={draft.keepAlive}
              onChange={(e) => set({ ...draft, keepAlive: e.target.value })}
            />
          </label>
        </div>
        {draft.version === "5.0" && (
          <label>
            {tr("会话过期时间（秒）")}
            <input
              type="number"
              required
              min="0"
              max="4294967295"
              step="1"
              title={tr("0 表示断开连接时结束会话")}
              value={
                Number.isNaN(draft.sessionExpiry) ? "" : draft.sessionExpiry
              }
              onChange={(e) =>
                set({ ...draft, sessionExpiry: e.target.valueAsNumber })
              }
            />
          </label>
        )}
        <div className="session-options">
          <label>
            {draft.version === "5.0" ? "Clean Start" : "Clean Session"}
            <input
              type="checkbox"
              role="switch"
              checked={draft.clean}
              onChange={(e) => set({ ...draft, clean: e.target.checked })}
            />
          </label>
          <label>
            {tr("自动重连")}
            <input
              type="checkbox"
              role="switch"
              checked={draft.autoReconnect}
              onChange={(e) =>
                set({ ...draft, autoReconnect: e.target.checked })
              }
            />
          </label>
          <label>
            {tr("重连周期（秒）")}
            <input
              type="number"
              min="1"
              max="2147483"
              required
              disabled={!draft.autoReconnect}
              value={draft.interval}
              onChange={(e) => set({ ...draft, interval: e.target.value })}
            />
          </label>
          <label>
            {tr("遗嘱消息")}
            <input
              type="checkbox"
              role="switch"
              checked={!!will}
              onChange={(e) =>
                set({
                  ...draft,
                  will: e.target.checked
                    ? {
                        topic: "",
                        payload: "",
                        format: "Text",
                        qos: 0,
                        retain: false,
                      }
                    : null,
                })
              }
            />
          </label>
        </div>
        {will && (
          <>
            <label>
              {tr("遗嘱主题")}
              <input
                required
                value={will.topic}
                onChange={(e) => updateWill({ topic: e.target.value })}
              />
            </label>
            <div className="address">
              <label>
                {tr("遗嘱格式")}
                <select
                  value={will.format}
                  onChange={(e) =>
                    updateWill({ format: e.target.value as PayloadFormat })
                  }
                >
                  <option>Text</option>
                  <option>JSON</option>
                  <option value="Hex">HEX</option>
                  <option>Base64</option>
                </select>
              </label>
              <label>
                {tr("遗嘱 QoS")}
                <select
                  value={will.qos}
                  onChange={(e) => updateWill({ qos: Number(e.target.value) })}
                >
                  <option>0</option>
                  <option>1</option>
                  <option>2</option>
                </select>
              </label>
              <label>
                {tr("遗嘱 Retain")}
                <input
                  role="switch"
                  type="checkbox"
                  checked={will.retain}
                  onChange={(e) => updateWill({ retain: e.target.checked })}
                />
              </label>
            </div>
            <label>
              {tr("遗嘱内容")}
              <textarea
                name="topic"
                rows={3}
                value={will.payload}
                onChange={(e) => updateWill({ payload: e.target.value })}
              />
            </label>
            <p>{tr("连接异常中断时由 Broker 发布，正常断开不会触发。")}</p>
          </>
        )}
        {error && (
          <p role="alert" className="red">
            {error}
          </p>
        )}
        <p>
          {draft.real
            ? supported(draft)
              ? tr("当前支持 MQTT 3.1.1 和 5.0。")
              : tr("桌面端仅支持 MQTT 3.1.1 和 5.0。此配置仅保存，不会连接。")
            : tr("仅在本地模拟连接，不会访问此地址。刷新后恢复样例。")}
        </p>
      </div>
      <footer>
        {remove && (
          <button
            type="button"
            className="link red"
            onClick={remove}
            disabled={saving}
          >
            <Trash2 /> {tr("删除连接")}
          </button>
        )}
        {remove && <div className="grow" />}
        <button type="button" className="btn" onClick={dismissModal}>{t("backup.cancel")}</button>
        {!current && draft.real && supported(draft) && (
          <button type="submit" value="save-only" className="btn" disabled={saving}>
            {tr("仅保存")}
          </button>
        )}
        <button className="primary btn" disabled={saving}>
          {saving
            ? tr("保存中…")
            : current
              ? tr("保存")
              : draft.real
                ? supported(draft)
                  ? tr("连接")
                  : tr("仅保存")
                : tr("模拟连接")}
        </button>
      </footer>
    </form>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
