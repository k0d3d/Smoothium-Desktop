import test from "node:test";
import assert from "node:assert/strict";
import {
  appLabel,
  cells,
  dropMonitor,
  dropWorkspace,
  hoverSelects,
  isGridLayout,
  isWindowCycleLayout,
  layouts,
  matches,
  neighbor,
  ordered,
  pickWorkspaceFocus,
  previewWindowsForWorkspace,
  resolveAltscapeScroll,
  shortestTurn,
  slice,
  workspacePreviewFrame,
} from "./altscape.ts";

const windows = [
  {id: 1, title: "Editor", appId: "org.code.OSS", width: 800, height: 600},
  {id: 2, title: "Terminal", appId: "org.gnome.Terminal", width: 640, height: 480},
  {id: 3, title: "Browser", appId: "firefox", width: 1200, height: 900},
];

test("application labels drop the vendor prefix", () => {
  assert.equal(appLabel("org.gnome.Terminal"), "Terminal");
  assert.equal(appLabel("firefox"), "Firefox");
});

test("the filter matches titles, app ids and labels regardless of case", () => {
  assert.equal(matches(windows[1], "term"), true);
  assert.equal(matches(windows[0], "OSS"), true);
  assert.equal(matches(windows[2], "fire"), true);
  assert.equal(matches(windows[0], "terminal"), false);
  assert.equal(matches(windows[0], "   "), true);
});

const clients = windows.map((w,i)=>({...w,workspace:i===2?7:4,
  monitor:i===1?"HDMI-A-1":"DP-1",
  frame:{x:i*.25,y:.2,width:.4,height:.6}}));

test("scope uses workspace identity, including unfocused siblings, and frontmost first", () => {
  const ids=scope=>ordered(clients,[1,2,3],4,scope).map(w=>w.id);
  assert.deepEqual(ids("all"),[3,2,1]);
  assert.deepEqual(ids("other"),[3]);
  assert.deepEqual(ids("current"),[2,1]);
  assert.deepEqual(ids(7),[3]);
});

test("monitor scope filters windows and combines with workspace scope", () => {
  const ids = (scope, monitor, output) => ordered(clients, [1, 2, 3], 4, scope, monitor, output).map(w => w.id);
  assert.deepEqual(ids("all", "all", "DP-1"), [3, 2, 1]);
  assert.deepEqual(ids("all", "current", "DP-1"), [3, 1]);
  assert.deepEqual(ids("all", "current", "HDMI-A-1"), [2]);
  assert.deepEqual(ids("current", "current", "DP-1"), [1]);
  assert.deepEqual(ids("current", "current", "HDMI-A-1"), [2]);
  assert.deepEqual(ids("other", "all", "DP-1"), [3]);
});

test("all twelve visualisers have distinct geometry and the fan rotates",()=>{
  const room={x:0,y:0,width:1100,height:550};
  const render=layout=>cells(clients,room,layout,12,240,1,[4,7]);
  assert.equal(new Set(layouts.map(l=>JSON.stringify(render(l).map(c=>c.box)))).size,12);
  assert.ok(render("fan")[0].angle<0 && render("fan")[2].angle>0);
  assert.ok(render("carousel")[1].box.width>render("carousel")[0].box.width);
  const [a,b,c]=render("columns");
  assert.equal(a.box.x,b.box.x);
  assert.ok(c.box.x>b.box.x);
  const [left,right,other]=render("overview");
  assert.ok(left.box.x<right.box.x && right.box.x<other.box.x);
  assert.equal(left.box.y,right.box.y);
});

test("the visible slice follows the selection without running past either end", () => {
  assert.deepEqual(slice(3, 2, 2), {start: 1, end: 3});
  assert.deepEqual(slice(9, 0, 3), {start: 0, end: 3});
  assert.deepEqual(slice(9, 8, 3), {start: 6, end: 9});
  assert.deepEqual(slice(2, 1, 4), {start: 0, end: 2});
});

