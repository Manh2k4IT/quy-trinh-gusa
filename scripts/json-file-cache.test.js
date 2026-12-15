const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createJsonFileCache } = require("../json-file-cache");

function tempFile(value) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "json-file-cache-test-"));
  const file = path.join(directory, "data.json");
  if (value !== undefined) fs.writeFileSync(file, JSON.stringify(value));
  return { file, cleanup: () => fs.rmSync(directory, { recursive: true, force: true }) };
}

test("copies are independent of the shared value", () => {
  const { file, cleanup } = tempFile([{ id: "a", status: "pending" }]);
  try {
    const cache = createJsonFileCache(file);
    const copy = cache.get();
    copy[0].status = "approved";
    copy.push({ id: "b" });
    assert.deepEqual(cache.peek(), [{ id: "a", status: "pending" }]);
    assert.deepEqual(cache.get(), [{ id: "a", status: "pending" }]);
  } finally {
    cleanup();
  }
});

test("the file is parsed once until it changes, and outside edits are picked up", () => {
  const { file, cleanup } = tempFile({ n: 1 });
  try {
    let parses = 0;
    const cache = createJsonFileCache(file, { prepare: (raw) => { parses++; return raw; } });
    cache.peek();
    cache.peek();
    cache.get();
    assert.equal(parses, 1);
    const later = new Date(Date.now() + 5000);
    fs.writeFileSync(file, JSON.stringify({ n: 22 }));
    fs.utimesSync(file, later, later);
    assert.deepEqual(cache.peek(), { n: 22 });
    assert.equal(parses, 2);
  } finally {
    cleanup();
  }
});

test("writes go to disk and are visible immediately", () => {
  const { file, cleanup } = tempFile([1]);
  try {
    const cache = createJsonFileCache(file);
    assert.deepEqual(cache.peek(), [1]);
    cache.write([1, 2]);
    assert.deepEqual(cache.peek(), [1, 2]);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), [1, 2]);
  } finally {
    cleanup();
  }
});

test("a missing file returns the fallback; prepare may migrate the file once", () => {
  const { file, cleanup } = tempFile();
  try {
    const cache = createJsonFileCache(file, { missing: [] });
    assert.deepEqual(cache.peek(), []);
    fs.writeFileSync(file, JSON.stringify([{ legacy: true }]));
    let parses = 0;
    const migrating = createJsonFileCache(file, {
      prepare: (raw) => {
        parses++;
        const next = raw.map(({ legacy, ...rest }) => ({ ...rest, migrated: true }));
        if (raw.some((item) => item.legacy)) fs.writeFileSync(file, JSON.stringify(next));
        return next;
      },
    });
    assert.deepEqual(migrating.peek(), [{ migrated: true }]);
    assert.deepEqual(migrating.peek(), [{ migrated: true }]);
    assert.equal(parses, 1);
  } finally {
    cleanup();
  }
});
