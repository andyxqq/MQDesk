import {
  desktopCall,
  desktopCallWithSignal,
  saveFile,
  type Message,
} from "./desktop";
import { fieldMatcher, type FieldFilter } from "./messageFilter";
import { displayPayload, messageSize } from "./payload";

export type ArchiveHealth = {
  enabled: boolean;
  queued: number;
  capacity: number;
  backlogged: boolean;
  committed: number;
  failed: number;
  profileFailed: number;
  writeFailed: boolean;
  lastSuccess: number;
  lastError: string;
  lastErrorAt: number;
  databaseBytes: number;
  freeBytes: number;
};
export const archiveHealth = (profileId: string) =>
  desktopCall<ArchiveHealth>("ArchiveHealth", profileId);
export const acknowledgeArchiveError = (failed: number) =>
  desktopCall<void>("AcknowledgeArchiveError", failed);

export type ArchiveMessage = Omit<Message, "id" | "stamp"> & {
  id: number;
  timestamp: number;
  sourceId?: string;
};
export function toArchiveDetail(row: ArchiveMessage): Message {
  return { ...row, id: `archive-${row.sourceId ?? row.id}`, stamp: formatStamp(new Date(row.timestamp)) };
}
export type MessageQuery = {
  topic: string;
  exactTopic?: string;
  fieldFilter?: FieldFilter;
  previousTo?: number;
  exactId?: number;
  excludedTopics?: string[];
  exclude?: string;
  matchCase?: boolean;
  regex?: boolean;
  from: number;
  to: number;
  direction: "all" | "rx" | "tx";
  live?: boolean;
  startup?: boolean;
  before: number;
  limit: number;
};
export type MessagePolicy = { enabled: boolean; limit: number; days: number };
export const loadMessagePolicy = () =>
  desktopCall<MessagePolicy>("GetMessagePolicy");
export const saveMessagePolicy = (policy: MessagePolicy) =>
  desktopCall<void>("SaveMessagePolicy", policy);
export const clearLiveMessages = (profileId: string) =>
  desktopCall<void>("ClearLiveMessages", profileId);
export const clearMessages = (profileId: string) =>
  desktopCall<void>("ClearMessages", profileId);

export const archiveRanges = {
  all: "全部",
  "5m": "最近 5 分钟",
  "1h": "最近 1 小时",
  "24h": "最近 24 小时",
  today: "今天",
};
export type ArchiveRange = keyof typeof archiveRanges;

export function archiveBounds(range: ArchiveRange, now = Date.now()) {
  if (range === "all") return { from: 0, to: 0 };
  const from =
    range === "today"
      ? new Date(now).setHours(0, 0, 0, 0)
      : now - { "5m": 5, "1h": 60, "24h": 1440 }[range] * 60000;
  return { from, to: now };
}

export function formatStamp(d = new Date()) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