test("each layout covers the visible windows with mirrors inside their cards", () => {
  const box = {x: 0, y: 0, width: 900, height: 300};
  for (const layout of layouts) {
    const result = cells(clients, box, layout, 12, 240, 1, [4,7]);
    assert.equal(result.length, windows.length, layout);
    assert.deepEqual(result.map(c => c.id), [1, 2, 3]);
    for (const card of result) {
      assert.ok(card.box.x >= box.x && card.box.y >= box.y, layout);
      assert.ok(card.box.x + card.box.width <= box.x + box.width, layout);
      assert.ok(card.box.y + card.box.height <= box.y + box.height, layout);
      assert.ok(card.mirror.x >= card.box.x && card.mirror.y >= card.box.y, layout);
      assert.ok(card.mirror.x + card.mirror.width <= card.box.x + card.box.width, layout);
      assert.ok(card.mirror.y + card.mirror.height <= card.box.y + card.box.height, layout);
    }
  }
});

test("a crowded strip keeps cards separate and centred", () => {
  const box = {x: 0, y: 0, width: 900, height: 300};
  const cards = cells(windows, box, "strip", 12, 240);
  assert.ok(cards[0].box.x < cards[1].box.x);
  assert.ok(cards[1].box.x < cards[2].box.x);
  const span = cards.at(-1).box.x + cards.at(-1).box.width - cards[0].box.x;
  assert.ok(Math.abs((box.width - span) / 2 - cards[0].box.x) < 1);
});

test("portrait windows keep their shape in the list detail and spread",()=>{
  const portrait={...clients[0],width:400,height:800};
  const box={x:10,y:30,width:900,height:350};
  const card=cells([portrait],box,"spread",12,240)[0];
  assert.equal(card.box.width/card.box.height,.5);
  const detail=cells([portrait],box,"list",12,240)[0].detail;
  assert.equal(detail?.width/detail?.height,.5);
  assert.ok(detail.x>box.x+box.width*.24);
});

test("overview respects a wide monitor map and anchors captions to the mini screen",async()=>{
  const {panels}=await import("./altscape.ts");
  const [p]=panels({x:0,y:0,width:900,height:600},[7],false,12,32/9);
  assert.equal(p.content.width/p.content.height,32/9);
  assert.ok(p.content.y-p.box.y<=32);
});

test("carousel tilts flanking cards in 3D and keeps constant GPU base size across steps", () => {
  const room = { x: 0, y: 0, width: 1200, height: 600 };
  const a = cells(clients, room, "carousel", 12, 240, 1, [4, 7]);
  const b = cells(clients, room, "carousel", 12, 240, 2, [4, 7]);
  assert.equal(a[1].rotateY, 0);
  assert.ok(a[0].rotateY > 0 && a[2].rotateY < 0);
  assert.equal(a[0].base.width, b[0].base.width);
  assert.equal(a[0].base.height, b[0].base.height);
});

test("dock magnifies around selection along a shared bottom baseline", () => {
  const five = Array.from({ length: 5 }, (_, i) => ({
    ...clients[0],
    id: i + 1,
    workspace: 4,
  }));
  const room = { x: 0, y: 0, width: 1200, height: 500 };
  const cards = cells(five, room, "dock", 12, 240, 2, [4]);
  assert.ok(cards[2].box.width > cards[1].box.width);
  assert.ok(cards[1].box.width > cards[0].box.width);
  const bottoms = cards.map((c) => Math.round(c.box.y + c.box.height));
  assert.equal(new Set(bottoms).size, 1);
});

test("ring places selection at top and shortestTurn rotates along the short arc", () => {
  const five = Array.from({ length: 5 }, (_, i) => ({ ...clients[0], id: i + 1, workspace: 4 }));
  const room = { x: 0, y: 0, width: 1200, height: 600 };
  const cards = cells(five, room, "ring", 12, 240, 0, [4], false, 16 / 9, 0);
  assert.ok(cards[0].box.y < cards[1].box.y && cards[0].box.y < cards[4].box.y);
  assert.equal(shortestTurn(4, 0, 5), 5);
  assert.equal(shortestTurn(0, 4, 5), -1);
});

test("2D spatial neighbor navigates rows and columns cleanly", () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ ...clients[0], id: i + 1, workspace: 4 }));
  const room = { x: 0, y: 0, width: 1000, height: 600 };
  const cards = cells(six, room, "grid", 12, 240, 0, [4]);
  const ids = six.map((w) => w.id);
  assert.equal(neighbor(cards, ids, 1, "right"), 1);
  assert.equal(neighbor(cards, ids, 1, "down"), 3);
  assert.equal(neighbor(cards, ids, 4, "up"), 0);
  assert.equal(hoverSelects("carousel"), false);
  assert.equal(hoverSelects("grid"), true);
  assert.equal(isGridLayout("spread"), true);
  assert.equal(isGridLayout("carousel"), false);
});

