import assert from 'node:assert/strict';
import test from 'node:test';
import './testImports.mjs';

const {
  MAX_TOPIC_STATS,
  MessageStatsStore,
  formatByteRate,
  formatMsgRate,
  formatUptime,
} = await import('./messageStats.ts');

test('manual disconnect after deletion does not recreate connection stats', () => {
  const stats = new MessageStatsStore();
  stats.setOnline('a');
  stats.deleteConnection('a');
  stats.setManualOffline('a');
  assert.equal(stats.map.has('a'), false);
});

test('late archive rows never move the last live receive time backwards', () => {
  const stats = new MessageStatsStore();
  const packet = { topic: 'rx', text: 'ok', sent: false, timestamp: 500 };
  stats.recordMessages('a', [packet], 10000);
  stats.restoreMessages('a', [packet]);
  const snapshot = stats.snapshot('a', 10000);
  assert.equal(snapshot.topics[0].lastRxAt, 10000);
  assert.equal(snapshot.rx, 2);
  assert.equal(snapshot.rxRate, 0.2);
});

test('restored rows contribute totals without a live traffic spike', () => {
  const stats = new MessageStatsStore();
  const packet = { topic: 'rx', text: 'ok', sent: false, timestamp: 500 };
  stats.restoreMessages('a', [packet, packet]);
  stats.recordMessages('a', [packet], 10000);
  const snapshot = stats.snapshot('a', 10000);
  assert.equal(snapshot.rx, 3);
  assert.equal(snapshot.rxBytes, 6);
  assert.equal(snapshot.rxRate, 0.2);
  assert.equal(snapshot.topics[0].rxRate, 0.2);
  assert.equal(stats.snapshot('b', 10000).rx, 0);
});

test('5s rolling rate window calculates msg/s and B/s and decays to zero after 5s', () => {
  const stats = new MessageStatsStore();
  const base = 100_000;
  const batch = Array.from({ length: 10 }, (_, i) => ({
    id: `m${i}`,
    sent: false,
    topic: 'sensor/temp',
    qos: 0,
    retain: false,
    stamp: '00:00:00.000',
    text: 'x'.repeat(100),
    size: 100,
  }));
  stats.recordMessages('c1', batch, base);
  const active = stats.snapshot('c1', base + 1000);
  assert.equal(active.rx, 10);
  assert.equal(active.rxBytes, 1000);
  assert.equal(active.rxRate, 2);
  assert.equal(active.rxByteRate, 200);
  assert.equal(formatMsgRate(active.rxRate), '2');
  assert.equal(formatByteRate(active.rxByteRate), '200 B/s');
  assert.equal(formatByteRate(2048), '2.0 KiB/s');

  const decayed = stats.snapshot('c1', base + 5100);
  assert.equal(decayed.rx, 10);
  assert.equal(decayed.rxBytes, 1000);
  assert.equal(decayed.rxRate, 0);
  assert.equal(decayed.rxByteRate, 0);
});

test('empty message counts as 1 message and 0 bytes, echo counts separately', () => {
  const stats = new MessageStatsStore();
  const now = 50_000;
  stats.recordMessages(
    'c1',
    [
      { id: '1', sent: true, topic: 'cmd/a', qos: 0, retain: false, stamp: '', text: '', size: 0 },
      { id: '2', sent: false, topic: 'cmd/a', qos: 0, retain: false, stamp: '', text: '', size: 0 },
    ],
    now,
  );
  const snap = stats.snapshot('c1', now);
  assert.equal(snap.tx, 1);
  assert.equal(snap.rx, 1);
  assert.equal(snap.txBytes, 0);
  assert.equal(snap.rxBytes, 0);
  assert.equal(snap.topics[0].txCount, 1);
  assert.equal(snap.topics[0].rxCount, 1);
});

test('unexpected disconnect counts once across retries, manual disconnect and initial failure do not count', () => {
  const stats = new MessageStatsStore();
  // Initial connect failure before ever going online
  stats.recordUnexpectedDisconnect('c1');
  assert.equal(stats.snapshot('c1', 1000).disconnectCount, 0);

  // First connect success is not a reconnect
  stats.setOnline('c1', 2000);
  assert.equal(stats.snapshot('c1', 5000).uptimeMs, 3000);
  assert.equal(stats.snapshot('c1', 5000).lastReconnectAt, 0);

  // Drop + multiple retry failures count as exactly 1 unexpected disconnect
  stats.recordUnexpectedDisconnect('c1');
  stats.recordUnexpectedDisconnect('c1');
  stats.recordUnexpectedDisconnect('c1');
  const offline = stats.snapshot('c1', 8000);
  assert.equal(offline.online, false);
  assert.equal(offline.uptimeMs, 0);
  assert.equal(offline.disconnectCount, 1);

  // Reconnect success records lastReconnectAt and restarts uptime
  stats.setOnline('c1', 10_000);
  const reconnected = stats.snapshot('c1', 12_500);
  assert.equal(reconnected.lastReconnectAt, 10_000);
  assert.equal(reconnected.uptimeMs, 2500);

  // Manual disconnect does not increment disconnectCount
  stats.setManualOffline('c1');
  assert.equal(stats.snapshot('c1', 15_000).disconnectCount, 1);
  assert.equal(formatUptime(90_061_000), '1d 01:01:01');
});

test('resetTraffic clears counts, rates, topics and disconnects while keeping onlineSince and isolating connections', () => {
  const stats = new MessageStatsStore();
  stats.setOnline('a', 1000);
  stats.setOnline('b', 1000);
  stats.recordMessages(
    'a',
    [{ id: '1', sent: false, topic: 'a/1', qos: 0, retain: false, stamp: '', text: 'hello', size: 5 }],
    2000,
  );
  stats.recordMessages(
    'b',
    [{ id: '2', sent: false, topic: 'b/1', qos: 0, retain: false, stamp: '', text: 'world', size: 5 }],
    2000,
  );
  stats.resetTraffic('a');
  const a = stats.snapshot('a', 4000);
  const b = stats.snapshot('b', 4000);
  assert.equal(a.online, true);
  assert.equal(a.onlineSince, 1000);
  assert.equal(a.rx, 0);
  assert.equal(a.topics.length, 0);
  assert.equal(b.rx, 1);
  assert.equal(b.topics[0].topic, 'b/1');
});

test('high-cardinality topics merge into Other while preserving exact global totals', () => {
  const stats = new MessageStatsStore();
  const total = MAX_TOPIC_STATS + 25;
  const items = Array.from({ length: total }, (_, i) => ({
    id: `m-${i}`,
    sent: false,
    topic: `device/${i}`,
    qos: 0,
    retain: false,
    stamp: '',
    text: 'a',
    size: 1,
  }));
  stats.recordMessages('c1', items, 10_000);
  const snap = stats.snapshot('c1', 10_000);
  assert.equal(snap.rx, total);
  assert.equal(snap.rxBytes, total);
  assert.equal(snap.truncated, true);
  assert.equal(snap.omittedTopics, 25);
  assert.equal(snap.topics.length, MAX_TOPIC_STATS + 1);
  const other = snap.topics.find((row) => row.isOther);
  assert.equal(other.rxCount, 25);
});