export async function readMessages(
  profileId: string,
  query: MessageQuery,
  demo?: Message[],
  signal?: AbortSignal,
): Promise<ArchiveMessage[]> {
  if (!demo) {
    const rows = signal
      ? await desktopCallWithSignal<ArchiveMessage[]>(
          "Messages",
          signal,
          profileId,
          query,
        )
      : await desktopCall<ArchiveMessage[]>("Messages", profileId, query);
    return rows ?? [];
  }
  // Demo rows only carry local clock times. Reconstruct the most recent matching day.
  const flags = query.matchCase ? "" : "i";
  let topicRe: RegExp | null = null;
  let excludeRe: RegExp | null = null;
  if (query.regex) {
    if (query.topic) {
      try {
        topicRe = new RegExp(query.topic, flags);
      } catch {
        throw new Error("搜索正则表达式无效");
      }
    }
    if (query.exclude) {
      try {
        excludeRe = new RegExp(query.exclude, flags);
      } catch {
        throw new Error("排除正则表达式无效");
      }
    }
  }
  const normalize = (value: string) =>
    query.matchCase ? value : value.toLowerCase();
  const term = normalize(query.topic);
  const omitted = normalize(query.exclude ?? "");
  const now = new Date();
  const checkField = query.fieldFilter && fieldMatcher(query.fieldFilter);
  const rows: ArchiveMessage[] = [];
  for (
    let id = Math.min(
      demo.length,
      query.before ? query.before - 1 : demo.length,
    );
    id > 0 && rows.length < query.limit;
    id--
  ) {
    const m = demo[id - 1];
    if (query.direction !== "all" && query.direction !== (m.sent ? "tx" : "rx"))
      continue;
    if (query.exactTopic && m.topic !== query.exactTopic) continue;
    if (query.excludedTopics?.includes(m.topic)) continue;
    if (checkField && !checkField(m)) continue;
    const full =
      /^(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(
        m.stamp,
      );
    const when = new Date(now);
    if (full) {
      const [, mo, day, h, min, s] = full.map(Number);
      const ms = full[6] ? Number(full[6].padEnd(3, "0")) : 0;
      when.setMonth(mo - 1, day);
      when.setHours(h, min, s, ms);
      if (when > now) when.setFullYear(when.getFullYear() - 1);
    } else {
      const [h, min, s = 0, ms = 0] = m.stamp.split(/[:.]/).map(Number);
      when.setHours(h, min, s, ms);
      if (when > now) when.setDate(when.getDate() - 1);
    }
    const timestamp = m.timestamp ?? when.getTime();
    if (
      (query.from && timestamp < query.from) ||
      (query.to && timestamp > query.to)
    )
      continue;
    const payload = m.binary ? displayPayload(m, "Text") : m.text;
    if (query.regex) {
      if (excludeRe && excludeRe.test(payload)) continue;
      if (topicRe && !topicRe.test(m.topic) && !topicRe.test(payload)) continue;
    } else {
      const body = normalize(payload);
      if (omitted && body.includes(omitted)) continue;
      if (term && !normalize(m.topic).includes(term) && !body.includes(term))
        continue;
    }
    rows.push({ ...m, id, sourceId: m.id, timestamp, size: messageSize(m) });
  }
  return rows;
}

function csvCell(value: unknown) {
  let text = String(value);
  // Keep untrusted topics and payloads from executing as spreadsheet formulas.
  if (/^\s*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function exportMessages(
  profileId: string,
  name: string,
  query: MessageQuery,
  format: "json" | "csv",
  demo?: Message[],
  signal = new AbortController().signal,
) {
  const filename = `mqdesk-${name.replace(/[\\/:*?"<>|]/g, "_")}-${Date.now()}.${format}`;
  if (!demo) {
    const result = await desktopCallWithSignal<{ count: number; path: string }>(
      "ExportMessages",
      signal,
      profileId,
      query,
      filename,
    );
    return { ...result, canceled: !result.path, filename };
  }
  const csv = format === "csv";
  const chunks: BlobPart[] = [
    csv
      ? "\uFEFFtimestamp,direction,topic,qos,retain,size,encoding,payload\r\n"
      : "[\n",
  ];
  let count = 0;
  const page = { ...query, before: 0, limit: 500 };
  for (;;) {
    const rows = await readMessages(profileId, page, demo);
    const lines = rows.map((m) => {
      const entry = {
        timestamp: new Date(m.timestamp).toISOString(),
        direction: m.sent ? "tx" : "rx",
        topic: m.topic,
        qos: m.qos,
        retain: m.retain,
        size: m.size,
        encoding: m.binary ? "base64" : "utf-8",
        payload: m.binary || m.text,
      };
      return csv
        ? Object.values(entry).map(csvCell).join(",") + "\r\n"
        : JSON.stringify(entry);
    });
    if (rows.length && !csv && count) chunks.push(",\n");
    chunks.push(new Blob([lines.join(csv ? "" : ",\n")]));
    count += rows.length;
    if (rows.length < page.limit) break;
    page.before = rows[rows.length - 1].id;
  }
  if (!count) return { count, canceled: false, path: "", filename: "" };
  if (!csv) chunks.push("\n]");
  const blob = new Blob(chunks, {
    type: csv ? "text/csv;charset=utf-8" : "application/json",
  });
  const content = await blob.text();
  signal.throwIfAborted();
  const saved = await saveFile(filename, content, blob.type);
  return { count, canceled: saved.canceled, path: saved.path, filename };
}
