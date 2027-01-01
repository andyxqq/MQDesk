import type { Message } from "./desktop";
import { messageSize } from "./payload";

export const RATE_WINDOW_MS = 5000;
const BUCKET_MS = 100;
const BUCKET_COUNT = RATE_WINDOW_MS / BUCKET_MS; // 50 buckets x 100ms = 5s window
export const MAX_TOPIC_STATS = 500;
const OTHER_TOPIC_KEY = "\0__mqdesk_other__";

type RateBucket = {
  slot: number;
  rx: number;
  tx: number;
  rxBytes: number;
  txBytes: number;
};

class RollingWindow {
  private buckets: RateBucket[];

  constructor() {
    this.buckets = Array.from({ length: BUCKET_COUNT }, () => ({
      slot: -1,
      rx: 0,
      tx: 0,
      rxBytes: 0,
      txBytes: 0,
    }));
  }

  add(nowMs: number, sent: boolean, bytes: number) {
    const slot = Math.floor(nowMs / BUCKET_MS);
    const idx = ((slot % BUCKET_COUNT) + BUCKET_COUNT) % BUCKET_COUNT;
    const bucket = this.buckets[idx];
    if (bucket.slot !== slot) {
      bucket.slot = slot;
      bucket.rx = 0;
      bucket.tx = 0;
      bucket.rxBytes = 0;
      bucket.txBytes = 0;
    }
    if (sent) {
      bucket.tx++;
      bucket.txBytes += bytes;
    } else {
      bucket.rx++;
      bucket.rxBytes += bytes;
    }
  }

  snapshot(nowMs: number) {
    const latest = Math.floor(nowMs / BUCKET_MS);
    const oldest = latest - BUCKET_COUNT + 1;
    let rx = 0;
    let tx = 0;
    let rxBytes = 0;
    let txBytes = 0;
    for (let i = 0; i < BUCKET_COUNT; i++) {
      const b = this.buckets[i];
      if (b.slot >= oldest && b.slot <= latest) {
        rx += b.rx;
        tx += b.tx;
        rxBytes += b.rxBytes;
        txBytes += b.txBytes;
      }
    }
    const seconds = RATE_WINDOW_MS / 1000;
    return {
      rxRate: rx / seconds,
      txRate: tx / seconds,
      rxByteRate: rxBytes / seconds,
      txByteRate: txBytes / seconds,
    };
  }

  clear() {
    for (let i = 0; i < BUCKET_COUNT; i++) {
      const b = this.buckets[i];
      b.slot = -1;
      b.rx = 0;
      b.tx = 0;
      b.rxBytes = 0;
      b.txBytes = 0;
    }
  }
}

type TopicAccumulator = {
  topic: string;
  isOther: boolean;
  rxCount: number;
  txCount: number;
  rxBytes: number;
  txBytes: number;
  lastRxAt: number;
  window: RollingWindow;
};

export type TopicStatsRow = {
  topic: string;
  isOther: boolean;
  rxCount: number;
  txCount: number;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  rxRate: number;
  txRate: number;
  rxByteRate: number;
  txByteRate: number;
  lastRxAt: number;
};

export type ConnectionStatsSnapshot = {
  online: boolean;
  onlineSince: number;
  uptimeMs: number;
  rx: number;
  tx: number;
  rxBytes: number;
  txBytes: number;
  rxRate: number;
  txRate: number;
  rxByteRate: number;
  txByteRate: number;
  disconnectCount: number;
  lastReconnectAt: number;
  topics: TopicStatsRow[];
  truncated: boolean;
  omittedTopics: number;
};

class ConnectionAccumulator {
  online = false;
  onlineSince = 0;
  wasOnline = false;
  awaitingReconnect = false;
  disconnectCount = 0;
  lastReconnectAt = 0;
  rx = 0;
  tx = 0;
  rxBytes = 0;
  txBytes = 0;
  window = new RollingWindow();
  topics = new Map<string, TopicAccumulator>();
  overflowSeen = new Set<string>();
  truncated = false;
  omittedTopicCount = 0;
  private other: TopicAccumulator | null = null;

  private getTopic(topic: string): TopicAccumulator {
    const existing = this.topics.get(topic);
    if (existing) return existing;
    if (this.topics.size < MAX_TOPIC_STATS) {
      const entry: TopicAccumulator = {
        topic,
        isOther: false,
        rxCount: 0,
        txCount: 0,
        rxBytes: 0,
        txBytes: 0,
        lastRxAt: 0,
        window: new RollingWindow(),
      };
      this.topics.set(topic, entry);
      return entry;
    }
    this.truncated = true;
    // Cap overflowSeen too so high-cardinality floods cannot grow memory unboundedly.
    if (!this.overflowSeen.has(topic)) {
      this.omittedTopicCount++;
      if (this.overflowSeen.size < 2000) this.overflowSeen.add(topic);
    }
    if (!this.other) {
      this.other = {
        topic: OTHER_TOPIC_KEY,
        isOther: true,
        rxCount: 0,
        txCount: 0,
        rxBytes: 0,
        txBytes: 0,
        lastRxAt: 0,
        window: new RollingWindow(),
      };
    }
    return this.other;
  }

