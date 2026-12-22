import assert from 'node:assert/strict';
import test from 'node:test';
import './testImports.mjs';
const { appendLiveMessages, countMessages, displayPayload } = await import('./payload.ts');

test('receive views decode the same bytes without changing the message', () => {
  const message = { binary: '1tDOxA==', text: '' };
  assert.equal(displayPayload(message, 'GBK'), '中文');
  assert.equal(displayPayload(message, 'Hex'), 'D6 D0 CE C4');
  assert.equal(displayPayload(message, 'Base64'), message.binary);
  assert.equal(displayPayload({ text: '中文' }, 'Text'), '中文');
});

const text = (value) => ({ topic: 'a', text: value, sent: false });

test('count limit retains newest 500 across batches', () => {
  const messages = Array.from({ length: 503 }, (_, i) => text(String(i)));
  assert.deepEqual(appendLiveMessages(messages.slice(0, 5), messages.slice(5)), messages.slice(3));
});

test('byte limit counts UTF-8 topics and raw binary bytes, preserves order and totals', () => {
  const old = [text('x')];
  const incoming = [text('中'), { topic: '温', text: '', binary: 'AP9B', size: 3, sent: true }];
  assert.deepEqual(appendLiveMessages(old, incoming, 10), incoming);
  assert.deepEqual(appendLiveMessages(old, incoming, 9), incoming.slice(1));
  assert.deepEqual(countMessages(incoming, countMessages(old)), { rx: 2, rxBytes: 4, tx: 1, txBytes: 3 });
});

test('single oversized message skips live list without flushing prior messages', () => {
  const old = [text('x')];
  assert.deepEqual(appendLiveMessages(old, [text('long'), text('y')], 4), [...old, text('y')]);
});
