import { desktopCall, saveFile, type Message } from "./desktop";
import { messageSize } from "./payload";

export type ArchiveMessage = Omit<Message, "id" | "stamp"> & {
  id: number;
  timestamp: number;
};
export type MessageQuery = {
  topic: string;
  from: number;
  to: number;
  direction: "all" | "rx" | "tx";
  live?: boolean;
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

export async function readMessages(
  profileId: string,
  query: MessageQuery,
  demo?: Message[],
): Promise<ArchiveMessage[]> {
  if (!demo)
    return (
      (await desktopCall<ArchiveMessage[]>("Messages", profileId, query)) ?? []
    );
  // Demo rows only carry local clock times. Reconstruct the most recent matching day.
  const now = new Date();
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
    if (
      (query.topic &&
        !m.topic.includes(query.topic) &&
        !m.text.includes(query.topic)) ||
      (query.direction !== "all" && query.direction !== (m.sent ? "tx" : "rx"))
    )
      continue;
    const [h, min, s = 0, ms = 0] = m.stamp.split(/[:.]/).map(Number);
    const when = new Date(now);
    when.setHours(h, min, s, ms);
    if (when > now) when.setDate(when.getDate() - 1);
    const timestamp = when.getTime();
    if (
      (query.from && timestamp < query.from) ||
      (query.to && timestamp > query.to)
    )
      continue;
    rows.push({ ...m, id, timestamp, size: messageSize(m) });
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
) {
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
  const filename = `mqdesk-${name.replace(/[\\/:*?"<>|]/g, "_")}-${Date.now()}.${format}`;
  const blob = new Blob(chunks, {
    type: csv ? "text/csv;charset=utf-8" : "application/json",
  });
  const saved = await saveFile(filename, await blob.text(), blob.type);
  return { count, canceled: saved.canceled, path: saved.path, filename };
}
