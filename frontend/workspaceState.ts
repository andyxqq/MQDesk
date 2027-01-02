import { views, type View } from "./payload";

export type WorkspacePage = "live" | "archive" | "events";
export type WorkspaceView = "list" | "table";
export type DetailRegularTab = "payload" | "properties";
export type ArchivePageSize = 50 | 200 | 500;

export const WORKSPACE_STATE_VERSION = 1 as const;
const workspaceStatePrefix = "mqdesk.workspaceState.";
const archivePageSizes: readonly number[] = [50, 200, 500];

export const legacyReceiveViewKey = "mqdesk.receiveView";
export const legacyDetailWidthKey = "mqdesk.detailWidth";
export const legacySideDetailKey = "mqdesk.sideDetail";
export const legacyPublishHeightKey = "mqdesk.publishHeight";
export const legacyPublishFoldedKey = "mqdesk.publishFolded";

export const workspaceStateKey = (profileId: string) => `${workspaceStatePrefix}${profileId}`;
export const workspaceViewKey = (page: WorkspacePage, view: WorkspaceView = "list") =>
  `${page}:${view}`;

/**
 * Persisted per-view preferences (cross-restart).
 * Never store search text, pause snapshots, selected rows, analysis tabs, scroll positions,
 * message samples, passwords, or full connection URLs.
 */
export type PersistedViewPrefs = {
  format?: View;
  pageSize?: ArchivePageSize;
  /** Reserved for monitoring/table views (C2–C4). */
  currentTableId?: string;
  /** Reserved for custom column/field identifiers (C3/C6). */
  customFields?: string[];
};

/**
 * Persisted per-connection layout & view preferences (local-only, versioned).
 */
export type PersistedProfilePrefs = {
  version: typeof WORKSPACE_STATE_VERSION;
  defaultView?: WorkspaceView;
  sideDetail?: boolean;
  detailWidth?: number;
  detailTab?: DetailRegularTab;
  publishFolded?: boolean;
  publishHeight?: number;
  views: Record<string, PersistedViewPrefs>;
};

