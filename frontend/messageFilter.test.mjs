import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './testImports.mjs';
const { changeTopic, fieldMatcher } = await import('./messageFilter.ts');
globalThis.window = {};
const { readMessages } = await import('./archive.ts');
const cases = JSON.parse(readFileSync(new URL('../testdata/b2.json', import.meta.url), 'utf8'));

test('field matching agrees with Go for paths, arrays, mixed fragments and typed values', () => {
  for (const { payload, fieldFilter, match } of cases) {
    const check = fieldMatcher(fieldFilter);
    assert.equal(check({ text: payload }), match, payload);
    assert.equal(check({ binary: Buffer.from(payload).toString('base64') }), match, payload);
  }
});

test('temporary topic override preserves exclusions and avoids duplicates', () => {
  const first = changeTopic({}, 'a/b', false);
  const second = changeTopic(first, 'a//b', false);
  const only = changeTopic(second, 'a/b', true);
  assert.deepEqual(only.hidden, ['a/b', 'a//b']);
  assert.deepEqual(changeTopic(only, 'a/b', false), second);
});

test('demo history applies topic and field before pagination', async () => {
  const rows = ['a/b', 'a/b', 'a/bc', 'A/b', 'a//b', 'other', 'a/b'].map((topic, i) => ({
    topic, stamp: '12:00:00', text: JSON.stringify({ x: i === 6 ? '1' : 1, body: 'a/b' }),
  }));
  const query = { topic: '', exactTopic: 'a/b', direction: 'all', limit: 1,
    fieldFilter: { path: '$.x', value: '1', fragmentIndex: 0, tolerant: false } };
  const page = before => readMessages('demo', { ...query, before }, rows);
  assert.equal((await page(0))[0].id, 2);
  assert.equal((await page(2))[0].id, 1);
  assert.deepEqual(await page(1), []);
});
