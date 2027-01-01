import assert from "node:assert/strict";
import test from "node:test";
import "./testImports.mjs";

const { parseBrokerPaste, brokerAddress, validBrokerHost } = await import("./brokerAddress.ts");
const { default: i18n } = await import("./i18n.ts");
const initial = { protocol: "mqtt", host: "", port: "1883", path: "/mqtt" };
const existing = Object.freeze({
  protocol: "wss",
  host: "old.example",
  port: "9001",
  path: "/old?q=1",
  name: "Old",
  group: "Lab",
  username: "demo",
  clientId: "test",
  caPem: "cert",
  sessionExpiry: 60,
});

test("manual and legacy hosts cannot expose user info or query strings", () => {
  for (const host of ["user:secret@host", "host?token=x", "host/path", "host:1883", "[::1]:80", "bad..name"]) {
    assert.equal(validBrokerHost(host), false);
    assert.equal(brokerAddress({ ...existing, host }, false), "");
    assert.equal(brokerAddress({ ...existing, host }), "");
  }
  for (const host of ["::1", "[::1]"]) {
    const source = { ...existing, host, path: "/mqtt?token=private" };
    assert.equal(brokerAddress(source, false), "wss://[::1]:9001");
    assert.equal(brokerAddress(source), "wss://[::1]:9001/mqtt?token=private");
  }
});

test("new and existing addresses round-trip and undo only restores address fields", () => {
  for (const [input, protocol, host, port, path] of [
    [" mqtt://192.168.1.100:1884 ", "mqtt", "192.168.1.100", "1884", "/mqtt"],
    [
      "mqtts://broker.example.com",
      "mqtts",
      "broker.example.com",
      "8883",
      "/mqtt",
    ],
    ["ws://localhost", "ws", "localhost", "8083", "/mqtt"],
    [
      "wss://broker.example.com:443/iot?tenant=a%2Fb",
      "wss",
      "broker.example.com",
      "443",
      "/iot?tenant=a%2Fb",
    ],
    ["mqtt://[::1]", "mqtt", "::1", "1883", "/mqtt"],
    ["WS://[::1]:80/", "ws", "::1", "80", "/"],
    ["wss://host?b=%2f&a=+&b=2", "wss", "host", "8084", "/mqtt?b=%2f&a=+&b=2"],
  ]) {
    for (const draft of [initial, existing]) {
      const { address, previous } = parseBrokerPaste(input, draft);
      assert.deepEqual(address, { protocol, host, port, path });
      assert.deepEqual(
        parseBrokerPaste(brokerAddress(address), draft).address,
        address,
      );
      assert.deepEqual(
        { ...draft, ...address, name: "Edited", ...previous },
        { ...draft, name: "Edited" },
      );
    }
  }
});

test("plain input stays native and invalid URLs return only a localized error", async () => {
  for (const text of ["host.example", "192.0.2.1", "::1"]) {
    assert.equal(parseBrokerPaste(text, existing), null);
  }
  for (const [input, message] of [
    ["https://host", /协议/],
    ["mqtt://", /主机/],
    ["ws://:80", /主机/],
    ["mqtt://[bad]", /主机/],
    ["mqtt://host:70000", /端口/],
    ["ws://host:0", /端口/],
    ["mqtt://host:", /端口/],
    ["mqtt://host:abc", /端口/],
    ["ws://host/#", /片段/],
    ["mqtt://host/a", /路径/],
    ["mqtts://host?x", /查询/],
    ["ws://host/%zz", /路径/],
    ["mqtt://alice:secret@host", /认证/],
  ]) {
    const result = parseBrokerPaste(input, existing);
    assert.deepEqual(Object.keys(result), ["error"]);
    assert.match(result.error, message);
    assert.doesNotMatch(result.error, /alice|secret/);
  }
  await i18n.changeLanguage("en-US");
  assert.match(
    parseBrokerPaste("mqtt://alice:secret@host", existing).error,
    /authentication fields/,
  );
});