  // Restored rows contribute to totals, never to the live five-second window.
  recordMessages(items: readonly Message[], nowMs: number | null) {
    for (const m of items) {
      const bytes = messageSize(m);
      const sent = !!m.sent;
      if (sent) {
        this.tx++;
        this.txBytes += bytes;
      } else {
        this.rx++;
        this.rxBytes += bytes;
      }
      if (nowMs !== null) this.window.add(nowMs, sent, bytes);
      const entry = this.getTopic(m.topic);
      if (sent) {
        entry.txCount++;
        entry.txBytes += bytes;
      } else {
        entry.rxCount++;
        entry.rxBytes += bytes;
        entry.lastRxAt = nowMs ?? Math.max(entry.lastRxAt, m.timestamp ?? 0);
      }
      if (nowMs !== null) entry.window.add(nowMs, sent, bytes);
    }
  }

  setOnline(nowMs: number) {
    if (!this.online) {
      this.online = true;
      this.onlineSince = nowMs;
      if (this.awaitingReconnect) {
        this.lastReconnectAt = nowMs;
        this.awaitingReconnect = false;
      }
    }
    this.wasOnline = true;
  }

  setManualOffline() {
    this.online = false;
    this.onlineSince = 0;
    this.wasOnline = false;
    this.awaitingReconnect = false;
  }

  recordUnexpectedDisconnect() {
    this.online = false;
    this.onlineSince = 0;
    if (this.wasOnline) {
      this.disconnectCount++;
      this.wasOnline = false;
      this.awaitingReconnect = true;
    }
  }

  // Preserves connection state and onlineSince per spec.
  resetTraffic() {
    this.rx = 0;
    this.tx = 0;
    this.rxBytes = 0;
    this.txBytes = 0;
    this.disconnectCount = 0;
    this.lastReconnectAt = 0;
    this.awaitingReconnect = false;
    this.window.clear();
    this.topics.clear();
    this.overflowSeen.clear();
    this.other = null;
    this.truncated = false;
    this.omittedTopicCount = 0;
  }

  snapshot(nowMs: number): ConnectionStatsSnapshot {
    const rates = this.window.snapshot(nowMs);
    const rows: TopicStatsRow[] = [];
    const appendRow = (entry: TopicAccumulator) => {
      const r = entry.window.snapshot(nowMs);
      rows.push({
        topic: entry.topic,
        isOther: entry.isOther,
        rxCount: entry.rxCount,
        txCount: entry.txCount,
        rxBytes: entry.rxBytes,
        txBytes: entry.txBytes,
        totalBytes: entry.rxBytes + entry.txBytes,
        rxRate: r.rxRate,
        txRate: r.txRate,
        rxByteRate: r.rxByteRate,
        txByteRate: r.txByteRate,
        lastRxAt: entry.lastRxAt,
      });
    };
    for (const entry of this.topics.values()) appendRow(entry);
    if (this.other) appendRow(this.other);
    return {
      online: this.online,
      onlineSince: this.onlineSince,
      uptimeMs:
        this.online && this.onlineSince > 0
          ? Math.max(0, nowMs - this.onlineSince)
          : 0,
      rx: this.rx,
      tx: this.tx,
      rxBytes: this.rxBytes,
      txBytes: this.txBytes,
      ...rates,
      disconnectCount: this.disconnectCount,
      lastReconnectAt: this.lastReconnectAt,
      topics: rows,
      truncated: this.truncated,
      omittedTopics: this.omittedTopicCount,
    };
  }
}

export class MessageStatsStore {
  private map = new Map<string, ConnectionAccumulator>();

  private get(id: string) {
    let acc = this.map.get(id);
    if (!acc) {
      acc = new ConnectionAccumulator();
      this.map.set(id, acc);
    }
    return acc;
  }

  restoreMessages(id: string, items: readonly Message[]) {
    if (!id || !items.length) return;
    this.get(id).recordMessages(items, null);
  }

  recordMessages(id: string, items: readonly Message[], nowMs = Date.now()) {
    if (!id || !items.length) return;
    this.get(id).recordMessages(items, nowMs);
  }

  setOnline(id: string, nowMs = Date.now()) {
    if (!id) return;
    this.get(id).setOnline(nowMs);
  }

  setManualOffline(id: string) {
    this.map.get(id)?.setManualOffline();
  }

  recordUnexpectedDisconnect(id: string) {
    if (!id) return;
    this.get(id).recordUnexpectedDisconnect();
  }

  resetTraffic(id: string) {
    if (!id) return;
    this.map.get(id)?.resetTraffic();
  }

  deleteConnection(id: string) {
    this.map.delete(id);
  }

  rates(id: string) {
    return this.get(id).window.snapshot(Date.now());
  }

  snapshot(id: string, nowMs = Date.now()): ConnectionStatsSnapshot {
    return this.get(id).snapshot(nowMs);
  }
}

export function formatMsgRate(rate: number) {
  if (rate <= 0) return "0";
  return Number.isInteger(rate) ? String(rate) : rate.toFixed(1);
}

export function formatByteRate(bytesPerSec: number) {
  if (bytesPerSec <= 0) return "0 B/s";
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(1)} KiB/s`;
  return Number.isInteger(bytesPerSec)
    ? `${bytesPerSec} B/s`
    : `${bytesPerSec.toFixed(1)} B/s`;
}

export function formatUptime(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return days > 0 ? `${days}d ${clock}` : clock;
}
