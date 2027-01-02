import type { Message } from "./desktop";

export type ComparisonSource = { message: Message; archive: boolean };

export function cachedMessageId({ message, archive }: ComparisonSource) {
  return archive ? message.id.slice("archive-".length) : message.id;
}

export function previousCachedMessage(logs: Message[], source: ComparisonSource) {
  const index = logs.findIndex(m => m.id === cachedMessageId(source));
  if (index < 0) return;
  const current = logs[index];
  let best: Message | undefined;
  let bestTime = -Infinity;
  for (let i = 0; i < logs.length; i++) {
    const row = logs[i];
    if (row.topic !== current.topic || row.sent !== current.sent) continue;
    // Older producers may omit the numeric timestamp. Their cache order is stable.
    const offset = row.timestamp != null && current.timestamp != null
      ? row.timestamp - current.timestamp
      : 0;
    if ((offset < 0 || (offset === 0 && i < index)) && offset >= bestTime) {
      best = row;
      bestTime = offset;
    }
  }
  return best;
}
