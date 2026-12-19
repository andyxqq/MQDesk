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

test("extended backup preserves selected extras and remaps profile references", async () => {
  const [profile] = parseProfiles(
    JSON.stringify({
      id: "source-a",
      name: "extras",
      host: "localhost",
      port: 1883,
      clientId: "client-a",
      password: "secret-a",
      mqdeskQuickCommands: [
        {
          id: "quick-a",
          name: "快发",
          topic: "quick/topic",
          payload: "{}",
          format: "JSON",
          qos: 1,
          retain: false,
          color: "blue",
        },
      ],
    }),
  );
  profile.id = "source-a";
  const favorites = [
    {
      id: "fav-a",
      profileId: "source-a",
      name: "收藏一",
      topic: "favorite/topic",
      payload: "{}",
      qos: 1,
      retain: true,
      format: "JSON",
      createdAt: 10,
    },
  ];
  const scheduledTasks = [
    {
      id: "task-a",
      profileId: "source-a",
      name: "定时一",
      topic: "scheduled/topic",
      payload: "{}",
      format: "JSON",
      qos: 0,
      retain: false,
      intervalMs: 60_000,
      enabled: true,
      createdAt: 20,
      updatedAt: 30,
    },
  ];
  const preferences = { theme: "dark", closeToTray: true, historyLimit: 123 };
  const extras = { favorites, scheduledTasks, preferences };
  const text = serializeProfiles([profile], ["A/B"], extras);
  const data = JSON.parse(text);
  assert.equal(data.format, "mqdesk-backup");
  assert.equal(data.version, 2);
  assert.deepEqual(data.favorites, favorites);
  assert.deepEqual(data.scheduledTasks, scheduledTasks);
  assert.deepEqual(data.preferences, preferences);
  assert.equal(data.records.at(-1).mqdeskQuickCommands[0].name, "快发");
  const parsed = parseProfileBackup(text);
  assert.notEqual(parsed.profiles[0].id, "source-a");
  assert.equal(parsed.profileIdMap["source-a"], parsed.profiles[0].id);
  assert.equal(parsed.favorites[0].profileId, "source-a");
  assert.deepEqual(parsed.favorites, favorites);
  assert.deepEqual(parsed.scheduledTasks, scheduledTasks);
  assert.deepEqual(parsed.preferences, preferences);
  assert.equal(parsed.profiles[0].quickCommands[0].name, "快发");

  const selected = JSON.parse(
    serializeProfiles([profile], [], {
      quickCommands: false,
      favorites,
    }),
  );
  assert.equal(selected.records.at(-1).mqdeskQuickCommands, undefined);
  assert(!("scheduledTasks" in selected));
  assert(!("preferences" in selected));

  const legacy = JSON.parse(serializeProfiles([profile]));
  assert(Array.isArray(legacy));
  assert.equal(legacy.at(-1).mqdeskQuickCommands[0].name, "快发");

  const encrypted = await encryptProfiles(
    [profile],
    ["A/B"],
    "backup-pass",
    { quickCommands: false, ...extras },
  );
  const decrypted = await encryptedBackup(encrypted)("backup-pass");
  assert.equal(decrypted.profiles[0].quickCommands.length, 0);
  assert.deepEqual(decrypted.favorites, favorites);
  assert.deepEqual(decrypted.scheduledTasks, scheduledTasks);
  assert.deepEqual(decrypted.preferences, preferences);

  const invalid = (modify) => {
    const copy = structuredClone(data);
    modify(copy);
    return JSON.stringify(copy);
  };
  assert.throws(
    () => parseProfileBackup(invalid((value) => (value.version = 1))),
    /备份版本/,
  );
  assert.throws(
    () =>
      parseProfileBackup(
        invalid((value) => (value.favorites[0].topic = "favorite/+")),
      ),
    /收藏 1的主题/,
  );
  assert.throws(
    () =>
      parseProfileBackup(
        invalid((value) => (value.scheduledTasks[0].intervalMs = 10)),
      ),
    /定时任务 1的间隔/,
  );
  assert.throws(
    () =>
      parseProfileBackup(
        invalid((value) => (value.preferences.theme = "blue")),
      ),
    /偏好设置主题/,
  );
});
