import test from "node:test";
import assert from "node:assert/strict";
import {
  addImageItem,
  addTextItem,
  filterItems,
  formatBytes,
  imageLabel,
  isTerminalApp,
  pasteKeyArgs,
  pngDimensions,
  removeItem,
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
