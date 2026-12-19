import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Resolve extensionless TypeScript imports when running directly under Node.
registerHooks({
  resolve(specifier, context, next) {
    return next(
      specifier.startsWith("./") && !specifier.endsWith(".ts")
        ? `${specifier}.ts`
        : specifier,
      context,
    );
  },
});
const {
  parseProfileBackup,
  parseProfiles,
  serializeProfiles,
  encryptProfiles,
  encryptedBackup,
} = await import("./profileTransfer.ts");

test("encrypted backup restores passwords and rejects invalid input", async () => {
  const profiles = parseProfiles(
    JSON.stringify({
      name: "private-broker",
      host: "localhost",
      port: 1883,
      clientId: "fixture",
      password: "连接密码 🔐",
    }),
  );
  const pass = "独立备份密码 测试用例";
  const text = await encryptProfiles(profiles, ["A/B"], pass);
  assert.doesNotMatch(text, /private-broker|连接密码|localhost|独立备份密码/);
  assert.notEqual(await encryptProfiles(profiles, ["A/B"], pass), text);
  const decrypt = encryptedBackup(text);
  await assert.rejects(decrypt("wrong-password"), /密码错误/);
  const result = await decrypt(pass);
  assert.equal(result.profiles[0].password, profiles[0].password);
  assert.deepEqual(result.groups, ["A", "A/B"]);
  const changed = JSON.parse(text);
  changed.data = (changed.data[0] === "A" ? "B" : "A") + changed.data.slice(1);
  await assert.rejects(encryptedBackup(JSON.stringify(changed))(pass), /损坏/);
  assert.throws(() => encryptedBackup('{"mqdeskEncrypted":2}'), /版本/);
  assert.equal(encryptedBackup(serializeProfiles(profiles)), null);
  await assert.rejects(encryptProfiles(profiles, [], "short"), /至少/);
});

test("empty collections survive reversed MQTTX record order", () => {
  const records = JSON.parse(serializeProfiles([], ["A/B", "A", "C/B"]));
  assert.equal(records.length, 4);
  assert.deepEqual(parseProfileBackup(JSON.stringify(records.reverse())), {
    profiles: [],
    groups: ["C", "C/B", "A", "A/B"],
  });
  assert.throws(() => parseProfileBackup("[]"));
});

test("legacy group becomes MQTTX parent chain without transferring passwords", () => {
  const [profile] = parseProfiles(
    JSON.stringify({
      name: "test",
      host: "localhost",
      port: 1883,
      clientId: "client",
      mqdeskGroup: "A/B",
      password: "secret",
    }),
  );
  assert.equal(profile.password, "secret");
  const text = serializeProfiles([profile], ["A/empty"]);
  assert.doesNotMatch(text, /password|secret/);
  const records = JSON.parse(text);
  delete records.at(-1).mqdeskGroup;
  const result = parseProfileBackup(JSON.stringify(records.reverse()));
  assert.equal(result.profiles[0].group, "A/B");
  assert.deepEqual(result.groups, ["A", "A/B", "A/empty"]);
});

test("MQTT 5 Clean Start and uint32 expiry round-trip through MQTTX", () => {
  const record = {
    name: "test",
    host: "localhost",
    port: 1883,
    clientId: "client",
    mqttVersion: "5.0",
    clean: false,
  };
  const parse = (sessionExpiryInterval) =>
    parseProfiles(
      JSON.stringify({ ...record, properties: { sessionExpiryInterval } }),
    )[0];
  assert.equal(parse().sessionExpiry, 0);
  for (const seconds of [0, 120, 0xffffffff]) {
    const backup = serializeProfiles([parse(seconds)]);
    assert.equal(
      JSON.parse(backup)[0].properties.sessionExpiryInterval,
      seconds,
    );
    const [profile] = parseProfiles(backup);
    assert.equal(profile.version, "5.0");
    assert.equal(profile.clean, false);
    assert.equal(profile.sessionExpiry, seconds);
  }
  for (const value of [-1, 0.5, 0x100000000, "60", null])
    assert.throws(() => parse(value), /会话过期时间/);
});

test("cyclic collections fail import", () => {
  assert.throws(
    () =>
      parseProfileBackup(
        JSON.stringify({
          id: "a",
          name: "A",
          isCollection: true,
          parentId: "a",
        }),
      ),
    /父分组/,
  );
});
