import test from "node:test";
import assert from "node:assert/strict";
import {
  addImageItem,
  addTextItem,
  clearUnpinned,
  filterItems,
  formatBytes,
  imageLabel,
  isTerminalApp,
  parseHistory,
  pasteKeyArgs,
  pngDimensions,
  removeItem,
  serializeHistory,
  togglePinItem,
  trimHistory,
} from "./clipboardHistory.ts";

test("pngDimensions parses width and height from PNG IHDR header", () => {
  const buf = new Uint8Array(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(16, 1280, false);
  view.setUint32(20, 720, false);
  assert.deepEqual(pngDimensions(buf), { width: 1280, height: 720 });
  assert.deepEqual(pngDimensions(new Uint8Array([1, 2, 3])), { width: 0, height: 0 });
});

test("addTextItem and addImageItem deduplicate, cap history, and report evicted image paths", () => {
  let state = addTextItem([], "hello world", 3, 100).items;
  state = addImageItem(state, { mime: "image/png", path: "/tmp/a.png", hash: "aaa", width: 400, height: 300, bytes: 12000 }, 3, 200).items;
  state = addTextItem(state, "second\nline", 3, 300).items;
  assert.equal(state.length, 3);
  assert.equal(state[0].kind === "text" ? state[0].preview : "", "second line");

  // Re-adding duplicate image promotes it without duplicating
  const dup = addImageItem(state, { mime: "image/png", path: "/tmp/a.png", hash: "aaa", width: 400, height: 300, bytes: 12000 }, 3, 400);
  assert.equal(dup.items.length, 3);
  assert.equal(dup.items[0].kind, "image");
  assert.deepEqual(dup.evictedPaths, []);

  // Adding a 4th item evicts the oldest text item, then a 5th evicts image if oldest
  const fourth = addTextItem(dup.items, "fourth", 2, 500);
  assert.equal(fourth.items.length, 2);
  assert.equal(fourth.evictedPaths.length, 0);

  const fifth = addTextItem(fourth.items, "fifth", 2, 600);
  assert.deepEqual(fifth.evictedPaths, ["/tmp/a.png"]);
});

test("togglePinItem sorts pinned items to top, preserves them across trims, and filters pinned tab", () => {
  let state = addTextItem([], "alpha", 5, 100).items;
  state = addImageItem(state, { mime: "image/png", path: "/tmp/keep.png", hash: "keep", width: 200, height: 200, bytes: 8192 }, 5, 200).items;
  state = addTextItem(state, "beta", 5, 300).items;
  state = addImageItem(state, { mime: "image/png", path: "/tmp/drop.png", hash: "drop", width: 100, height: 100, bytes: 4096 }, 5, 400).items;

  const alpha = state.find(i => i.kind === "text" && i.text === "alpha");
  const keepImg = state.find(i => i.kind === "image" && i.hash === "keep");
  state = togglePinItem(state, alpha.id);
  state = togglePinItem(state, keepImg.id);

  // Pinned items float to top (newest pinned first), followed by unpinned (newest first)
  assert.deepEqual(
    state.map(i => (i.kind === "text" ? i.text : i.hash)),
    ["keep", "alpha", "drop", "beta"],
  );
  assert.equal(filterItems(state, "", "pinned").length, 2);

  // Re-copying a pinned item preserves its pinned state
  const recopied = addTextItem(state, "alpha", 5, 500).items;
  assert.equal(recopied[0].kind === "text" ? recopied[0].text : "", "alpha");
  assert.equal(recopied[0].pinned, true);

  // Trimming down to 2 keeps both pinned items and evicts unpinned ones (including unpinned image)
  const trimmed = trimHistory(recopied, 2);
  assert.equal(trimmed.items.length, 2);
  assert.equal(trimmed.items.every(i => i.pinned), true);
  assert.deepEqual(trimmed.evictedPaths, ["/tmp/drop.png"]);

  // Even if maxItems is smaller than pinned count, pinned items are never evicted
  const tiny = trimHistory(recopied, 1);
  assert.equal(tiny.items.length, 2);
  assert.equal(tiny.items.every(i => i.pinned), true);

  // Unpinning returns item to normal recency order
  const unpinned = togglePinItem(state, keepImg.id);
  assert.equal(unpinned[0].kind === "text" ? unpinned[0].text : "", "alpha");
  assert.equal(unpinned.find(i => i.id === keepImg.id)?.pinned, undefined);
});

test("clearUnpinned preserves pinned items and only reports unpinned image paths", () => {
  let state = addImageItem([], { mime: "image/png", path: "/tmp/pinned.png", hash: "p1", width: 100, height: 100, bytes: 1000 }, 10, 100).items;
  state = addImageItem(state, { mime: "image/png", path: "/tmp/temp.png", hash: "t1", width: 100, height: 100, bytes: 1000 }, 10, 200).items;
  state = addTextItem(state, "note", 10, 300).items;
  const pinnedImg = state.find(i => i.kind === "image" && i.hash === "p1");
  state = togglePinItem(state, pinnedImg.id);

  const cleared = clearUnpinned(state);
  assert.equal(cleared.items.length, 1);
  assert.equal(cleared.items[0].id, pinnedImg.id);
  assert.deepEqual(cleared.removedPaths, ["/tmp/temp.png"]);
});

test("serializeHistory and parseHistory round-trip items, drop missing images, and handle corrupt JSON", () => {
  let state = addTextItem([], "persisted text", 10, 100).items;
  state = addImageItem(state, { mime: "image/png", path: "/tmp/exists.png", hash: "ex1", width: 800, height: 600, bytes: 20480 }, 10, 200).items;
  state = addImageItem(state, { mime: "image/png", path: "/tmp/missing.png", hash: "ms1", width: 320, height: 240, bytes: 4096 }, 10, 300).items;
  state = togglePinItem(state, state.find(i => i.kind === "text").id);

  const json = serializeHistory(state);
  const restored = parseHistory(json, p => p === "/tmp/exists.png");
  assert.equal(restored.length, 2);
  assert.equal(restored[0].kind, "text");
  assert.equal(restored[0].pinned, true);
  assert.equal(restored[1].kind, "image");
  assert.equal(restored[1].path, "/tmp/exists.png");

  assert.deepEqual(parseHistory("{not valid json"), []);
  assert.deepEqual(parseHistory(JSON.stringify({ version: 1, items: [{ bad: true }] })), []);
});

test("filterItems filters by tab and query, and removeItem reports unreferenced image paths", () => {
  let state = addTextItem([], "first sample", 10, 100).items;
  state = addImageItem(state, { mime: "image/png", path: "/tmp/shot.png", hash: "bbb", width: 640, height: 480, bytes: 43008 }, 10, 200).items;
  state = addTextItem(state, "second sample", 10, 300).items;

  assert.equal(filterItems(state, "", "all").length, 3);
  assert.equal(filterItems(state, "", "text").length, 2);
  assert.equal(filterItems(state, "", "images").length, 1);
  assert.equal(filterItems(state, "first", "all").length, 1);
  assert.equal(filterItems(state, "640x480", "all").length, 1);

  const img = state.find(i => i.kind === "image");
  assert.equal(imageLabel(img), "640×480 · 42 KB");
  assert.equal(formatBytes(1572864), "1.5 MB");

  const removed = removeItem(state, img.id);
  assert.equal(removed.items.length, 2);
  assert.equal(removed.removedPath, "/tmp/shot.png");
});

test("isTerminalApp and pasteKeyArgs select Ctrl+Shift+V for terminals and Ctrl+V for GUI apps", () => {
  assert.equal(isTerminalApp("foot"), true);
  assert.equal(isTerminalApp("org.gnome.Terminal"), true);
  assert.equal(isTerminalApp("com.mitchellh.ghostty"), true);
  assert.equal(isTerminalApp("brave"), false);
  assert.equal(isTerminalApp("Slack"), false);
  assert.equal(isTerminalApp(undefined), false);

  assert.deepEqual(pasteKeyArgs("brave"), ["key", "29:1", "47:1", "47:0", "29:0"]);
  assert.deepEqual(pasteKeyArgs("foot"), ["key", "29:1", "42:1", "47:1", "47:0", "42:0", "29:0"]);
});
