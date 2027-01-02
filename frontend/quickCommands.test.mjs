import assert from "node:assert/strict";
import test from "node:test";
import "./testImports.mjs";

const { newCommand, parseCommands } = await import("./quickCommands.ts");
const { previewTopic } = await import("./topicVariables.ts");
const { parseProfiles, serializeProfiles } = await import("./profileTransfer.ts");

test("quick command copy and backup preserve literal topics alongside legacy templates", () => {
  const topic = " device/${sn} ";
  const command = newCommand({ name: "literal", topic, literalTopic: true });
  const legacy = { ...command, name: "legacy", topic: "device/${sn}" };
  delete legacy.literalTopic;
  const profiles = parseProfiles(JSON.stringify({
    name: "test", host: "localhost", port: 1883, clientId: "test",
    mqdeskQuickCommands: [newCommand(command), legacy],
  }));
  const [literal, template] = parseProfiles(serializeProfiles(profiles, []))[0].quickCommands;
  assert.equal(literal.topic, topic);
  assert.equal(literal.literalTopic, true);
  const preview = (item) => previewTopic(item.topic, { sn: "123" }, item.literalTopic);
  assert.deepEqual(preview(literal), { topic });
  assert.deepEqual(preview(template), { topic: "device/123" });
});

test("literal commands skip template syntax but retain publish topic validation", () => {
  const command = newCommand({ name: "test", topic: "a/${", literalTopic: true });
  assert.equal(parseCommands([command])[0].topic, "a/${");
  assert.throws(() => parseCommands([{ ...command, literalTopic: false }]));
  assert.throws(() => parseCommands([{ ...command, topic: "a", literalTopic: "true" }]));
  for (const topic of ["", "a/#", "a/+", "a/\0", "a".repeat(65536)]) {
    assert.throws(() => parseCommands([{ ...command, topic }]));
  }
});
