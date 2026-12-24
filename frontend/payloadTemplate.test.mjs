import assert from 'node:assert/strict';
import test from 'node:test';
import './testImports.mjs';

const {
  TemplateCounter,
  detectDynamicVariables,
  formatJsonTemplate,
  previewPayloadTemplate,
  renderPayloadTemplate,
  validateTemplateSyntax,
} = await import('./payloadTemplate.ts');
const { messageDraft } = await import('./messageDraft.ts');
const { parseProfileBackup, serializeProfiles } = await import('./profileTransfer.ts');

test('template renders all builtins, keeps single-message consistency and escapes JSON strings', () => {
  const counter = new TemplateCounter();
  const key = 'p1\0composer';
  const now = new Date('2026-12-24T15:20:30.123Z');
  const template = `{
  "deviceId": "\${deviceId}",
  "clientId": "\${$clientId}",
  "req1": "\${$uuid}",
  "req2": "\${$uuid}",
  "ts": \${$timestamp},
  "tsMs": \${$timestampMs},
  "dt": "\${$datetime}",
  "temp": \${$randomInt(20, 35)},
  "fixed": \${$randomInt(-3, -3)},
  "seq1": \${$increment},
  "seq2": \${$increment},
  "literal": "\\\${deviceId}"
}`;
  const variables = { deviceId: 'dev"01\nline\\end' };

  const preview = previewPayloadTemplate(template, {
    format: 'JSON',
    variables,
    clientId: 'cid-1',
    now,
    peekIncrement: () => counter.peek(key),
  });
  assert.equal(preview.error, undefined);
  assert.ok(preview.bytes > 0);
  const p = JSON.parse(preview.text);
  assert.equal(p.deviceId, variables.deviceId);
  assert.equal(p.clientId, 'cid-1');
  assert.equal(p.dt, '2026-12-24T15:20:30.123Z');
  assert.equal(p.req1, p.req2);
  assert.equal(p.seq1, 1);
  assert.equal(p.seq2, 1);
  assert.equal(p.fixed, -3);
  assert.equal(p.literal, '${deviceId}');

  const uuids = new Set();
  for (const seq of [1, 2, 3]) {
    const out = renderPayloadTemplate(template, {
      format: 'JSON',
      variables,
      clientId: 'cid-1',
      now,
      consume: true,
      peekIncrement: () => counter.peek(key),
      nextIncrement: () => counter.next(key),
    });
    const doc = JSON.parse(out);
    assert.equal(doc.seq1, seq);
    assert.equal(doc.seq2, seq);
    assert.ok(doc.temp >= 20 && doc.temp <= 35);
    uuids.add(doc.req1);
  }
  assert.equal(uuids.size, 3);
});

test('validation errors do not consume sequence and filled messages keep template off', () => {
  const counter = new TemplateCounter();
  const key = 'p1\0quick:1';
  assert.throws(() =>
    renderPayloadTemplate('${$increment} ${missing}', {
      format: 'Text',
      variables: {},
      clientId: 'c',
      consume: true,
      peekIncrement: () => counter.peek(key),
      nextIncrement: () => counter.next(key),
    }),
  );
  assert.throws(() =>
    renderPayloadTemplate('{"v": ${deviceId}}', {
      format: 'JSON',
      variables: { deviceId: 'abc' },
      clientId: 'c',
      consume: true,
      peekIncrement: () => counter.peek(key),
      nextIncrement: () => counter.next(key),
    }),
  );
  assert.throws(() =>
    renderPayloadTemplate('{"v": 1${$increment}}', {
      format: 'JSON',
      variables: {},
      clientId: 'c',
      consume: true,
      peekIncrement: () => counter.peek(key),
      nextIncrement: () => counter.next(key),
    }),
  );
  assert.throws(() => validateTemplateSyntax('Text', '${$randomInt(10, 5)}'));
  assert.equal(counter.peek(key), 1);

  const filled = messageDraft({
    id: 'm1',
    topic: 'a/${deviceId}',
    text: '{"deviceId":"${deviceId}"}',
    qos: 1,
    retain: true,
    sent: false,
  });
  assert.equal(filled.payloadTemplate, false);
  assert.equal(filled.literalTopic, true);
});

test('formatJsonTemplate preserves placeholders and backup keeps payloadTemplate flags', () => {
  const formatted = formatJsonTemplate(
    '{"deviceId":"${deviceId}","ts":${$timestampMs},"seq":${$increment}}',
  );
  assert.equal(formatted.warning, '');
  assert.equal(
    formatted.body,
    '{\n  "deviceId": "${deviceId}",\n  "ts": ${$timestampMs},\n  "seq": ${$increment}\n}',
  );

  const raw = serializeProfiles(
    [
      {
        id: 'p1',
        group: '',
        name: 'Demo',
        host: 'broker.example.com',
        port: '1883',
        protocol: 'mqtt',
        version: '3.1.1',
        client: 'c1',
        username: '',
        password: '',
        timeout: '10',
        keepAlive: '60',
        sessionExpiry: 0,
        clean: true,
        autoReconnect: true,
        interval: '5',
        path: '/mqtt',
        caPem: '',
        will: null,
        variables: { deviceId: 'dev-1' },
        quickCommands: [
          {
            id: 'q1',
            name: 'Ping',
            topic: 'cmd/${deviceId}',
            payload: '{"seq":${$increment}}',
            payloadTemplate: true,
            format: 'JSON',
            qos: 0,
            retain: false,
            color: 'blue',
          },
        ],
        subscriptions: [],
      },
    ],
    [],
    {
      favorites: [
        {
          id: 'f1',
          profileId: 'p1',
          name: 'Fav',
          topic: 'up/${deviceId}',
          payload: '{"ts":${$timestamp}}',
          payloadTemplate: true,
          qos: 1,
          retain: false,
          format: 'JSON',
          createdAt: 100,
        },
      ],
      scheduledTasks: [
        {
          id: 's1',
          profileId: 'p1',
          name: 'Sched',
          topic: 'up/${deviceId}',
          payload: '{"seq":${$increment}}',
          payloadTemplate: true,
          format: 'JSON',
          qos: 0,
          retain: false,
          intervalMs: 1000,
          enabled: true,
          createdAt: 100,
          updatedAt: 100,
        },
      ],
    },
  );

  const parsed = parseProfileBackup(raw);
  assert.equal(parsed.profiles[0].quickCommands[0].payloadTemplate, true);
  assert.equal(parsed.favorites[0].payloadTemplate, true);
  assert.equal(parsed.scheduledTasks[0].payloadTemplate, true);
});

test('detectDynamicVariables finds unescaped builtins and defined user vars only', () => {
  const vars = { deviceId: 'dev-1' };
  assert.deepEqual(
    detectDynamicVariables('{"d":"${deviceId}","t":${$timestamp},"r":${$randomInt(1,5)}}', 'JSON', vars),
    ['${deviceId}', '${$timestamp}', '${$randomInt(1,5)}'],
  );
  // Escaped placeholders and unknown variables should not trigger the hint.
  assert.deepEqual(
    detectDynamicVariables('\\${$timestamp} ${unknown} ${$unknown}', 'Text', vars),
    [],
  );
  // Binary formats never trigger the hint.
  assert.deepEqual(
    detectDynamicVariables('${$timestamp}', 'Hex', vars),
    [],
  );
});
