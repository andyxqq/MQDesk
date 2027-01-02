import {
  initial,
  hiddenDemoKey,
  storedNames,
  groupsKey,
  tolerantKey,
  defaultPreferences,
  browserPreferences,
  blankConnection,
  Connection,
  preferencesKey,
  historyLimitKey,
  SavedProfile,
  connection,
  profileSettings,
  pinsKey,
  replayRate,
  showDemos,
  matchesSource,
  demoGroupSource,
  statusClass,
  time,
  bytes,
  palette,
  supported,
} from "./workspace";
import { Icon } from "./Icon";
import { useMessageStream } from "./useMessageStream";
import { useConnections } from "./useConnections";
import { usePublish } from "./usePublish";
import { useResolvedSubscriptions, useSubscriptions } from "./useSubscriptions";
import { useDrafts } from "./useDrafts";
import { ConnectionSidebar } from "./ConnectionSidebar";
import { MessageActions, type MessageAction } from "./MessageActions";
import { changeTopic } from "./messageFilter";
import { PreviousMessage } from "./PreviousMessage";
import { cachedMessageId, previousCachedMessage, type ComparisonSource } from "./messageComparison";
import { MessagePanel } from "./MessagePanel";
import { deleteArchiveState } from "./MessageArchive";
import { type WorkspacePage } from "./workspaceState";
import { PublishPanel } from "./PublishPanel";
import { useConnectionGroups } from "./useConnectionGroups";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { togglePin } from "./connectionList";

import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  Download,
  Plus,
  PanelLeft,
  CircleAlert,
  Power,
  SlidersHorizontal,
  ArrowDownLeft,
  ChartColumn,
  RotateCw,
  ArrowUpRight,
  Trash2,
  Braces,
  History,
  Menu,
  ArrowLeft,
  Minimize2,
} from "lucide-react";
import { initReactI18next, useTranslation } from "react-i18next";

import { displayPayload, type PayloadFormat } from "./payload";
import { ArchiveStatus } from "./ArchiveStatus";
import { clearLiveMessages } from "./archive";

import { presetKey } from "./FilterPresets";

import { SideDetail, useSideDetail } from "./SideDetail";

import { messageDraft, snapshotDraft } from "./messageDraft";
import "./messageDraft.css";

import { TitleBar } from "./TitleBar";
import { BrandMark } from "./BrandMark";
import { Modal, dismissModal } from "./Modal";
import { FavoritesDialog, SaveFavoriteDialog, type FavoriteDraft } from "./Favorites";
import { type MenuTarget } from "./SubscriptionMenu";
import { validateWill, type Will, type ParsedBackup } from "./profileTransfer";
import { brokerAddress, defaultPorts, parseBrokerPaste, validBrokerHost } from "./brokerAddress";
import {
  browserPublishHistory,
  deleteBrowserProfileData,
  deleteFavorite,
  deleteProfile,
  importProfiles,
  loadFavorites,
  loadLocalScheduledTasks,
  loadPublishHistory,
  loadScheduledTasks,
  pruneBrowserHistory,
  saveFavorite,
  saveLocalScheduledTask,
  saveScheduledTask,
  isDesktop,
  isMac,
  loadPreferences,
  savePreferences,
  saveProfile,
  streamMessages,
  type Favorite,
  type HistoryEntry,
  type Message,
  type Preferences,
  type ScheduledPublish,
} from "./desktop";
import "./style.css";
import "./dark.css";
import "./messageRows.css";
import "./motion.css";
import "./connectionList.css";
import { usePublishLayout } from "./PublishLayout";
import "./publishLayout.css";
import "./workspace.css";
import "./inspector.css";
import { EmptyState } from "./EmptyState";
import { newCommand, type QuickCommand } from "./quickCommands";

import { VariableForm } from "./VariableForm";
import { ScheduledDialog } from "./Scheduled";
import { ConnectionRates, formatTotalBytes, StatsDialog } from "./StatsPanel";

import { QuickPalette } from "./QuickPalette";
import { detectMacPlatform, matchShortcutAction, shortcutHint } from "./shortcuts";
import { Settings } from "./Settings";
import { useUpdates } from "./useUpdates";
import { version } from "./package.json";
import i18n, { tr } from "./i18n";