test("dropWorkspace resolves hits with optional magnetic margin and aligns columns at the top", () => {
  const targets = [
    { id: 1, box: { x: 100, y: 76, width: 116, height: 68 }, margin: 8 },
    { id: 2, box: { x: 224, y: 76, width: 116, height: 68 }, margin: 8 },
  ];
  assert.equal(dropWorkspace(targets, 150, 100), 1);
  assert.equal(dropWorkspace(targets, 94, 70), 1);
  assert.equal(dropWorkspace(targets, 250, 100), 2);
  assert.equal(dropWorkspace(targets, 20, 20), null);

  const room = { x: 0, y: 0, width: 1100, height: 550 };
  const [a, , c] = cells(clients, room, "columns", 12, 240, 0, [4, 7]);
  assert.equal(a.box.y, c.box.y);
});

test("resolveAltscapeScroll Option A (edge-switch) cycles windows until boundary then switches workspace", () => {
  assert.equal(isWindowCycleLayout("carousel"), true);
  assert.equal(isWindowCycleLayout("ring"), true);
  assert.equal(isWindowCycleLayout("stack"), true);
  assert.equal(isWindowCycleLayout("grid"), false);
  assert.equal(isWindowCycleLayout("overview"), false);

  const base = {
    mode: "overview",
    layout: "carousel",
    scrollMode: "edge-switch",
    scope: "current",
    ctrl: false,
    count: 3,
    wsOrder: [10, 20, 30],
    activeWs: 20,
  };

  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: 1, selected: 0 }), { kind: "select", index: 1 });
  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: 1, selected: 1 }), { kind: "select", index: 2 });
  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: 1, selected: 2 }), {
    kind: "workspace",
    workspaceId: 30,
    edge: "first",
  });
  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: -1, selected: 0 }), {
    kind: "workspace",
    workspaceId: 10,
    edge: "last",
  });
  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: -1, selected: 0, count: 0 }), {
    kind: "workspace",
    workspaceId: 10,
    edge: "last",
  });
  assert.deepEqual(resolveAltscapeScroll({ ...base, layout: "grid", direction: 1, selected: 0 }), {
    kind: "workspace",
    workspaceId: 30,
    edge: "first",
  });
  assert.deepEqual(resolveAltscapeScroll({ ...base, layout: "grid", direction: 1, selected: 0, ctrl: true }), {
    kind: "step",
    delta: 1,
  });
});

test("resolveAltscapeScroll Option B (ctrl-windows) binds Ctrl+Scroll to windows and plain scroll to workspaces", () => {
  const base = {
    mode: "overview",
    layout: "carousel",
    scrollMode: "ctrl-windows",
    scope: "current",
    count: 3,
    selected: 0,
    wsOrder: [10, 20, 30],
    activeWs: 20,
  };

  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: 1, ctrl: false }), {
    kind: "workspace",
    workspaceId: 30,
    edge: "first",
  });
  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: 1, ctrl: true }), {
    kind: "step",
    delta: 1,
  });
  assert.deepEqual(resolveAltscapeScroll({ ...base, direction: -1, ctrl: true }), {
    kind: "step",
    delta: -1,
  });
});

test("pickWorkspaceFocus prefers selected window on active workspace, then MRU on active workspace", () => {
  const wsWindows = [
    { id: 1, workspace: 10 },
    { id: 2, workspace: 10 },
    { id: 3, workspace: 20 },
  ];
  // Selected window is on active workspace -> focus it
  assert.equal(pickWorkspaceFocus(10, { id: 1, workspace: 10 }, wsWindows, [1, 2, 3]), 1);
  // Selected window is on a different workspace -> focus MRU window on active workspace
  assert.equal(pickWorkspaceFocus(10, { id: 3, workspace: 20 }, wsWindows, [1, 2, 3]), 2);
  // Active workspace is empty -> undefined (dismiss into empty workspace)
  assert.equal(pickWorkspaceFocus(30, undefined, wsWindows, [1, 2, 3]), undefined);
});

