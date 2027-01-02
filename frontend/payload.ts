import type { Message } from "./desktop";
import { tr } from "./i18n";

export const formats = ["JSON", "Text", "Hex", "Base64"] as const;
export type PayloadFormat = (typeof formats)[number];
export const views = ["Text", "GBK", "ASCII", "Hex", "Base64"] as const;
export type View = (typeof views)[number];
export const viewLabel = (view: View) =>
  view === "Text" ? "UTF-8" : view === "Hex" ? "HEX" : view;
const encoder = new TextEncoder();
const hex = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, "0").toUpperCase(),
);

// Binary payloads cross the desktop bridge as Base64. Keep valid UTF-8 as text.
export function binaryInput(format: PayloadFormat, text: string) {
  if (format === "Text" || format === "JSON") return undefined;
  const input = text.replace(/\s/g, "");
  if (format === "Hex") {
    if (input.length % 2 || /[^\da-f]/i.test(input))
      throw new Error(tr("HEX 需要成对的十六进制数字"));
    return input.replace(/../g, (pair) =>
      String.fromCharCode(parseInt(pair, 16)),
    );
  }
  try {
    const raw = atob(input);
    if (btoa(raw) === input) return raw;
  } catch {
    /* Report the same error for invalid characters and padding. */
  }
  throw new Error(tr("Base64 格式无效，请检查字符和补位"));
}

export function inputSize(format: PayloadFormat, text: string) {
  try {
    return `${binaryInput(format, text)?.length ?? encoder.encode(text).length} B`;
  } catch {
    return tr("格式有误");
  }
}

export function simulatedPayload(format: PayloadFormat, text: string) {
  const raw = binaryInput(format, text);
  if (raw === undefined) return { text };
  return { text: "", binary: btoa(raw), size: raw.length };
}

export type BinaryFrame = { source: string; bytes: Uint8Array };

export function detailPayload(
  m: Message,
  view: View,
): { text: string; binary?: BinaryFrame } {
  return m.binary && view === "Text"
    ? binaryText(m.binary)
    : { text: displayPayload(m, view) };
}

function binaryText(base64: string) {
  try {
    const source = atob(base64);
    const bytes = Uint8Array.from(source, (c) => c.charCodeAt(0));
    return {
      text: new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
      binary: { source, bytes },
    };
  } catch {
    return { text: tr("Base64 格式无效，请检查字符和补位") };
  }
}

export function displayPayload(
  m: Message,
  view: View = m.binary ? "Hex" : "Text",
) {
  if (view === "Text")
    return m.binary ? binaryText(m.binary).text : (m.text ?? "");
  if (view === "Base64" && m.binary) return m.binary;
  let data: Uint8Array;
  try {
    data = m.binary
      ? Uint8Array.from(atob(m.binary), (c) => c.charCodeAt(0))
      : encoder.encode(m.text);
  } catch {
    return tr("Base64 格式无效，请检查字符和补位");
  }
  if (view === "GBK") return new TextDecoder("gbk").decode(data);
  if (view === "Hex") return Array.from(data, (b) => hex[b]).join(" ");
  if (view === "ASCII")
    return Array.from(data, (b) =>
      b >= 32 && b <= 126 ? String.fromCharCode(b) : ".",
    ).join("");
  let raw = "";
  for (let i = 0; i < data.length; i += 8192)
    raw += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(raw);
}

export const messageSize = (m: Message) =>
  m.size ?? encoder.encode(m.text).length;

export const liveMessageLimit = 500;
const liveByteLimit = 16 * 1024 * 1024;

// Messages are immutable. Avoid re-encoding retained text on every batch.
const cachedBytes = new WeakMap<Message, number>();
function liveBytes(message: Message) {
  let bytes = cachedBytes.get(message);
  if (bytes === undefined) {
    bytes = encoder.encode(message.topic).length + messageSize(message);
    if (message.properties) bytes += encoder.encode(JSON.stringify(message.properties)).length;
    cachedBytes.set(message, bytes);
  }
  return bytes;
}

const listBytes = new WeakMap<Message[], number>();
export function limitWorkspace<
  T extends { id: string; online: boolean; lastViewed: number; logs: Message[] },
>(connections: T[], active: string, budget = 64 * 1024 * 1024, frozen?: ReadonlySet<Message>): T[] {
  let excess = -budget;
  // A paused list shares immutable rows with the active connection until they roll out.
  if (frozen) {
    for (const message of frozen) excess += liveBytes(message);
  }
  for (const { id, logs } of connections) {
    if (frozen && id === active) {
      for (const message of logs) if (!frozen.has(message)) excess += liveBytes(message);
      continue;
    }
    let size = listBytes.get(logs);
    if (size === undefined) {
      size = logs.reduce((sum, message) => sum + liveBytes(message), 0);
      listBytes.set(logs, size);
    }
    excess += size;
  }
  if (excess <= 0) return connections;
  const rank = (item: T) => (item.id === active ? 2 : Number(item.online));
  const victims = connections
    .filter((item) => item.logs.length)
    .sort((a, b) => rank(a) - rank(b) || a.lastViewed - b.lastViewed);
  const trimmed = new Map<string, Message[]>();
  for (const { id, logs } of victims) {
    let start = 0;
    while (excess > 0 && start < logs.length) {
      const message = logs[start++];
      if (id !== active || !frozen?.has(message)) excess -= liveBytes(message);
    }
    trimmed.set(id, logs.slice(start));
    if (excess <= 0) break;
  }
  return connections.map((item) =>
    trimmed.has(item.id) ? { ...item, logs: trimmed.get(item.id)! } : item,
  );
}

function compareLiveMessages(a: Message, b: Message) {
  if (a.timestamp === undefined || b.timestamp === undefined) return 0;
  return a.timestamp - b.timestamp || Number(b.sent) - Number(a.sent);
}

export function appendLiveMessages(
  previous: Message[],
  incoming: Message[],
  byteLimit = liveByteLimit,
) {
  // Publish results and subscription events arrive independently. Order before
  // trimming so a delayed publish cannot evict a more recent message.
  let last = previous.at(-1);
  for (const message of incoming) {
    if (last && compareLiveMessages(last, message) > 0) {
      incoming = previous.concat(incoming).sort(compareLiveMessages);
      previous = [];
      break;
    }
    last = message;
  }
  const kept: Message[] = [];
  let remaining = byteLimit;
  for (const batch of [incoming, previous]) {
    for (let i = batch.length - 1; i >= 0; i--) {
      const message = batch[i];
      const bytes = liveBytes(message);
      if (bytes > byteLimit) continue;
      if (bytes > remaining) return kept.reverse();
      remaining -= bytes;
      kept.push(message);
      if (kept.length === liveMessageLimit) return kept.reverse();
    }
  }
  return kept.reverse();
}

export function countMessages(
  messages: Message[],
  previous = { rx: 0, tx: 0, rxBytes: 0, txBytes: 0 },
) {
  const totals = { ...previous };
  for (const m of messages) {
    totals[m.sent ? "tx" : "rx"]++;
    totals[m.sent ? "txBytes" : "rxBytes"] += messageSize(m);
  }
  return totals;
}
