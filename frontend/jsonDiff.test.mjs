import test from 'node:test';
import assert from 'node:assert/strict';
import './testImports.mjs';
const { compareTextLimit, diffJson } = await import('./jsonDiff.ts');
const { previousCachedMessage } = await import('./messageComparison.ts');

test('compares nested JSON paths, preserving exact values and distinguishing null from missing', () => {
  const before = '{"x":[{"a.b":null},9007199254740992],"keep":{"a":1,"b":true},"n":1e-2}';
  const after = '{"n":0.01,"keep":{"b":true,"a":1},"x":[{"a\"b":null},9007199254740993]}';
  const diff = diffJson(before, after.replace('a"b', 'a\\"b'));
  assert.equal(diff.mode, 'json');
  assert.deepEqual(diff.rows.filter(row => row.kind !== 'same'), [
    { path: '$.x[0]["a.b"]', kind: 'removed', before: 'null', after: undefined },
    { path: '$.x[0]["a\\"b"]', kind: 'added', before: undefined, after: 'null' },
    { path: '$.x[1]', kind: 'changed', before: '9007199254740992', after: '9007199254740993' },
  ]);
  assert.equal(diffJson(before, '{}', ['$["x"]']).rows.some(row => row.path.startsWith('$.x')), false);
  assert.equal(diffJson('{"__proto__":1}', '{"__proto__":2}').rows[0].kind, 'changed');
  assert.equal(diffJson('{"x":[]}', '{"x":[ ]}').rows[0].kind, 'same');
});

test('non-JSON and work above the input, depth or row limits use their fallbacks', () => {
  assert.equal(diffJson('frame:{}', '{}').mode, 'raw');
  assert.equal(diffJson(' '.repeat(compareTextLimit), '{}').mode, 'limit');
  const deep = '['.repeat(66) + '0' + ']'.repeat(66);
  assert.equal(diffJson(deep, deep).mode, 'limit');
  const wide = JSON.stringify(Array(3100).fill(0));
  assert.equal(diffJson(wide, wide).mode, 'limit');
});

test('cached previous uses time then cache order for the exact topic and direction', () => {
  const row = (id, timestamp, topic = 'a/', sent = false) => ({ id, timestamp, topic, sent });
  const current = row('current', 30);
  const logs = [row('old', 15), row('tie', 30), row('lower', 29), current,
    row('different topic', 30, 'a'), row('different direction', 30, 'a/', true), row('new tie', 30)];
  assert.equal(previousCachedMessage(logs, { message: current, archive: false }).id, 'tie');
  const delayed = row('delayed', 29);
  assert.equal(previousCachedMessage([current, delayed], { message: current, archive: false }), delayed);
  assert.equal(previousCachedMessage([], { message: current, archive: false }), undefined);
});
