import test from "node:test";
import assert from "node:assert/strict";
import "./testImports.mjs";

const {
  WORKSPACE_STATE_VERSION,
  workspaceStateKey,
  parsePersistedProfile,
  loadProfilePrefs,
  saveProfilePrefs,
  updateProfilePrefs,
  updateViewPrefs,
  deleteProfilePrefs,
  resolveDetailWidth,
  resolveSideDetail,
  resolveDetailTab,
  resolvePublishFolded,
  resolvePublishHeight,
  resolveReceiveFormat,
  resolveArchivePageSize,
  findAnchorIndex,
} = await import("./workspaceState.ts");

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test("parsePersistedProfile drops invalid fields individually and ignores unknown version", () => {
  assert.deepEqual(parsePersistedProfile(null), { version: WORKSPACE_STATE_VERSION, views: {} });
  assert.deepEqual(parsePersistedProfile({ version: 2, detailWidth: 500, views: {} }), {
    version: WORKSPACE_STATE_VERSION,
    views: {},
  });
  const parsed = parsePersistedProfile({
    version: 1,
    defaultView: "table",
    sideDetail: false,
    detailWidth: 120, // too small, drop
    detailTab: "properties",
    publishFolded: "yes", // wrong type, drop
    publishHeight: 240.4,
    // Runtime/sensitive fields must never persist.
    query: "secret",
    password: "pw",
    snapshot: [{ id: "m1" }],
    selected: { id: "m1" },
    views: {
      "live:list": { format: "Hex", currentTableId: "tbl-1", customFields: ["$.temp"] },
      "archive:list": { format: "INVALID", pageSize: 200 },
      "bad:key": { format: "JSON" },
    },
  });
  assert.deepEqual(parsed, {
    version: 1,
    defaultView: "table",
    sideDetail: false,
    detailTab: "properties",
    publishHeight: 240,
    views: {
      "live:list": { format: "Hex", currentTableId: "tbl-1", customFields: ["$.temp"] },
      "archive:list": { pageSize: 200 },
    },
  });
});

test("corrupted JSON falls back cleanly without throwing", () => {
  const store = memoryStorage({ [workspaceStateKey("p1")]: "{not json" });
  assert.deepEqual(loadProfilePrefs("p1", store), { version: 1, views: {} });
  assert.equal(resolveDetailWidth("p1", store), 380);
  assert.equal(resolveSideDetail("p1", store), true);
  assert.equal(resolveDetailTab("p1", store), "payload");
  assert.equal(resolvePublishFolded("p1", store), false);
  assert.equal(resolvePublishHeight("p1", store), undefined);
  assert.equal(resolveReceiveFormat("p1", "live", "list", store), "Text");
  assert.equal(resolveArchivePageSize("p1", "list", store), 50);
});

test("profile + page + view preferences are isolated and fall back to legacy global values", () => {
  const store = memoryStorage({
    "mqdesk.receiveView": "ASCII",
    "mqdesk.detailWidth": "440",
    "mqdesk.sideDetail": "0",
    "mqdesk.publishHeight": "220",
    "mqdesk.publishFolded": "1",
  });
  // Unconfigured profile inherits legacy globals.
  assert.equal(resolveReceiveFormat("a", "live", "list", store), "ASCII");
  assert.equal(resolveDetailWidth("a", store), 440);
  assert.equal(resolveSideDetail("a", store), false);
  assert.equal(resolvePublishHeight("a", store), 220);
  assert.equal(resolvePublishFolded("a", store), true);

  updateProfilePrefs("a", { detailWidth: 500, sideDetail: true, detailTab: "properties" }, true, store);
  updateViewPrefs("a", "live", "list", { format: "Hex" }, true, store);
  updateViewPrefs("a", "archive", "list", { format: "GBK", pageSize: 500 }, true, store);

  assert.equal(resolveReceiveFormat("a", "live", "list", store), "Hex");
  assert.equal(resolveReceiveFormat("a", "archive", "list", store), "GBK");
  assert.equal(resolveArchivePageSize("a", "list", store), 500);
  assert.equal(resolveDetailWidth("a", store), 500);
  assert.equal(resolveSideDetail("a", store), true);
  assert.equal(resolveDetailTab("a", store), "properties");

  // Profile B remains untouched and still inherits legacy defaults.
  assert.equal(resolveReceiveFormat("b", "live", "list", store), "ASCII");
  assert.equal(resolveDetailWidth("b", store), 440);
  assert.equal(resolveArchivePageSize("b", "list", store), 50);

  // Removing a field deletes it cleanly and deletes the key once empty.
  updateProfilePrefs("a", { publishHeight: undefined }, true, store);
  deleteProfilePrefs("a", store);
  assert.equal(store.getItem(workspaceStateKey("a")), null);
});

test("persist=false skips writing temporary layout changes (focus mode guard)", () => {
  const store = memoryStorage();
  updateProfilePrefs("p1", { detailWidth: 420, publishFolded: false }, true, store);
  updateProfilePrefs("p1", { detailWidth: 320, publishFolded: true }, false, store);
  saveProfilePrefs("p1", { version: 1, detailWidth: 300, views: {} }, false, store);
  updateViewPrefs("p1", "live", "list", { format: "Base64" }, false, store);

  assert.equal(resolveDetailWidth("p1", store), 420);
  assert.equal(resolvePublishFolded("p1", store), false);
  assert.equal(resolveReceiveFormat("p1", "live", "list", store), "Text");
});

test("findAnchorIndex matches exact id or falls back to nearest timestamp / index on eviction", () => {
  const rows = [
    { id: "m10", timestamp: 1000 },
    { id: "m11", timestamp: 1100 },
    { id: "m12", timestamp: 1200 },
    { id: "m13", timestamp: 1300 },
  ];
  assert.deepEqual(findAnchorIndex(rows, { id: "m12", offset: 8, index: 2, timestamp: 1200 }), {
    index: 2,
    evicted: false,
  });
  // Older anchor evicted: nearest timestamp is m10 (index 0).
  assert.deepEqual(findAnchorIndex(rows, { id: "m02", offset: 4, index: 2, timestamp: 200 }), {
    index: 0,
    evicted: true,
  });
  // Evicted anchor between m11 and m12 chooses closer timestamp.
  assert.deepEqual(findAnchorIndex(rows, { id: "gone", offset: 4, index: 3, timestamp: 1120 }), {
    index: 1,
    evicted: true,
  });
  // Missing timestamps fall back to clamped index.
  assert.deepEqual(
    findAnchorIndex([{ id: "x" }, { id: "y" }], { id: "gone", offset: 0, index: 5 }),
    { index: 1, evicted: true },
  );
  // Empty list returns -1 without eviction notice.
  assert.deepEqual(findAnchorIndex([], { id: "m1", offset: 0 }), {
    index: -1,
    evicted: false,
  });
});
