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
const { parseProfileBackup, parseProfiles, serializeProfiles } =
  await import("./profileTransfer.ts");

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