test("workspace preview filters to the active monitor and projects monitor-local boxes", () => {
  const w1 = {
    id: 1, title: "Editor", appId: "code", width: 960, height: 1080, workspace: 10, monitor: "DP-1",
    box: { x: 0, y: 0, width: 960, height: 1080 },
    frame: { x: 0, y: 0, width: 0.25, height: 1 },
  };
  const w2 = {
    id: 2, title: "Browser", appId: "brave", width: 960, height: 1080, workspace: 10, monitor: "DP-1",
    box: { x: 960, y: 0, width: 960, height: 1080 },
    frame: { x: 0.25, y: 0, width: 0.25, height: 1 },
  };
  const w3 = {
    id: 3, title: "Chat", appId: "slack", width: 1920, height: 1080, workspace: 10, monitor: "HDMI-1",
    box: { x: 0, y: 0, width: 1920, height: 1080 },
    frame: { x: 0.5, y: 0, width: 0.5, height: 1 },
  };
  const offscreenRight = {
    id: 4, title: "Offscreen", appId: "foot", width: 960, height: 1080, workspace: 10, monitor: "DP-1",
    box: { x: 2100, y: 16, width: 960, height: 1048 },
    frame: { x: 0.55, y: 0.01, width: 0.25, height: 0.97 },
  };

  // Current monitor scope filters to DP-1 only and orders back-to-front (frontmost painted on top).
  assert.deepEqual(
    previewWindowsForWorkspace([w1, w2, w3], [2, 1, 3], 10, "current", "DP-1").map((w) => w.id),
    [2, 1],
  );
  // HDMI-1 sees only its own window.
  assert.deepEqual(
    previewWindowsForWorkspace([w1, w2, w3], [2, 1, 3], 10, "current", "HDMI-1").map((w) => w.id),
    [3],
  );
  // All-monitor scope keeps every monitor's windows.
  assert.deepEqual(
    previewWindowsForWorkspace([w1, w2, w3], [2, 1, 3], 10, "all", "DP-1").map((w) => w.id),
    [2, 1, 3],
  );

  // Single-monitor projection fills the thumbnail accurately instead of squishing into the multi-monitor map.
  assert.deepEqual(workspacePreviewFrame(w1, "current", 1920, 1080), { x: 0, y: 0, width: 0.5, height: 1 });
  assert.deepEqual(workspacePreviewFrame(w2, "current", 1920, 1080), { x: 0.5, y: 0, width: 0.5, height: 1 });
  assert.deepEqual(workspacePreviewFrame(w3, "current", 1920, 1080), { x: 0, y: 0, width: 1, height: 1 });
  // Off-screen sliding tile peeks cleanly at the right edge.
  const peek = workspacePreviewFrame(offscreenRight, "current", 1920, 1080);
  assert.equal(peek.x, 0.92);
  assert.equal(peek.width, 0.08);
  // All-monitor scope keeps the combined frame when inside bounds.
  assert.deepEqual(workspacePreviewFrame(w3, "all", 1920, 1080), w3.frame);
  // Off-screen sliding tile in all-monitor scope peeks cleanly inside [0, 1] instead of escaping its tile.
  const offscreenAllRight = {
    ...offscreenRight,
    frame: { x: 1.15, y: 0.02, width: 0.5, height: 0.96 },
  };
  const peekAll = workspacePreviewFrame(offscreenAllRight, "all", 1920, 1080);
  assert.equal(peekAll.x, 0.92);
  assert.equal(peekAll.width, 0.08);
});

test("dropMonitor resolves cross-monitor drag pointers from source output-local coordinates", () => {
  const left = { name: "DP-1", x: 0, y: 0, width: 1920, height: 1080 };
  const right = { name: "HDMI-A-1", x: 1920, y: 0, width: 1920, height: 1080 };
  const outputs = [left, right];

  // Inside source monitor returns null
  assert.equal(dropMonitor(outputs, left, 500, 400), null);
  assert.equal(dropMonitor(outputs, right, 500, 400), null);

  // Dragging from left monitor past its right edge lands on right monitor
  assert.equal(dropMonitor(outputs, left, 2100, 500)?.name, "HDMI-A-1");
  // Dragging from right monitor past its left edge (negative local X) lands on left monitor
  assert.equal(dropMonitor(outputs, right, -300, 500)?.name, "DP-1");
  // Outside all monitors returns null
  assert.equal(dropMonitor(outputs, left, -200, 500), null);
  assert.equal(dropMonitor([left], left, 2100, 500), null);
});
