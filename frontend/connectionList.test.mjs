import assert from "node:assert/strict";
import test from "node:test";
import { connectionList, togglePin } from "./connectionList.ts";

const groups = ["A", "A/B", "Archive"];
const rows = [
  {
    id: "1",
    name: "Desk",
    host: "East.example?token=hidden",
    client: "alpha",
    group: "A/B",
    password: "secret",
    caPem: "cert",
    online: true,
    draft: "pending",
  },
  {
    id: "2",
    name: "Desk",
    host: "west.example",
    client: "Beta-01",
    group: "Archive",
  },
  { id: "3", name: "Other", host: "local", client: "gamma", group: "A/B" },
];
const list = (query, pins = [], folded = []) =>
  connectionList(rows, groups, folded, pins, query);
const ids = ({ sections }) =>
  sections.flatMap(({ items }) => items.map(({ id }) => id));

test("match name, host and Client ID without inspecting secrets or query parameters", () => {
  assert.deepEqual(ids(list("eSK")), ["1", "2"]);
  assert.deepEqual(ids(list("EAsT")), ["1"]);
  assert.deepEqual(ids(list("ETA-0")), ["2"]);
  for (const query of ["hidden", "secret", "cert", "pending", "Archive"]) {
    assert.equal(list(query).count, 0);
    assert.deepEqual(list(query).sections, []);
  }
});

test("expand only matching branches and restore folds on clear", () => {
  const folded = ["A", "A/B"];
  const found = list("east", [], folded);
  assert.deepEqual(
    found.sections.map((s) => s.group),
    ["A", "A/B"],
  );
  assert.ok(found.filtering && found.sections.every((s) => !s.collapsed));
  const cleared = list("", [], folded);
  assert.equal(cleared.filtering, false);
  assert.ok(cleared.sections.find((s) => s.group === "A").collapsed);
  assert.ok(!cleared.sections.some((s) => s.group === "A/B"));
  assert.deepEqual(folded, ["A", "A/B"]);
});

test("pins survive serialization, lead filtered results once and preserve original order", () => {
  const before = structuredClone(rows);
  const pins = JSON.parse(JSON.stringify(togglePin(togglePin([], "1"), "2")));
  assert.deepEqual(ids(list("desk", pins, ["A"])), ["2", "1"]);
  assert.deepEqual(ids(list("", [...pins, "1", "missing"])), ["2", "1", "3"]);
  assert.deepEqual(ids(list("", togglePin(togglePin(pins, "1"), "2"))), [
    "1",
    "3",
    "2",
  ]);
  assert.deepEqual(rows, before);
});

test("pinned identity follows rename and move and can be removed by ID", () => {
  const moved = { ...rows[0], name: "New", group: "Archive" };
  const result = connectionList([moved], groups, ["Archive"], ["1"], "new");
  assert.equal(result.sections.length, 1);
  assert.equal(result.sections[0].pinned, true);
  assert.equal(result.sections[0].items[0], moved);
  assert.deepEqual(togglePin(["2", "1"], "1"), ["2"]);
});
