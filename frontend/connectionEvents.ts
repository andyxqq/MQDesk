import type { ProfileSubscription } from "./profileTransfer";
import { tr } from "./i18n";

export type Level = "信息" | "警告" | "错误";
export type LogEntry = { stamp: string; level: Level; text: string };

export function appendEvents(
  previous: LogEntry[],
  stamp: string,
  level: Level,
  lines: string[],
  password: string,
) {
  const entries = lines.slice(-1000).map((line) => {
    const safe = password ? line.replaceAll(password, "***") : line;
    const text = safe.replace(/[\r\n\t]/g, " ");
    return {
      stamp,
      level,
      text: text.length > 2048 ? text.slice(0, 2048) + "…" : text,
    };
  });
  return previous.concat(entries).slice(-1000);
}

export function subscriptionChanges(
  before: ProfileSubscription[],
  after: ProfileSubscription[],
  online: boolean,
) {
  const old = new Map(before.map((s) => [s.topic, s]));
  const next = new Map(after.map((s) => [s.topic, s]));
  const lines: string[] = [];
  for (const s of before) {
    if (s.enabled && !next.get(s.topic)?.enabled)
      lines.push(`${tr(online ? "取消订阅成功" : "移除订阅配置")} ${s.topic}`);
  }
  for (const s of after) {
    const prev = old.get(s.topic);
    if (s.enabled && (!prev?.enabled || prev.qos !== s.qos))
      lines.push(
        `${tr(online ? "订阅成功" : "保存订阅配置")} ${s.topic} · QoS ${s.qos}`,
      );
  }
  return lines;
}
