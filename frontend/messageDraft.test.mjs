import assert from 'node:assert/strict';
import test from 'node:test';
import './testImports.mjs';
const { messageDraft, snapshotDraft } = await import('./messageDraft.ts');
const { binaryInput, displayPayload } = await import('./payload.ts');
const { validateTopic, resolveTopic } = await import('./topicVariables.ts');

const message = { topic: 'a/${id}', text: '', qos: 2, retain: true, sent: false };

test('fill keeps literal topic, original JSON whitespace and QoS, clears retain', () => {
  const text = '{\r\n  "id": "${id}"\r\n}\n';
  const draft = messageDraft({ ...message, text });
  assert.deepEqual(draft, {
    target: message.topic, literalTopic: true, body: text, payloadTemplate: false, format: 'JSON', qos: 2, retain: false,
  });
  assert.equal(validateTopic(draft.target), 'a/${id}');
  assert.equal(resolveTopic(draft.target, { id: '42' }), 'a/42');
  assert.throws(() => validateTopic('a/#'));
});

test('empty, plain text and known sender formats survive fill', () => {
  assert.equal(messageDraft({ ...message, size: 0 }).body, '');
  assert.equal(messageDraft({ ...message, text: '你好', size: 6 }).format, 'Text');
  assert.equal(messageDraft({ ...message, sent: true, format: 'Text', text: '{}' }).format, 'Text');
  assert.equal(messageDraft({ ...message, sent: true, format: 'Hex', text: 'AB' }).body, '41 42');
});

test('binary fill round trips 00 FF regardless of display view', () => {
  for (const format of [undefined, 'Hex', 'Base64']) {
    const m = { ...message, format, binary: 'AP8=', size: 2 };
    displayPayload(m, 'Text');
    const draft = messageDraft(m);
    assert.equal(draft.format, format ?? 'Base64');
    assert.equal(binaryInput(draft.format, draft.body), '\x00\xff');
  }
});

test('missing, truncated and invalid payloads cannot replace a draft', () => {
  for (const bad of [{ text: undefined }, { text: 'a', size: 2 }, { binary: 'AP8=', size: 5 }, { binary: '!!' }]) {
    const m = { ...message, ...bad };
    assert.doesNotThrow(() => displayPayload(m));
    assert.equal(messageDraft(m), null);
  }
});

test('undo snapshot restores only composer fields, leaving newer logs intact', () => {
  const before = { target: 'old', literalTopic: false, body: '00 FF', payloadTemplate: true, format: 'Hex', qos: 1, retain: true };
  const connection = { ...before, logs: [] };
  const undo = snapshotDraft(connection);
  Object.assign(connection, messageDraft(message), { logs: [message] });
  assert.deepEqual({ ...connection, ...undo }, { ...before, logs: [message] });
});
