import assert from "node:assert/strict";
import test from "node:test";
import "./testImports.mjs";

const { default: i18n, tr } = await import("./i18n.ts");
const { failureInfo, nextFailure, redact } =
  await import("./connectionFailure.ts");
const { appendEvents, subscriptionChanges } =
  await import("./connectionEvents.ts");

test("diagnoses use observed evidence and select the relevant setting", async () => {
  await i18n.changeLanguage("zh-CN");
  assert.equal(
    failureInfo("lookup bad.invalid: no such host").stage,
    "DNS 解析失败",
  );
  await i18n.changeLanguage("en-US");
  for (const [detail, stage, field] of [
    ["lookup bad.invalid: no such host", "DNS lookup failed", "host"],
    ["connect: connection refused", "Connection refused", "port"],
    ["context deadline exceeded", "Connection timeout", "host"],
    [
      "x509: certificate signed by unknown authority",
      "TLS handshake failed",
      "caPem",
    ],
    [
      "x509: certificate is valid for other, not here",
      "TLS handshake failed",
      "host",
    ],
    ["连接失败: MQTT CONNACK 0x04", "Invalid credentials", "username"],
    ["连接失败: MQTT CONNACK 0x86", "Invalid credentials", "username"],
    ["连接失败: MQTT CONNACK 0x05", "Connection not authorized", "username"],
    ["连接失败: MQTT CONNACK 0x87", "Connection not authorized", "username"],
    ["连接中断: MQTT DISCONNECT 0x8E", "Session taken over", "client"],
    ["连接中断: EOF", "Connection lost", "host"],
    [
      "连接中断: MQTT DISCONNECT 0x80: MQTT DISCONNECT 0x8E",
      "Connection lost",
      "host",
    ],
    ["unknown 0x8E", "Connection failed", "host"],
  ]) {
    const info = failureInfo(detail);
    assert.equal(tr(info.stage), stage);
    assert.equal(info.field, field);
    assert.doesNotMatch(tr(info.hint), /\p{Script=Han}/u);
  }
  assert.match(
    tr(failureInfo("x509: certificate has expired or is not yet valid").hint),
    /clock/,
  );
  assert.match(
    tr(failureInfo("denied", true).hint),
    /subscription permissions/,
  );
});

test("details and copyable log entries redact credentials, tokens and URL values", () => {
  const raw =
    "wss://user:" +
    'fixture@host/mqtt?sig=signed&foo=hidden token=abc Authorization: Bearer xyz "password":"two words" plainSecret echoedValue';
  const path = "/mqtt?foo=echoedValue";
  const safe = redact(raw, "plainSecret", path);
  assert.doesNotMatch(
    safe,
    /user|fixture|signed|hidden|abc|xyz|two words|plainSecret|echoedValue/,
  );
  assert.equal(
    appendEvents([], "now", "错误", [raw], "plainSecret", path)[0].text,
    safe,
  );
});

test("only consecutive failures accumulate and recovery resets count", () => {
  const first = nextFailure(undefined, {
    detail: "EOF",
    stamp: "1",
    version: "5.0",
    diagnosis: failureInfo("EOF"),
  });
  const second = nextFailure(first, { ...first, stamp: "2" });
  assert.equal(second.count, 2);
  assert.equal(second.stamp, "2");
  assert.equal(nextFailure(second, { ...first, detail: "timeout" }).count, 1);
  assert.equal(nextFailure(undefined, second).count, 1);
});

test("rejected topics never produce subscription success logs", () => {
  const subs = ["allowed", "denied"].map((topic) => ({
    topic,
    enabled: true,
    qos: 1,
  }));
  const logs = subscriptionChanges([], subs, true, [{ topic: "denied" }]);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /allowed/);
});