export type ScrollAnchor = {
  id: string;
  offset: number;
  index?: number;
  timestamp?: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function getStorage(storage?: StorageLike): StorageLike | undefined {
  if (storage) return storage;
  return typeof localStorage !== "undefined" ? localStorage : undefined;
}

function emptyPrefs(): PersistedProfilePrefs {
  return { version: WORKSPACE_STATE_VERSION, views: {} };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function validDimension(value: unknown, min: number, max = 4000): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (value < min || value > max) return undefined;
  return Math.round(value);
}

function sanitizeViewPrefs(raw: unknown): PersistedViewPrefs {
  if (!isPlainObject(raw)) return {};
  const result: PersistedViewPrefs = {};
  if (typeof raw.format === "string" && (views as readonly string[]).includes(raw.format)) {
    result.format = raw.format as View;
  }
  if (typeof raw.pageSize === "number" && archivePageSizes.includes(raw.pageSize)) {
    result.pageSize = raw.pageSize as ArchivePageSize;
  }
  if (typeof raw.currentTableId === "string" && raw.currentTableId.length <= 200) {
    result.currentTableId = raw.currentTableId;
  }
  if (
    Array.isArray(raw.customFields) &&
    raw.customFields.length <= 200 &&
    raw.customFields.every((item) => typeof item === "string" && item.length <= 200)
  ) {
    result.customFields = raw.customFields;
  }
  return result;
}

function hasViewPrefs(prefs: PersistedViewPrefs) {
  return Object.keys(prefs).length > 0;
}

function isValidViewKey(key: string) {
  return /^(?:live|archive|events):(?:list|table)$/.test(key);
}

/**
 * Parse and sanitize persisted profile preferences, dropping invalid fields independently
 * so corrupted entries fall back without blocking connection startup.
 */
export function parsePersistedProfile(raw: unknown): PersistedProfilePrefs {
  if (!isPlainObject(raw) || raw.version !== WORKSPACE_STATE_VERSION) return emptyPrefs();
  const result = emptyPrefs();
  if (raw.defaultView === "list" || raw.defaultView === "table") {
    result.defaultView = raw.defaultView;
  }
  if (typeof raw.sideDetail === "boolean") {
    result.sideDetail = raw.sideDetail;
  }
  const detailWidth = validDimension(raw.detailWidth, 300);
  if (detailWidth !== undefined) {
    result.detailWidth = detailWidth;
  }
  if (raw.detailTab === "payload" || raw.detailTab === "properties") {
    result.detailTab = raw.detailTab;
  }
  if (typeof raw.publishFolded === "boolean") {
    result.publishFolded = raw.publishFolded;
  }
  const publishHeight = validDimension(raw.publishHeight, 40);
  if (publishHeight !== undefined) {
    result.publishHeight = publishHeight;
  }
  if (isPlainObject(raw.views)) {
    for (const [key, value] of Object.entries(raw.views)) {
      if (!isValidViewKey(key)) continue;
      const sanitized = sanitizeViewPrefs(value);
      if (hasViewPrefs(sanitized)) result.views[key] = sanitized;
    }
  }
  return result;
}

export function loadProfilePrefs(profileId: string, storage?: StorageLike): PersistedProfilePrefs {
  const store = getStorage(storage);
  if (!profileId || !store) return emptyPrefs();
  try {
    const text = store.getItem(workspaceStateKey(profileId));
    if (!text) return emptyPrefs();
    return parsePersistedProfile(JSON.parse(text));
  } catch {
    return emptyPrefs();
  }
}

export function saveProfilePrefs(
  profileId: string,
  prefs: PersistedProfilePrefs,
  persist = true,
  storage?: StorageLike,
): PersistedProfilePrefs {
  const sanitized = parsePersistedProfile(prefs);
  if (!persist || !profileId) return sanitized;
  const store = getStorage(storage);
  if (!store) return sanitized;
  try {
    const hasFields =
      sanitized.defaultView !== undefined ||
      sanitized.sideDetail !== undefined ||
      sanitized.detailWidth !== undefined ||
      sanitized.detailTab !== undefined ||
      sanitized.publishFolded !== undefined ||
      sanitized.publishHeight !== undefined ||
      Object.keys(sanitized.views).length > 0;
    if (hasFields) {
      store.setItem(workspaceStateKey(profileId), JSON.stringify(sanitized));
    } else {
      store.removeItem(workspaceStateKey(profileId));
    }
  } catch {
    /* Storage quota or disabled storage should not break UI interaction. */
  }
  return sanitized;
}

export function updateProfilePrefs(
  profileId: string,
  patch: Partial<Omit<PersistedProfilePrefs, "version" | "views">>,
  persist = true,
  storage?: StorageLike,
): PersistedProfilePrefs {
  const current = loadProfilePrefs(profileId, storage);
  const next: PersistedProfilePrefs = {
    ...current,
    ...patch,
    version: WORKSPACE_STATE_VERSION,
    views: current.views,
  };
  for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
    if (patch[key] === undefined) delete next[key];
  }
  return saveProfilePrefs(profileId, next, persist, storage);
}

export function updateViewPrefs(
  profileId: string,
  page: WorkspacePage,
  view: WorkspaceView,
  patch: Partial<PersistedViewPrefs>,
  persist = true,
  storage?: StorageLike,
): PersistedProfilePrefs {
  const current = loadProfilePrefs(profileId, storage);
  const key = workspaceViewKey(page, view);
  const merged: PersistedViewPrefs = { ...current.views[key], ...patch };
  for (const field of Object.keys(patch) as (keyof PersistedViewPrefs)[]) {
    if (patch[field] === undefined) delete merged[field];
  }
  const nextViews = { ...current.views };
  const sanitizedView = sanitizeViewPrefs(merged);
  if (hasViewPrefs(sanitizedView)) nextViews[key] = sanitizedView;
  else delete nextViews[key];
  return saveProfilePrefs(
    profileId,
    { ...current, version: WORKSPACE_STATE_VERSION, views: nextViews },
    persist,
    storage,
  );
}

export function deleteProfilePrefs(profileId: string, storage?: StorageLike): void {
  const store = getStorage(storage);
  if (!profileId || !store) return;
  try {
    store.removeItem(workspaceStateKey(profileId));
  } catch {
    /* Ignore storage cleanup failures. */
  }
}

