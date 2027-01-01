import assert from 'node:assert/strict';
import test from 'node:test';
import './testImports.mjs';
const { limitWorkspace, appendLiveMessages, countMessages } = await import('./payload.ts');

const packet = { topic: 'a', text: '猫', timestamp: 1, sent: false };
const profile = (id, online, lastViewed) => ({
  id, online, lastViewed, unread: 12, body: 'draft', totals: countMessages([packet, packet]),
  logs: [{ ...packet, id: '1' }, { ...packet, id: '2' }],
});

test('evict by UTF-8 bytes, offline LRU before background before active, preserving metadata', () => {
  const profiles = [profile('active', false, 0), profile('background', true, 1),
    profile('recent', false, 3), profile('old', false, 2)];
  assert.equal(limitWorkspace(profiles, 'active', 32), profiles);
  for (const [budget, expected] of [[28, [2,2,2,1]], [12, [2,1,0,0]], [7, [1,0,0,0]]]) {
    const result = limitWorkspace(profiles, 'active', budget);
    assert.deepEqual(result.map(p => p.logs.length), expected);
    result.forEach((p, i) => assert.deepEqual(p, { ...profiles[i], logs: profiles[i].logs.slice(2 - expected[i]) }));
  }
});

test('paused rows count once while shared and stay budgeted after leaving live logs', () => {
  const active = profile('active', true, 2);
  const background = profile('background', false, 1);
  const frozen = new Set(active.logs);
  const profiles = [active, background];
  assert.equal(limitWorkspace(profiles, 'active', 16, frozen), profiles);
  for (const n of [1, 2]) {
    const logs = active.logs.slice(n).concat(profile('new', true, 3).logs.slice(0, n));
    const result = limitWorkspace([{ ...active, logs }, background], 'active', 16, frozen);
    assert.deepEqual(result[1].logs, background.logs.slice(n));
    assert.equal(result[0].logs, logs);
    assert.deepEqual([...frozen], active.logs);
  }
});

test('default workspace holds four full 16 MiB lists, including binary payload sizes', () => {
  const profiles = Array.from({ length: 5 }, (_, i) => ({ ...profile(String(i), true, i),
    logs: appendLiveMessages([], [{ ...packet, size: 16 * 1024 * 1024 - 1 }]),
  }));
  assert.deepEqual(limitWorkspace(profiles, '0').map(p => p.logs.length), [1,0,1,1,1]);
});