i18n.use(initReactI18next);
initReactI18next.init?.(i18n);
function App() {
  const updates = useUpdates();
  const { t } = useTranslation();
  const [connections, setConnections] = useState(() =>
    initial.filter((profile) => !localStorage.getItem(hiddenDemoKey(profile.id))),
  );
  const [selectedId, select] = useState("");
  const [hidden, toggle] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [drawer, open] = useState(false);
  const [groupTarget, setGroupTarget] = useState("");
  const [createdGroups, setCreatedGroups] = useState(() => storedNames(groupsKey));
  const [folded, setFolded] = useState<string[]>([]);
  const [pageByProfile, setPageByProfile] = useState<Record<string, WorkspacePage>>({});
  const [modal, dialog] = useState("");
  const [note, notice] = useState<ReactNode>(null);
  const [profilesReady, setProfilesReady] = useState(!isDesktop);
  useEffect(() => {
    if (!profilesReady) return;
    document.getElementById("root")!.inert = false;
    const splash = document.getElementById("startup");
    if (!splash) return;
    splash.style.pointerEvents = "none";
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      splash.remove();
      return;
    }
    const fade = splash.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" });
    fade.onfinish = () => splash.remove();
  }, [profilesReady]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [tolerant, setTolerant] = useState(() => localStorage.getItem(tolerantKey) !== "false");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [favoriteDraft, setFavoriteDraft] = useState<FavoriteDraft | null>(null);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [preferences, setPreferences] = useState<Preferences>(() =>
    isDesktop
      ? { ...defaultPreferences, theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light" }
      : browserPreferences(),
  );
  const [navMenu, setNavMenu] = useState<
    (MenuTarget & ({ id: string } | { group: string })) | null
  >(null);
  const [auto, simulate] = useState(false);
  const c = connections.find((item) => item.id === selectedId) ?? connections[0] ?? blankConnection,
    timer = useRef<number>(0);
  const messagePage: WorkspacePage = pageByProfile[c.id] ?? "live";
  const setMessagePage = (page: WorkspacePage) =>
    setPageByProfile((prev) => (prev[c.id] === page ? prev : { ...prev, [c.id]: page }));
  const side = useSideDetail(c.id, messagePage, "list");
  const [comparisons, setComparisons] = useState<
    Record<string, ComparisonSource & { profileId: string; previous?: Message; background?: boolean }>
  >({});
  const [baselines, setBaselines] = useState<
    Record<string, ComparisonSource & { profileId: string }>
  >({});
  const [archiveRevision, setArchiveRevision] = useState(0);
  const comparison = comparisons[c.id];
  const manual = baselines[c.id];
  const compare = (
    next: (ComparisonSource & { profileId: string; previous?: Message; background?: boolean }) | undefined,
  ) =>
    setComparisons((prev) => {
      if (!next) {
        if (!(c.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[c.id];
        return copy;
      }
      return { ...prev, [next.profileId]: next };
    });
  const setBaseline = (next: (ComparisonSource & { profileId: string }) | undefined) =>
    setBaselines((prev) => {
      if (!next) {
        if (!(c.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[c.id];
        return copy;
      }
      return { ...prev, [next.profileId]: next };
    });
  const isMessagePage = messagePage === "live" || messagePage === "archive";
  const focusing = focusMode && connections.length > 0 && !settingsOpen;
  const layout = usePublishLayout(c.id);
  const publishFolded = layout.mode === "folded";
  const maximized = layout.mode === "maximized";
  const split =
    !maximized && !focusing && (side.enabled || !!comparison) && !side.overlay && isMessagePage && connections.length > 0;
  const subscriptionWrites = useRef(new Set<string>());
  const profileWrite = useRef(false);
  const favoriteWrite = useRef(false);
  const statsButtonRef = useRef<HTMLButtonElement | null>(null);
  function openStats(event: React.MouseEvent<HTMLButtonElement>) {
    statsButtonRef.current = event.currentTarget;
    setStatsOpen(true);
  }
  const liveSearchRef = useRef<HTMLInputElement>(null);
  const paletteReturnFocusRef = useRef<HTMLElement | null>(null);
  const exitFocusRef = useRef<HTMLButtonElement | null>(null);
  const focusOriginRef = useRef<{
    profileId: string;
    returnFocus: HTMLElement | null;
    returnPage: WorkspacePage;
  } | null>(null);
  const macPlatform = isMac || detectMacPlatform();
  const activeIdRef = useRef(c.id);
  const connectionsRef = useRef(connections);
  const preferencesRef = useRef(preferences);
  activeIdRef.current = c.id;
  connectionsRef.current = connections;
  preferencesRef.current = preferences;
  const patchProfile = (id: string, data: Partial<Connection>) =>
    setConnections((prev) => prev.map((item) => (item.id === id ? { ...item, ...data } : item)));
  const tell = (s: string) => {
    notice(<output key={performance.now()}>{s}</output>);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => notice(""), 2400);
  };
  const close = () => {
    if (!profileWrite.current && !subscriptionWrites.current.has(c.id)) dialog("");
  };
  const { actualSubs, actualSubMap, skippedSubMap } = useResolvedSubscriptions(c);
  const stream = useMessageStream({ connections, actualSubMap, c, activeIdRef, setConnections });
  const {
    setExpanded,
    statsStore,
    clearStream,
    deleteStreamState,
    filter,
    actualFilter,
    appendTo,
    query,
    visible,
    expanded,
    search,
    paused,
    matcher,
    receiveView,
    filterBy,
  } = stream;
  const connectionActions = useConnections({
    setConnections,
    patchProfile,
    connections,
    connectionsRef,
    tell,
    setProfilesReady,
    statsStore,
    appendTo,
  });
  const { stop, sessions, start, record, filters, reportSubscriptions } = connectionActions;
  const drafts = useDrafts({ patchProfile, c, connectionsRef, tell });
  const { patch, setUndoFill, flushDraft, discardDraft, undoFill } = drafts;
  const publisher = usePublish({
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
  });
  const {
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
  } = publisher;
  const subscriptions = useSubscriptions({
    subscriptionWrites,
    c,
    actualSubs,
    tell,
    close,
    actualSubMap,
    filter,
    filterBy,
    filters,
    sessions,
    reportSubscriptions,
    stop,
    record,
    patch,
  });
  const { setSubscriptionMenu, saveSubscriptions, sub } = subscriptions;
  const navigation = useConnectionGroups({
    setFolded,
    connections,
    profileWrite,
    tell,
    createdGroups,
    folded,
    setSavingProfile,
    patchProfile,
    groupTarget,
    modal,
    setConnections,
    setCreatedGroups,
    dialog,
  });
  const { pins, setPins, groups, changeGroup } = navigation;
  useEffect(() => {
    let active = true;
    void loadFavorites()
      .then((items) => {
        if (active) setFavorites(items);
      })
      .catch((error) => {
        if (active) tell(tr("读取收藏失败：{{error}}", { error: String(error) }));
      });
    return () => {
      active = false;
    };
  }, []);
  const favoriteKey = (
    favorite: Pick<
      Favorite,
      "profileId" | "topic" | "payload" | "payloadTemplate" | "qos" | "retain" | "format"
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
  function messageAction(action: MessageAction, archive: boolean) {
    const source = { message: action.message, archive, profileId: c.id };
    if (action.kind === "compare") {
      const previous = archive && c.real ? undefined
        : previousCachedMessage(archive ? c.logs : stream.listLogs, source);
      return compare({ ...source, previous });
    }
    if (action.kind === "baseline") {
      setBaseline(source);
      return tell(tr("已设为对比基准"));
    }
    if (action.kind === "clearBaseline") return setBaseline(undefined);
    if (archive) return stream.archiveAction.current?.(action);
    stream.setConditions(filters => action.kind === "field"
      ? { ...filters, fieldFilter: action.fieldFilter }
      : changeTopic(filters, action.message.topic, action.kind === "only"));
  }

  function fillFromMessage(message: Message) {
    const draft = messageDraft(message);
    if (!draft) return tell(tr("原始消息内容缺失或损坏，已保留草稿"));
    notice(null);
    if (publishFolded) layout.change("normal");
    patch(draft);
    if (side.overlay) {
      side.select(undefined);
      compare(undefined);
    }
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
        (item) => item.id !== normalized.id && favoriteKey(item) === favoriteKey(normalized),
      )
    ) {
      tell(tr("该收藏已存在"));
      return false;
    }
    favoriteWrite.current = true;
    try {
      await saveFavorite(normalized);
      setFavorites((prev) => prev.map((item) => (item.id === normalized.id ? normalized : item)));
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
      literalTopic: "literalTopic" in favorite && favorite.literalTopic === true,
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
  const switchTo = (id: string) => {
    void flushDraft();
    const lastViewed = performance.now();
    if (id !== activeIdRef.current) stream.cancelRestore(activeIdRef.current);
    activeIdRef.current = id;
    select(id);
    setConnections((prev) => prev.map((item) =>
      item.id === id ? { ...item, unread: 0, lastViewed } : item,
    ));
    setSubscriptionMenu(null);
    setSettingsOpen(false);
    setScheduledOpen(false);
    open(false);
    simulate(false);
  };
  const [statusBar, setStatusBar] = useState(() => localStorage.getItem("mqdesk.statusBar") !== "hidden");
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
    if (next.language !== i18n.language) void i18n.changeLanguage(next.language);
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
    if (importedGroups.length) localStorage.setItem(groupsKey, JSON.stringify(next));
    try {
      if (isDesktop && profiles.length) await importProfiles(profiles);
    } catch (error) {
      if (importedGroups.length) localStorage.setItem(groupsKey, JSON.stringify(createdGroups));
      throw error;
    }
    if (importedGroups.length) setCreatedGroups(next);
    const importedProfiles = profiles.map((profile) => ({
      ...connection("", ""),
      ...profile,
      real: isDesktop,
    }));
    setConnections((prev) => [...prev, ...importedProfiles]);
    setFolded([]);
    if (extras.favorites?.length) {
      const importedFavorites: Favorite[] = [];
      for (const favorite of extras.favorites) {
        const mapped = favorite.profileId ? extras.profileIdMap?.[favorite.profileId] : "";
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
      if (importedFavorites.length) setFavorites((prev) => [...prev, ...importedFavorites]);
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
  async function copyAddress(value: string) {
    if (!value) return tell(tr("请输入有效的主机地址"));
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
    if (subscriptionWrites.current.has(c.id)) return tell(tr("正在更新订阅，请稍候"));
    discardDraft(c.id);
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
      stream.cancelRestore(c.id);
      deleteStreamState(c.id);
      side.clearConnection(c.id);
      layout.clearConnection(c.id);
      deleteArchiveState(c.id);
      setPageByProfile((prev) => {
        if (!(c.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[c.id];
        return copy;
      });
      setComparisons((prev) => {
        if (!(c.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[c.id];
        return copy;
      });
      setBaselines((prev) => {
        if (!(c.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[c.id];
        return copy;
      });
      statsStore.deleteConnection(c.id);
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
      setConnections((current) => current.filter((profile) => profile.id !== c.id));
      if (!remaining.length) setFocusMode(false);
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
  const simulationTopic = (
    actualSubs.find((s) => s.enabled && (!filter || s.topic === actualFilter)) ??
    actualSubs.find((s) => s.enabled)
  )?.topic.replace(/[+#]/g, "01");
  useEffect(() => {
    if (!isDesktop) return;
    void loadPreferences()
      .then((loaded) => {
        const merged = { ...defaultPreferences, ...loaded };
        setPreferences(merged);
        if (merged.language !== i18n.language) void i18n.changeLanguage(merged.language);
      })
      .catch((error) => tell(tr("读取设置失败：{{error}}", { error: String(error) })));
  }, []);
  useEffect(() => {
    const dark = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        preferences.theme === "system" ? (dark.matches ? "dark" : "light") : preferences.theme;
    };
    apply();
    if (preferences.theme !== "system") return;
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [preferences.theme]);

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
  function captureLiveScrollAnchor() {
    if (messagePage !== "live" || !paused) return;
    const el = document.querySelector<HTMLDivElement>(".message-panel .messages");
    if (!el || !visible.length) return;
    const top = el.getBoundingClientRect().top;
    const rows = el.querySelectorAll<HTMLElement>("article[data-message-id]");
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (rect.bottom > top) {
        const id = row.dataset.messageId!;
        const index = Number(row.dataset.index);
        const msg = Number.isInteger(index) ? visible[index] : undefined;
        stream.setScrollAnchor(c.id, {
          id,
          offset: Math.max(0, Math.round(top - rect.top)),
          index: Number.isInteger(index) ? index : undefined,
          timestamp: msg?.timestamp,
        });
        return;
      }
    }
  }
  function enterFocusMode(origin?: HTMLElement | null) {
    if (!connections.length || settingsOpen) return;
    captureLiveScrollAnchor();
    const returnFocus =
      origin ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    focusOriginRef.current = {
      profileId: c.id,
      returnFocus,
      returnPage: messagePage,
    };
    if (messagePage === "events") setMessagePage("live");
    setFocusMode(true);
    window.requestAnimationFrame(() => {
      if (
        !returnFocus ||
        !returnFocus.isConnected ||
        returnFocus.closest("aside, .publish, .side-detail, .workspace-status")
      ) {
        exitFocusRef.current?.focus();
      }
    });
  }
  function exitFocusMode() {
    captureLiveScrollAnchor();
    const originState = focusOriginRef.current;
    focusOriginRef.current = null;
    setFocusMode(false);
    if (originState && originState.profileId === activeIdRef.current) {
      if (originState.returnPage === "events") setMessagePage("events");
      const restore = () => {
        const target = originState.returnFocus;
        if (target && target.isConnected && target.getClientRects().length > 0) {
          target.focus({ preventScroll: true });
        }
      };
      window.requestAnimationFrame(() => window.requestAnimationFrame(restore));
    }
  }
  function toggleFocusMode(origin?: HTMLElement | null) {
    if (focusing) exitFocusMode();
    else enterFocusMode(origin);
  }
  const shortcutStateRef = useRef({
    c,
    connectionsCount: connections.length,
    settingsOpen,
    focusing,
    messagePage,
    profilesReady,
    query,
    visible,
    expanded,
    side,
    comparison,
    format,
    favoriteFromComposer,
    favoriteFromMessage,
    toggleFocusMode,
    exitFocusMode,
    dialog,
    search,
    setExpanded,
    setSettingsOpen,
    setMessagePage,
    setPaletteOpen,
  });
  shortcutStateRef.current = {
    c,
    connectionsCount: connections.length,
    settingsOpen,
    focusing,
    messagePage,
    profilesReady,
    query,
    visible,
    expanded,
    side,
    comparison,
    format,
    favoriteFromComposer,
    favoriteFromMessage,
    toggleFocusMode,
    exitFocusMode,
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
          "dialog[open], :popover-open, .subscription-menu, .template-menu, .cm-tooltip-autocomplete, .dt-popover",
        );

      if (action === "escape") {
        if (event.defaultPrevented || hasOpenOverlay()) return;
        if (st.settingsOpen) {
          event.preventDefault();
          st.setSettingsOpen(false);
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          return;
        }
        if (st.focusing) {
          event.preventDefault();
          st.exitFocusMode();
          return;
        }
        if (st.messagePage !== "live") {
          event.preventDefault();
          st.setMessagePage("live");
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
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

      if (action === "focusMode") {
        if (!st.connectionsCount) return;
        event.preventDefault();
        st.toggleFocusMode();
        return;
      }

      if (action === "quickPalette") {
        event.preventDefault();
        paletteReturnFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
        if (st.focusing) return;
        if (target?.closest(".publish .cm-editor") && st.c.format === "JSON" && st.c.body) {
          event.preventDefault();
          st.format();
        }
        return;
      }

      if (action === "favorite") {
        if (!st.focusing && target?.closest(".publish")) {
          event.preventDefault();
          st.favoriteFromComposer();
          return;
        }
        const detail = st.comparison?.message ?? st.side.selected;
        const archived = st.comparison?.archive ?? st.messagePage === "archive";
        if (!st.focusing && target?.closest(".side-detail") && detail && !archived) {
          event.preventDefault();
          st.favoriteFromMessage(detail);
          return;
        }
        if (st.messagePage !== "live") return;
        const rowId = target?.closest("article[data-message-id]")?.getAttribute("data-message-id");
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
        if (target?.closest("input, textarea, select, [contenteditable='true'], .cm-editor"))
          return;
        const delta = action === "navNext" ? 1 : -1;
        const focusedId = target
          ?.closest("article[data-message-id]")
          ?.getAttribute("data-message-id");
        const useSide = st.side.enabled && !st.focusing;
        const activeId = useSide ? (st.side.selected?.id ?? focusedId) : focusedId;
        let idx = activeId ? st.visible.findIndex((m) => m.id === activeId) : -1;
        if (idx < 0) idx = delta > 0 ? 0 : st.visible.length - 1;
        else idx = Math.max(0, Math.min(st.visible.length - 1, idx + delta));
        const nextMsg = st.visible[idx];
        if (!nextMsg) return;
        event.preventDefault();
        if (useSide) st.side.select(nextMsg);
        const rowEl = document.querySelector<HTMLElement>(
          `article[data-message-id="${CSS.escape(nextMsg.id)}"]`,
        );
        rowEl?.scrollIntoView({ block: "nearest" });
        if (!useSide) {
          rowEl?.querySelector<HTMLButtonElement>("button.entry")?.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [macPlatform]);
  const [archiveTarget, setArchiveTarget] = useState<HTMLDivElement | null>(null);
  const showBar = statusBar && !maximized && !focusing;
  const connectionStatus = c.online ? tr("已连接")
    : c.retryAt || c.mqttState === "retrying" ? tr("等待重连")
    : c.mqttState === "connecting" ? tr("连接中")
    : c.connectionFailed ? tr("连接失败") : tr("未连接");
  const address = brokerAddress(c, false);

  return (
    <>
      <div
        className={
          "shell " +
          (isDesktop ? "desktop-shell " : "") +
          (isMac ? "mac-shell " : "") +
          (hidden ? "hiddenSide " : "") +
          (focusing ? "focus-mode " : "") +
          (drawer ? "drawer" : "")
        }
      >
        {isDesktop && <TitleBar onError={tell}>{updates.status}</TitleBar>}
        {updates.dialog}
        <button className="shade" aria-label={tr("收起侧栏")} onClick={() => open(false)} />
        <ConnectionSidebar
          navMenu={navMenu}
          connections={connections}
          toggle={toggle}
          open={open}
          profilesReady={profilesReady}
          setGroupTarget={setGroupTarget}
          dialog={dialog}
          switchTo={switchTo}
          setCreatedGroups={setCreatedGroups}
          setNavMenu={setNavMenu}
          setFolded={setFolded}
          c={c}
          patchProfile={patchProfile}
          actualSubMap={actualSubMap}
          skippedSubMap={skippedSubMap}
          setMessagePage={setMessagePage}
          tell={tell}
          simulate={simulate}
          auto={auto}
          openSettings={openSettings}
          copyAddress={copyAddress}
          cloneConnection={cloneConnection}
          stream={stream}
          connectionActions={connectionActions}
          drafts={drafts}
          publisher={publisher}
          subscriptions={subscriptions}
          navigation={navigation}
        />
        <main
          ref={side.main}
          data-density={density}
          data-focus={focusing ? "true" : undefined}
          className={split ? "split-details" : undefined}
          data-publish={layout.mode}
          style={
            {
              gridTemplateColumns: split ? `minmax(0, 1fr) 12px ${side.width}px` : undefined,
              "--publish-height": layout.height ? layout.height + "px" : undefined,
            } as React.CSSProperties
          }
        >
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
                statusBar={statusBar}
                onStatusBarChange={visible => {
                  localStorage.setItem("mqdesk.statusBar", visible ? "visible" : "hidden");
                  setStatusBar(visible);
                }}
                onDensityChange={(value) => {
                  const list = document.querySelector(".message-panel .messages");
                  if (list) {
                    const top = list.getBoundingClientRect().top;
                    const row = Array.from(
                      list.querySelectorAll<HTMLElement>("article, details"),
                    ).find((item) => item.getBoundingClientRect().bottom > top);
                    if (row?.dataset.messageId && paused) {
                      readingPosition.current = {
                        id: row.dataset.messageId,
                        offset: top - row.getBoundingClientRect().top,
                      };
                    } else if (row?.tagName === "DETAILS") {
                      const before = row.getBoundingClientRect().top;
                      requestAnimationFrame(() => {
                        list.scrollTop += row.getBoundingClientRect().top - before;
                      });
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
                  .filter((profile) => !initial.some((demo) => demo.id === profile.id))
                  .map((profile) => ({
                    ...profileSettings(profile),
                    password: profile.password,
                    subscriptions: profile.subscriptions,
                  }))}
                favorites={favorites}
                scheduledTasks={isDesktop ? realScheduled : simTasks}
                onImport={(backup) => addImportedProfiles(backup.profiles, backup.groups, backup)}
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
            <MessageActions focusMode={focusing} profile={c} hasBaseline={!!manual} saveCommands={saveCommands} tell={tell} onAction={messageAction}>
              <header className="connection">
                {!focusing && (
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
                )}
                {!focusing && hidden && (
                  <button
                    className="desktop"
                    onClick={() => toggle(false)}
                    aria-label={tr("展开导航")}
                  >
                    <PanelLeft />
                  </button>
                )}
                {c.restore === "failed" && (
                  <button className="btn retry-restore" onClick={stream.restore} title={t("retryRestore")}>
                    <RotateCw />
                    <span>{t("retryRestore")}</span>
                  </button>
                )}
                <div className="connection-info grow min-w-0">
                  <div className="name">
                    <h1 title={c.name}>{c.name}</h1>
                    <b className={c.online ? "online" : ""} title={connectionStatus}>
                      <i className={statusClass(c)} />
                      <span>{connectionStatus}</span>
                    </b>
                    {!showBar && isDesktop && c.real && <div ref={setArchiveTarget} />}
                    {c.failure && (
                      <button
                        className="failure-toggle"
                        aria-expanded={!c.failureHidden}
                        aria-label={tr("失败详情") + " ×" + c.failure.count}
                        title={tr("失败详情") + " ×" + c.failure.count}
                        aria-controls={c.failureHidden ? undefined : "connection-failure"}
                        onClick={() => patch({ failureHidden: !c.failureHidden })}
                      >
                        <CircleAlert />
                        <span>
                          {tr("失败详情")} ×{c.failure.count}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
                {focusing ? (
                  <button
                    ref={exitFocusRef}
                    type="button"
                    className="btn focus-exit"
                    title={shortcutHint("focusMode", macPlatform)}
                    aria-label={tr("退出专注")}
                    onClick={exitFocusMode}
                  >
                    <Minimize2 />
                    <span>{tr("退出专注")}</span>
                  </button>
                ) : (
                  <>
                <button
                  type="button"
                  className="stats stats-trigger"
                  aria-haspopup="dialog"
                  aria-expanded={statsOpen}
                  title={tr("查看消息统计详情")}
                  aria-label={tr("查看消息统计详情")}
                  onClick={openStats}
                >
                  <ChartColumn className="stats-compact" />
                  <span className="stats-details">
                    <ArrowDownLeft />
                    {t("ui.received")}
                    <strong>{c.totals.rx}</strong> <span>{formatTotalBytes(c.totals.rxBytes, true)}</span>
                    <em />
                    <ArrowUpRight />
                    {t("ui.send")}
                    <strong>{c.totals.tx}</strong> <span>{formatTotalBytes(c.totals.txBytes, true)}</span>
                  </span>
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
                  </>
                )}
              </header>
              <MessagePanel
                messagePage={messagePage}
                focusMode={focusing}
                onToggleFocusMode={toggleFocusMode}
                side={side}
                onArchiveClear={() => {
                  deleteArchiveState(c.id);
                  setArchiveRevision(value => value + 1);
                }}
                setMessagePage={setMessagePage}
                isMessagePage={isMessagePage}
                c={c}
                subscriptionWrites={subscriptionWrites}
                dialog={dialog}
                tell={tell}
                fillFromMessage={fillFromMessage}
                tolerant={tolerant}
                copyAddress={copyAddress}
                liveSearchRef={liveSearchRef}
                macPlatform={macPlatform}
                actualSubMap={actualSubMap}
                density={density}
                readingPosition={readingPosition}
                actualSubs={actualSubs}
                favoriteFromMessage={favoriteFromMessage}
                stream={stream}
                connectionActions={connectionActions}
                drafts={drafts}
                subscriptions={subscriptions}
              />
              <div
                className="panel-splitter"
                role="separator"
                aria-label={tr("调整消息记录和发布消息高度")}
                tabIndex={0}
                {...layout.splitter}
              />
              <PublishPanel
                hidden={focusing}
                publishFolded={publishFolded}
                layout={layout}
                c={c}
                maximized={maximized}
                applyFavorite={applyFavorite}
                setFavoriteDraft={setFavoriteDraft}
                tell={tell}
                side={side}
                split={split}
                macPlatform={macPlatform}
                openHistory={openHistory}
                setFavoritesOpen={setFavoritesOpen}
                favoriteFromComposer={favoriteFromComposer}
                drafts={drafts}
                publisher={publisher}
              />
              {!maximized && !focusing && (side.enabled || comparison) && isMessagePage && !settingsOpen && (
                <SideDetail
                  panel={side}
                  archive={messagePage === "archive"}
                  analysis={comparison && {
                    request: comparison,
                    title: tr("对比"),
                    background: comparison.background,
                    onBackgroundChange: (background) =>
                      setComparisons((prev) =>
                        prev[c.id]
                          ? { ...prev, [c.id]: { ...prev[c.id], background } }
                          : prev,
                      ),
                    close: () => compare(undefined),
                    content: <PreviousMessage key={comparison.message.id}
                      current={comparison} manual={manual} profileId={c.id} real={c.real}
                      archiveRevision={archiveRevision} clearBaseline={() => setBaseline(undefined)}
                      cached={manual
                        ? c.real && manual.archive ? undefined : c.logs.find(row => row.id === cachedMessageId(manual))
                        : comparison.previous} />,
                  }}
                  logs={c.logs}
                  visible={visible}
                  matcher={matcher}
                  receiveView={receiveView}
                  tolerant={tolerant}
                  fill={fillFromMessage}
                  favorite={favoriteFromMessage}
                  tell={tell}
                />
              )}
            </MessageActions>
          )}
        </main>
        {isDesktop && (
          <ArchiveStatus
            target={archiveTarget}
            profileId={c.real ? c.id : ""}
            name={c.name}
            policy={() => {
              flushSync(openSettings);
              document.getElementById("archive-policy")?.focus();
            }}
            clear={() => {
              flushSync(() => {
                setSettingsOpen(false);
                if (maximized) layout.change("normal");
                if (messagePage !== "archive") side.select(undefined);
                setMessagePage("archive");
              });
              const button = document.querySelector<HTMLButtonElement>("#clear-archive");
              if (!button || button.disabled) return false;
              button.click();
              return true;
            }}
          />
        )}
        {showBar && (
          <div className="workspace-status">
            {connections.length ? (
              <>
                <div className="broker-info">
                  <button className="broker-link" disabled={!address}
                    title={address || tr("请输入有效的主机地址")}
                    aria-label={tr("复制链接") + " " + address}
                    onClick={() => copyAddress(brokerAddress(c))}>
                    {address || "—"}
                  </button>
                  <span className="broker-version">MQTT {c.version}</span>
                </div>
                <span className="connection-count" title={tr("已连接")}>
                  {connections.filter(item => item.online).length}/{connections.length}
                </span>
                <ConnectionRates id={c.id} store={statsStore} onClick={openStats} />
                {isDesktop && c.real && <div ref={setArchiveTarget} />}
              </>
            ) : "—"}
          </div>
        )}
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
                  {tr("删除「{{name}}」及其所有子分组？所有连接将移到上一级。", {
                    name: groupTarget,
                  })}
                </p>
                <footer>
                  <button className="btn" onClick={dismissModal} disabled={savingProfile}>
                    {t("backup.cancel")}
                  </button>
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
                  const name = String(new FormData(event.currentTarget).get("group")).trim();
                  void changeGroup(name);
                }}
              >
                <label>
                  {tr("分组名称")}
                  <input
                    name="group"
                    defaultValue={modal === "重命名分组" ? groupTarget.split("/").at(-1) : ""}
                    autoFocus
                    required
                  />
                </label>
                <footer>
                  <button type="button" className="btn" onClick={dismissModal}>
                    {t("backup.cancel")}
                  </button>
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
                  <button className="btn" onClick={dismissModal} disabled={savingProfile}>
                    {t("backup.cancel")}
                  </button>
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
                <p>{tr("清空当前连接的实时消息并重置收发统计？已保存的历史消息不受影响。")}</p>
                <footer>
                  <button className="btn" onClick={dismissModal}>
                    {t("backup.cancel")}
                  </button>
                  <button
                    className="btn danger"
                    onClick={async () => {
                      try {
                        if (c.real) await clearLiveMessages(c.id);
                      } catch (error) {
                        tell(tr("操作失败：{{error}}", { error: String(error) }));
                        return;
                      }
                      clearStream(c.id);
                      if (activeIdRef.current === c.id) side.select(undefined);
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
                    c.subscriptions.filter((s) => s !== sub).map((s) => s.topic),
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
                            (t.includes("#") && (t !== "#" || i !== a.length - 1)),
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
                    <input autoFocus required name="topic" defaultValue={sub.topic} />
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
                  {!sub && <small>{tr("每行一个 Topic，批量添加时共用下方设置")}</small>}
                </label>
                <label>
                  {tr("显示别名")}
                  <input
                    name="alias"
                    defaultValue={sub?.alias}
                    placeholder={sub ? tr("可选") : tr("可选，仅限单条订阅")}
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
                      defaultChecked={color === (sub?.color ?? palette[c.subscriptions.length % 5])}
                    />
                  ))}
                </div>
                <footer>
                  {sub && (
                    <button
                      className="link red"
                      type="button"
                      onClick={() =>
                        void saveSubscriptions(c.subscriptions.filter((s) => s !== sub))
                      }
                    >
                      {tr("取消订阅")}
                    </button>
                  )}
                  <div className="grow" />
                  <button type="button" className="btn" onClick={dismissModal}>
                    {t("backup.cancel")}
                  </button>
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
                    prev.filter((name) => name !== v.group && !v.group.startsWith(name + "/")),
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
                remove={modal === "连接设置" ? () => dialog("删除连接") : undefined}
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
                  nextRun: task.enabled && c.online && status ? status.nextRun : 0,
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
              window.requestAnimationFrame(() => statsButtonRef.current?.focus());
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
            workspaceCommands={
              connections.length > 0 && !settingsOpen
                ? [
                    {
                      id: "toggle-focus",
                      name: tr("切换专注模式"),
                      hint: tr("隐藏侧栏、发布区、详情和底部状态栏"),
                      shortcut: shortcutHint("focusMode", macPlatform),
                      run: () => toggleFocusMode(paletteReturnFocusRef.current),
                    },
                  ]
                : []
            }
            onSelectConnection={(id) => switchTo(id)}
            onApplyCommand={(cmd) => applyFavorite(cmd)}
            close={(restoreFocus = true) => {
              setPaletteOpen(false);
              if (restoreFocus) {
                window.requestAnimationFrame(() => paletteReturnFocusRef.current?.focus());
              }
            }}
          />
        )}
        {!modal &&
          !favoritesOpen &&
          !favoriteDraft &&
          !scheduledOpen &&
          !statsOpen &&
          !paletteOpen &&
          (note ||
            (undoFill && (
              <output className="message-fill">
                {tr("已填入发布区")} ·{" "}
                <button
                  onClick={() => {
                    patch(undoFill);
                    setEditorVersion((version) => version + 1);
                  }}
                >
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
          if (!validBrokerHost(draft.host)) {
            return setError(draft.host.includes("@")
              ? tr("请在认证字段中填写用户名和密码")
              : tr("请输入有效的主机地址"));
          }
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
        save(
          {
            ...draft,
            path: ws ? draft.path : "/mqtt",
            caPem: tls ? draft.caPem.trim() : "",
            sessionExpiry: draft.version === "5.0" ? draft.sessionExpiry : 0,
            interval: draft.interval || "5",
          },
          saveOnly,
        );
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
                  port: defaultPorts[e.target.value as keyof typeof defaultPorts],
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
                const result = parseBrokerPaste(event.clipboardData.getData("text/plain"), draft);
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
              (ws ? tr("已识别协议、主机、端口和 WebSocket 路径") : tr("已识别协议、主机和端口"))}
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
              value={Number.isNaN(draft.sessionExpiry) ? "" : draft.sessionExpiry}
              onChange={(e) => set({ ...draft, sessionExpiry: e.target.valueAsNumber })}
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
              onChange={(e) => set({ ...draft, autoReconnect: e.target.checked })}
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
                  onChange={(e) => updateWill({ format: e.target.value as PayloadFormat })}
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
          <button type="button" className="link red" onClick={remove} disabled={saving}>
            <Trash2 /> {tr("删除连接")}
          </button>
        )}
        {remove && <div className="grow" />}
        <button type="button" className="btn" onClick={dismissModal}>
          {t("backup.cancel")}
        </button>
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