export function getViewPrefs(
  prefs: PersistedProfilePrefs,
  page: WorkspacePage,
  view: WorkspaceView = "list",
): PersistedViewPrefs {
  return prefs.views[workspaceViewKey(page, view)] ?? {};
}

export function resolveLegacyReceiveView(storage?: StorageLike): View {
  const store = getStorage(storage);
  const raw = store?.getItem(legacyReceiveViewKey);
  return views.find((v) => v === raw) ?? "Text";
}

export function resolveLegacyDetailWidth(storage?: StorageLike): number {
  const store = getStorage(storage);
  return validDimension(Number(store?.getItem(legacyDetailWidthKey)), 300) ?? 380;
}

export function resolveLegacySideDetail(storage?: StorageLike): boolean {
  const store = getStorage(storage);
  return store?.getItem(legacySideDetailKey) !== "0";
}

export function resolveLegacyPublishHeight(storage?: StorageLike): number | undefined {
  const store = getStorage(storage);
  const raw = store?.getItem(legacyPublishHeightKey);
  if (!raw) return undefined;
  return validDimension(Number(raw), 40);
}

export function resolveLegacyPublishFolded(storage?: StorageLike): boolean {
  const store = getStorage(storage);
  return store?.getItem(legacyPublishFoldedKey) === "1";
}

export function resolveDetailWidth(
  profileId: string,
  storage?: StorageLike,
): number {
  const prefs = loadProfilePrefs(profileId, storage);
  return prefs.detailWidth ?? resolveLegacyDetailWidth(storage);
}

export function resolveSideDetail(
  profileId: string,
  storage?: StorageLike,
): boolean {
  const prefs = loadProfilePrefs(profileId, storage);
  return prefs.sideDetail ?? resolveLegacySideDetail(storage);
}

export function resolveDetailTab(
  profileId: string,
  storage?: StorageLike,
): DetailRegularTab {
  const prefs = loadProfilePrefs(profileId, storage);
  return prefs.detailTab ?? "payload";
}

export function resolvePublishFolded(
  profileId: string,
  storage?: StorageLike,
): boolean {
  const prefs = loadProfilePrefs(profileId, storage);
  return prefs.publishFolded ?? resolveLegacyPublishFolded(storage);
}

export function resolvePublishHeight(
  profileId: string,
  storage?: StorageLike,
): number | undefined {
  const prefs = loadProfilePrefs(profileId, storage);
  return prefs.publishHeight ?? resolveLegacyPublishHeight(storage);
}

export function resolveReceiveFormat(
  profileId: string,
  page: WorkspacePage,
  view: WorkspaceView = "list",
  storage?: StorageLike,
): View {
  const prefs = loadProfilePrefs(profileId, storage);
  return getViewPrefs(prefs, page, view).format ?? resolveLegacyReceiveView(storage);
}

export function resolveArchivePageSize(
  profileId: string,
  view: WorkspaceView = "list",
  storage?: StorageLike,
): ArchivePageSize {
  const prefs = loadProfilePrefs(profileId, storage);
  return getViewPrefs(prefs, "archive", view).pageSize ?? 50;
}

/**
 * Find the exact anchor message index or the nearest available fallback when the anchored
 * message has been evicted from the live cache.
 */
export function findAnchorIndex<T extends { id: string; timestamp?: number }>(
  messages: readonly T[],
  anchor: ScrollAnchor | null | undefined,
): { index: number; evicted: boolean } {
  if (!anchor || !messages.length) return { index: -1, evicted: false };
  const exact = messages.findIndex((item) => item.id === anchor.id);
  if (exact >= 0) return { index: exact, evicted: false };
  if (typeof anchor.timestamp === "number" && Number.isFinite(anchor.timestamp)) {
    let bestIndex = -1;
    let bestDiff = Infinity;
    for (let i = 0; i < messages.length; i++) {
      const ts = messages[i].timestamp;
      if (typeof ts !== "number" || !Number.isFinite(ts)) continue;
      const diff = Math.abs(ts - anchor.timestamp);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0) return { index: bestIndex, evicted: true };
  }
  const fallback =
    typeof anchor.index === "number" && Number.isFinite(anchor.index)
      ? Math.max(0, Math.min(messages.length - 1, Math.round(anchor.index)))
      : 0;
  return { index: fallback, evicted: true };
}
