import test from "node:test";
import assert from "node:assert/strict";
import { initial, reduce } from "./workspaces.ts";
import * as wm from "./workspaces.ts";
import * as switching from "./switching.ts";

const sync = (state, ids, instance = "session") => reduce(state, { type: "sync", ids, instance });
const next = state => reduce(state, { type: "switch", delta: 1 });

test("an occupied desktop gains one empty workspace; navigation stops at it", () => {
  const s = next(sync(initial, [10]));
  assert.equal(s.active, s.order[1]);
  assert.equal(s.order.length, 2);
  assert.equal(next(s), s);
});

test("pruning an empty middle workspace preserves the active identity and window ownership", () => {
  const middle = sync(next(sync(initial, [10])), [10, 20]);
  const last = sync(next(middle), [10, 20, 30]);
  const s = sync(last, [10, 30]);
  assert.deepEqual(s.order, [last.order[0], last.active, last.order[3]]);
  assert.equal(s.active, last.active);
  assert.equal(s.owner[30], s.active);
});

test("moving a window follows it and restores the previous stack on return", () => {
  const first = reduce(sync(initial, [1, 2, 3]), { type: "raise", id: 1 });
  const moved = reduce(first, { type: "switch", delta: 1, move: 1 });
  assert.equal(moved.owner[1], moved.active);
  assert.equal(moved.order.length, 3);
  const back = reduce(moved, { type: "switch", delta: -1 });
  assert.equal(back.active, first.active);
  assert.deepEqual(back.stack.filter(id => back.owner[id] === back.active), [2, 3]);
});

test("the active empty workspace survives closing until the user leaves", () => {
  const s = sync(next(sync(initial, [1])), [1, 2]);
  const back = reduce(s, { type: "switch", delta: -1 });
  const empty = sync(back, [2]);
  assert.equal(empty.active, back.active);
  assert.equal(next(empty).order.length, 2);
});

test("a new compositor cannot inherit stale geometry or ownership for recycled IDs", () => {
  const s = reduce(sync(initial, [1]), { type: "place", id: 1, box: {x: 50, y: 60} });
  assert.equal(sync(s, [1]).boxes[1].x, 50);
  assert.deepEqual(sync(s, [1], "new"), sync(initial, [1], "new"));
});

test("drag and resize coordinates are kept on whole pixels", () => {
  const s = reduce(sync(initial, [1]), {type: "place", id: 1,
    box: {x: 1096.649792, y: 77.059474, width: 605.4, height: 1022.6}});
  assert.deepEqual(s.boxes[1], {x: 1097, y: 77, width: 605, height: 1023});
});

test("saved fractional geometry is framed on whole pixels", () => {  let s = displays(initial, [1]);
  s = reduce(s, {type: "place", id: 1, box: {x: 0, y: 0, width: 600, height: 400}});
  s = {...s, boxes: {1: {x: 10.6, y: 40.4, width: 600.5, height: 400.7}}};
  const placement = wm.arrange(s, [{id: 1, width: 600, height: 400}], area, "left", s.active);
  assert.deepEqual(placement[1].box, {x: 11, y: 40, width: 601, height: 401});
});

const displays = (s, ids, outputs = ["left", "right"], parents = {}) =>
  reduce(s, { type: "sync", ids, instance: "session", outputs, parents });

test("moving a dialog moves its family across monitors and workspaces; disconnect recovers it", () => {
  const parents = { 2: 1, 3: 2 };
  const s = displays(initial, [1, 2, 3, 4], undefined, parents);
  const moved = reduce(s, { type: "monitor", id: 2, output: "right" });
  assert.deepEqual(moved.monitor, { 1: "right", 2: "right", 3: "right", 4: "left" });
  const shifted = reduce(moved, { type: "switch", delta: 1, move: 3 });
  assert.deepEqual(shifted.owner, { 1: 2, 2: 2, 3: 2, 4: 1 });
  const unplugged = displays(shifted, [1, 2, 3, 4], ["left"], parents);
  assert.deepEqual(Object.values(unplugged.monitor), Array(4).fill("left"));
  assert.deepEqual(Object.values(unplugged.home), ["right", "right", "right", "left"]);
  assert.equal(unplugged.active, shifted.active);
  const replugged = displays(unplugged, [1, 2, 3, 4], ["left", "right"], parents);
  assert.deepEqual(Object.values(replugged.monitor), ["right", "right", "right", "left"]);
});

test("a rescued window keeps its home monitor and its home-local box", () => {
  const box = {x: 200, y: 100, width: 400, height: 300};
  let s = displays(initial, [1], ["left", "right"]);
  s = reduce(s, {type: "place", id: 1, box});
  s = reduce(s, {type: "monitor", id: 1, output: "right"});
  const unplugged = displays(s, [1], ["left"]);
  assert.equal(unplugged.monitor[1], "left", "the window was not rescued to the remaining output");
  assert.equal(unplugged.home[1], "right", "the rescue overwrote the home monitor");
  assert.deepEqual(unplugged.boxes[1], box);
  const replugged = displays(unplugged, [1], ["left", "right"]);
  assert.equal(replugged.monitor[1], "right", "the window did not return to its own monitor");
  assert.deepEqual(replugged.boxes[1], box);
});

test("new windows follow the last focused monitor and a late dialog follows its parent", () => {
  const s = reduce(displays(initial, [1, 2]), { type: "monitor", id: 2, output: "right" });
  const added = displays(s, [1, 2, 3]);
  assert.equal(added.monitor[3], "right");
  const dialog = displays(next(added), [1, 2, 3, 4], undefined, { 4: 1 });
  assert.equal(dialog.owner[4], added.active);
  assert.equal(dialog.monitor[4], "left");
});

test("horizontal gestures respect direction, cancellation, threshold and vertical intent", () => {
  assert.equal(wm.swipeDelta(-130, 12, false), 1);
  assert.equal(wm.swipeDelta(140, -20, false), -1);
  assert.equal(wm.swipeDelta(140, -20, true), 0);
  assert.equal(wm.swipeDelta(20, 10, false), 0);
  assert.equal(wm.swipeDelta(140, 180, false), 0);
});

const area = { x: 0, y: 32, width: 1024, height: 736 };
const pair = [1,2].map(id => ({ id, width: 320, height: 200 }));
const positions = s => wm.arrange(s, pair, area, "left", 1);

test("fullscreen restores maximized then original floating geometry", () => {
  const box = {x:100,y:100,width:400,height:300};
  let s = reduce(displays(initial, [1]), {type:"place", id:1, box});
  const set = (mode, value) => s = reduce(s, {type:"mode", mode, value, id:1});
  set("maximized", true);
  set("fullscreen", true);
  assert.deepEqual(wm.frame(s, 1, positions(s)[1], area, {width:1024,height:768}).box,
    {x:0,y:0,width:1024,height:768});
  set("fullscreen", false);
  assert.deepEqual(wm.frame(s, 1, positions(s)[1], area, area).box, area);
  set("maximized", false);
  assert.deepEqual(wm.frame(s, 1, positions(s)[1], area, area).box, box);
});

test("edge previews match the actual snap and displace the occupied tile", () => {
  assert.equal(wm.edgeBand(area, 4), -1);
  assert.equal(wm.edgeBand(area, 30), 0);
  assert.equal(wm.edgeBand(area, 1004), 1);
  assert.equal(wm.edgeBand(area, 900), 0);
  const s = displays(initial,[1,2]);
  assert.equal(wm.edge(area, 512, 200), null);
  assert.equal(wm.edge(area, 512, 20), "top");
  const side = wm.edge(area, 1021, 300);
  assert.equal(side, 1);
  const p = positions(reduce(s, {type:"snap", id:1, side}));
  assert.equal(p[1].box.x, 354);
  assert.equal(p[2].box.x, 16);
});

test("shared edge resize respects client minimums, keeps the gap and resets on layout change", () => {
  const s = displays(initial,[1,2]);
  const ratio = wm.divider(area, 930, pair[0], {...pair[1], minWidth:300});
  const resized = reduce(s, {type:"split", output:"left", ratio});
  const p = positions(resized);
  assert.equal(p[2].box.width,300);
  assert.equal(p[2].box.x - p[1].box.x - p[1].box.width,16);
  assert.equal(positions(reduce(resized,{type:"layout",output:"left"}))[1].box.width,654);
});

test("Switchboard groups by app, favors repeated use, and preserves window recency", () => {
  const clients = ["editor","chat","editor","web"].map((appId,i) => ({appId,id:i+1}));
  const now = 1e10;
  const history = {editor:[now-1000,now-2000], chat:[now], web:[1,2,3,4]};
  const groups = switching.rank(clients,[1,3,4,2],history,now);
  assert.deepEqual(groups.map(g=>g.ids),[[3,1],[2],[4]]);
  assert.deepEqual(switching.rank(clients,[1,3,4,2],{},now).map(g=>g.ids),[[2],[4],[3,1]]);
  assert.equal(switching.visit({web:Array(64).fill(now-1)}, "web", now).web.length,64);
});
test("auto-tiling respects reserved space, both gaps and odd pixel rounding", () => {
  const [a,b] = wm.tiles(area, 0);
  assert.deepEqual(a, { x: 16, y: 48, width: 322, height: 704 });
  assert.equal(b.x - a.x - a.width, 16);
  assert.equal(b.x + b.width, 1008);
  assert.equal(wm.tiles(area, 1)[0].width, b.width);
  assert.deepEqual(wm.tiles({ ...area, width: 40 }, 0), []);
});

test("layouts are independent across monitors and workspaces", () => {
  const s = displays(initial, [1]);
  const changed = reduce(s, { type: "layout", output: "left" });
  assert.equal(wm.layoutIndex(changed, "left", s.active), 1);
  assert.equal(wm.layoutIndex(changed, "right", s.active), 0);
  assert.equal(wm.layoutIndex(next(changed), "left", next(changed).active), 0);
});

test("floating windows stay reachable after moving to smaller work areas", () => {
  assert.deepEqual(wm.fit({x: 2000, y: -50, width: 400, height: 900}, area),
    {x: 624, y: 32, width: 400, height: 736});
});

test("focus changes never swap tiles; dialogs and overflow float; manual drag detaches", () => {
  const s = displays(initial, [1, 2, 3, 4], undefined, { 2: 1 });
  const clients = [1, 2, 3, 4].map(id => ({id, width: 240, height: 180}));
  const arrange = state => wm.arrange(state, clients, area, "left", 1);
  const boxes = arrange(reduce(s, {type:"raise", id:1}));
  assert.equal(boxes[1].box.x, 16);
  assert.equal(boxes[3].box.x, 354);
  assert.equal(boxes[2].tiled, false);
  assert.equal(boxes[4].tiled, false);
  const dropped = reduce(s, {type:"place", id:1, box:{x:71,y:81,width:240,height:180}});
  assert.equal(arrange(dropped)[1].box.x, 71);
  assert.equal(arrange(dropped)[1].tiled, false);
  assert.equal(arrange(reduce(dropped, {type:"tile", id:1}))[1].tiled, true);
});

test("moving a window to the trailing empty workspace keeps active and appends a new empty slot", () => {
  const s = displays(initial, [1, 2], undefined, { 2: 1 });
  assert.deepEqual(s.order, [1, 2]);
  const moved = reduce(s, { type: "move", id: 1, workspace: 2 });
  assert.equal(moved.active, 1);
  assert.equal(moved.owner[1], 2);
  assert.equal(moved.owner[2], 2);
  assert.deepEqual(moved.order, [1, 2, 3]);
});

test("restore places top-level windows with rounded geometry, modes, home monitor, and target workspace", () => {
  const s = displays(initial, [1, 2, 3], ["left", "right"], { 3: 1 });
  // Restoring window 1 to workspace index 1 on right monitor with floating box + maximized
  const restored = reduce(s, {
    type: "restore",
    id: 1,
    workspaceIndex: 1,
    output: "right",
    outputs: ["left", "right"],
    box: { x: 100.4, y: 80.6, width: 820.2, height: 610.8 },
    maximized: true,
  });
  assert.equal(restored.owner[1], restored.order[1]);
  assert.equal(restored.owner[3], restored.order[1]); // child dialog moves with family
  assert.equal(restored.monitor[1], "right");
  assert.equal(restored.home[1], "right");
  assert.deepEqual(restored.boxes[1], { x: 100, y: 81, width: 820, height: 611 });
  assert.deepEqual(restored.modes[1], { maximized: true });
  // Disconnected output preserves home without moving off current connected output
  const offline = reduce(restored, {
    type: "restore",
    id: 2,
    output: "HDMI-1",
    outputs: ["left", "right"],
    pinned: 1,
  });
  assert.equal(offline.home[2], "HDMI-1");
  assert.equal(offline.monitor[2], "left");
  assert.equal(offline.pinned[2], 1);
  // Transient dialog itself is ignored by restore
  const ignored = reduce(offline, { type: "restore", id: 3, output: "left", box: { x: 0, y: 0, width: 100, height: 100 } });
  assert.equal(ignored, offline);
});

test("reorder moves occupied workspaces while preserving window ownership, active workspace, and trailing empty slot", () => {
  let s = displays(initial, [1, 2, 3]);
  // Put window 2 on workspace 2 and window 3 on workspace 3 -> order [1, 2, 3, 4] (4 is trailing empty)
  s = reduce(s, { type: "move", id: 2, workspace: 2 });
  s = reduce(s, { type: "move", id: 3, workspace: 3 });
  assert.deepEqual(s.order, [1, 2, 3, 4]);

  // Move workspace 3 to the front (index 0)
  const front = reduce(s, { type: "reorder", workspace: 3, toIndex: 0 });
  assert.deepEqual(front.order, [3, 1, 2, 4]);
  assert.equal(front.owner[3], 3);
  assert.equal(front.owner[1], 1);
  assert.equal(front.active, 1);

  // Attempting to drag past the trailing empty slot clamps before it
  const clamped = reduce(front, { type: "reorder", workspace: 3, toIndex: 99 });
  assert.deepEqual(clamped.order, [1, 2, 3, 4]);

  // Attempting to reorder the trailing empty slot itself is a no-op
  const noop = reduce(clamped, { type: "reorder", workspace: 4, toIndex: 0 });
  assert.equal(noop, clamped);
});

test("auxiliary dialogs, file choosers, fixed-size prompts, and HUD bars float at natural bounds and resist fullscreen/maximize", () => {
  const s = displays(initial, [1, 2, 3, 4]);
  const clients = [
    { id: 1, width: 800, height: 600, appId: "xdg-desktop-portal-gtk", title: "Save File" },
    { id: 2, width: 640, height: 78, appId: "openscreen", title: "Openscreen" },
    { id: 3, width: 420, height: 220, minWidth: 420, maxWidth: 420, minHeight: 220, maxHeight: 220, appId: "brave", title: "Confirm" },
    { id: 4, width: 900, height: 700, appId: "org.gnome.Nautilus", title: "Files" },
  ];
  const arranged = wm.arrange(s, clients, area, "left", 1);
  assert.equal(arranged[1].tiled, false);
  assert.equal(arranged[1].box.width, 800);
  assert.equal(arranged[2].tiled, false);
  assert.equal(arranged[2].box.height, 78);
  assert.equal(arranged[3].tiled, false);
  assert.equal(arranged[3].box.width, 420);
  assert.equal(arranged[4].tiled, true);

  // Even if maximized is mistakenly set on a fixed-bounds dialog, frame() keeps its bounds
  const maxed = reduce(s, { type: "mode", id: 3, mode: "maximized", value: true });
  const framed = wm.frame(maxed, 3, arranged[3], area, { width: 1024, height: 768 }, clients[2]);
  assert.equal(framed.box.width, 420);
  assert.equal(framed.box.height, 220);
});

test("workspaceMode switches per-monitor per-workspace layout modes, backs up floating geometry, and leaves other monitors untouched", () => {
  let s = displays(initial, [1, 2, 3, 4]);
  const box1 = { x: 100, y: 100, width: 600, height: 500 };
  const box2 = { x: 240, y: 140, width: 520, height: 420 };
  const box3 = { x: 60, y: 90, width: 580, height: 460 };
  const box4 = { x: 150, y: 110, width: 620, height: 440 };
  s = reduce(s, { type: "place", id: 1, box: box1 });
  s = reduce(s, { type: "mode", id: 1, mode: "maximized", value: true });
  // Window 2 has no explicit boxes[2] yet (untouched floating window); window 3 has explicit box3.
  s = reduce(s, { type: "place", id: 3, box: box3 });
  // Window 4 lives on workspace 1 on the "right" monitor so we verify monitor isolation.
  s = reduce(s, { type: "monitor", id: 4, output: "right", box: box4 });
  assert.equal(wm.workspaceLayoutMode(s, 1, "left", "floating"), "floating");
  assert.equal(wm.workspaceLayoutMode(s, 1, "right", "floating"), "floating");

  // Floating -> Columns on "left": backs up left windows only; right monitor stays floating with box4 intact.
  s = reduce(s, {
    type: "workspaceMode",
    workspace: 1,
    output: "left",
    mode: "columns",
    prevMode: "floating",
    tileIds: [1, 2, 3],
    floatingBoxes: { 1: box1, 2: box2, 3: box3 },
  });
  assert.equal(wm.workspaceLayoutMode(s, 1, "left", "floating"), "columns");
  assert.equal(wm.workspaceLayoutMode(s, 1, "right", "floating"), "floating");
  assert.equal(s.boxes[1], undefined);
  assert.equal(s.boxes[2], undefined);
  assert.equal(s.boxes[3], undefined);
  assert.equal(s.modes[1]?.maximized, undefined);
  assert.deepEqual(s.boxes[4], box4);

  // Overflow 3rd window in Columns keeps its backed-up floating geometry instead of drifting.
  const colClients = [1, 2, 3].map(id => ({ id, width: 900, height: 700 }));
  const colPlaced = wm.arrange(s, colClients, area, "left", 1, true);
  assert.equal(colPlaced[1].tiled, true);
  assert.equal(colPlaced[2].tiled, true);
  assert.equal(colPlaced[3].tiled, false);
  assert.deepEqual(colPlaced[3].box, box3);

  // Columns -> Sliding Tiles on "left": preserves the original floating backup without overwriting it.
  s = reduce(s, { type: "workspaceMode", workspace: 1, output: "left", mode: "sliding", prevMode: "columns", tileIds: [1, 2, 3] });
  assert.equal(wm.workspaceLayoutMode(s, 1, "left", "floating"), "sliding");
  assert.equal(wm.workspaceLayoutMode(s, 1, "right", "floating"), "floating");
  assert.deepEqual(s.floatingBackup?.[1], { box: box1, maximized: true });
  assert.deepEqual(s.floatingBackup?.[2], { box: box2 });
  assert.deepEqual(s.floatingBackup?.[3], { box: box3 });
  assert.deepEqual(s.boxes[4], box4);

  // A new window 5 opened on "left" while in Sliding Tiles has no floatingBackup yet.
  s = displays(s, [1, 2, 3, 4, 5]);
  s = reduce(s, { type: "monitor", id: 5, output: "left" });
  const fallback5 = { x: 180, y: 120, width: 640, height: 480 };

  // Sliding Tiles -> Floating on "left": restores exact boxes + maximized state, and seeds fallback for window 5.
  s = reduce(s, {
    type: "workspaceMode",
    workspace: 1,
    output: "left",
    mode: "floating",
    prevMode: "sliding",
    tileIds: [1, 2, 3, 5],
    fallbackBoxes: { 5: fallback5 },
  });
  assert.equal(wm.workspaceLayoutMode(s, 1, "left", "floating"), "floating");
  assert.deepEqual(s.boxes[1], box1);
  assert.equal(s.modes[1]?.maximized, true);
  assert.deepEqual(s.boxes[2], box2);
  assert.deepEqual(s.boxes[3], box3);
  assert.deepEqual(s.boxes[5], fallback5);
  assert.deepEqual(s.boxes[4], box4);
  assert.equal(s.floatingBackup?.[1], undefined);
  assert.equal(s.floatingBackup?.[2], undefined);

  // "right" monitor can switch independently without touching "left".
  s = reduce(s, { type: "workspaceMode", workspace: 1, output: "right", mode: "sliding", prevMode: "floating", tileIds: [4] });
  assert.equal(wm.workspaceLayoutMode(s, 1, "right", "floating"), "sliding");
  assert.equal(wm.workspaceLayoutMode(s, 1, "left", "floating"), "floating");
  assert.equal(s.boxes[4], undefined);
  assert.deepEqual(s.boxes[1], box1);
});

test("window-session restore respects per-monitor Sliding Tiles and Columns while preserving floatingBackup for Floating", () => {
  let s = displays(initial, [1, 2, 3]);
  s = reduce(s, { type: "workspaceMode", workspace: 1, output: "left", mode: "sliding", tileIds: [1] });
  const remembered = { x: 120, y: 80, width: 880, height: 640 };

  // A remembered floating app opening on the "left" Sliding Tiles monitor stays tiled now,
  // but stashes its remembered floating box + maximized flag in floatingBackup.
  s = reduce(s, {
    type: "restore",
    id: 2,
    output: "left",
    outputs: ["left", "right"],
    box: remembered,
    maximized: true,
    tiled: false,
    defaultLayoutMode: "floating",
  });
  assert.equal(s.boxes[2], undefined);
  assert.equal(s.modes[2]?.maximized, undefined);
  assert.deepEqual(s.floatingBackup?.[2], { box: remembered, maximized: true });

  // Meanwhile, a remembered floating app opening on the "right" Floating monitor restores floating immediately.
  s = reduce(s, {
    type: "restore",
    id: 3,
    output: "right",
    outputs: ["left", "right"],
    box: remembered,
    maximized: false,
    tiled: false,
    defaultLayoutMode: "floating",
  });
  assert.deepEqual(s.boxes[3], remembered);

  // Switching "left" back to Floating restores window 2's remembered geometry + maximized flag immediately.
  s = reduce(s, { type: "workspaceMode", workspace: 1, output: "left", mode: "floating", prevMode: "sliding", tileIds: [1, 2] });
  assert.deepEqual(s.boxes[2], remembered);
  assert.equal(s.modes[2]?.maximized, true);
});

test("dock, dockActivate, undock, and restore maintain single-owner guarantee and restore floating geometry", () => {
  let s = displays(initial, [1, 2]);
  const box1 = { x: 120, y: 80, width: 640, height: 480 };
  s = reduce(s, { type: "place", id: 1, box: box1 });
  s = reduce(s, {
    type: "dock",
    id: 1,
    zoneId: "ontop-top-right",
    layer: "ontop",
    output: "left",
    activeAt: 100,
  });
  assert.equal(s.docked?.[1]?.zoneId, "ontop-top-right");
  assert.equal(s.docked?.[1]?.layer, "ontop");
  assert.equal(s.boxes[1], undefined);
  assert.deepEqual(s.floatingBackup?.[1], { box: box1 });

  // Single-owner guarantee: arrange() skips docked window 1 so only window 2 is placed on workspace 1.
  const placed = wm.arrange(s, [1, 2].map(id => ({ id, width: 400, height: 300 })), area, "left", 1, true);
  assert.equal(placed[1], undefined);
  assert.ok(placed[2]);

  // Stacking window 2 into the same dock zone and activating window 1 updates activeAt + stack.
  s = reduce(s, {
    type: "dock",
    id: 2,
    zoneId: "ontop-top-right",
    layer: "ontop",
    output: "left",
    activeAt: 200,
  });
  s = reduce(s, { type: "dockActivate", id: 1, activeAt: 300 });
  assert.equal(s.docked?.[1]?.activeAt, 300);
  assert.equal(s.stack.at(-1), 1);

  // Per-window dock opacity clamps to 0.25..1 and clears when returned to 1.
  s = reduce(s, { type: "dockOpacity", id: 1, opacity: 0.65 });
  assert.equal(s.docked?.[1]?.opacity, 0.65);
  s = reduce(s, { type: "dockOpacity", id: 1, opacity: 0.05 });
  assert.equal(s.docked?.[1]?.opacity, 0.25);
  s = reduce(s, { type: "dockOpacity", id: 1, opacity: 1 });
  assert.equal(s.docked?.[1]?.opacity, undefined);

  // Undocking window 1 onto a Floating workspace restores its original pre-dock floating box.
  s = reduce(s, { type: "undock", id: 1, defaultLayoutMode: "floating" });
  assert.equal(s.docked?.[1], undefined);
  assert.deepEqual(s.boxes[1], box1);

  // Window-session restore can re-dock an app directly into its remembered zone while preserving floatingBackup.
  s = reduce(s, {
    type: "restore",
    id: 1,
    output: "right",
    outputs: ["left", "right"],
    box: box1,
    dock: { zoneId: "desktop-top-left", layer: "desktop" },
  });
  assert.equal(s.docked?.[1]?.zoneId, "desktop-top-left");
  assert.equal(s.docked?.[1]?.layer, "desktop");
  assert.equal(s.docked?.[1]?.output, "right");
  assert.equal(s.docked?.[1]?.homeOutput, "right");
  assert.deepEqual(s.floatingBackup?.[1], { box: box1 });
});

test("monitor disconnect/reconnect returns docked windows home, respects grace hold, and preserves Sliding layout mode", () => {
  let s = displays(initial, [1, 2, 3], ["DP-3", "HDMI-A-1"]);
  const box1 = { x: 120, y: 80, width: 720, height: 520 };
  const box2 = { x: 200, y: 120, width: 640, height: 480 };
  s = reduce(s, { type: "monitor", id: 1, output: "HDMI-A-1", box: box1 });
  s = reduce(s, { type: "monitor", id: 2, output: "HDMI-A-1", box: box2 });
  s = reduce(s, { type: "monitor", id: 3, output: "DP-3", box: box2 });
  // Put HDMI-A-1 into Sliding Tiles and dock window 2 onto HDMI-A-1.
  s = reduce(s, {
    type: "workspaceMode",
    workspace: 1,
    output: "HDMI-A-1",
    mode: "sliding",
    prevMode: "floating",
    tileIds: [1, 2],
    floatingBoxes: { 1: box1, 2: box2 },
  });
  s = reduce(s, {
    type: "dock",
    id: 2,
    zoneId: "desktop-top-left",
    layer: "desktop",
    output: "HDMI-A-1",
    activeAt: 100,
  });

  // 1. During a brief disconnect grace period (e.g. HDMI/DPMS bounce), existing windows
  // and docks stay parked on HDMI-A-1 while a brand-new window (id=4) lands on DP-3.
  const duringGrace = reduce(s, {
    type: "sync",
    instance: "session",
    ids: [1, 2, 3, 4],
    outputs: ["DP-3"],
    graceOutputs: ["HDMI-A-1"],
  });
  assert.equal(duringGrace.monitor[1], "HDMI-A-1");
  assert.equal(duringGrace.docked?.[2]?.output, "HDMI-A-1");
  assert.equal(duringGrace.docked?.[2]?.homeOutput, "HDMI-A-1");
  assert.equal(duringGrace.monitor[4], "DP-3");

  // 2. After grace expires (prolonged disconnect), HDMI-A-1 windows & docks rescue to DP-3,
  // DP-3 temporarily inherits HDMI-A-1's Sliding mode without mutating DP-3's stored mode,
  // and homeOutput/floatingBackup stay intact.
  const rescued = reduce(duringGrace, {
    type: "sync",
    instance: "session",
    ids: [1, 2, 3, 4],
    outputs: ["DP-3"],
    graceOutputs: [],
  });
  assert.equal(rescued.monitor[1], "DP-3");
  assert.equal(rescued.home[1], "HDMI-A-1");
  assert.equal(rescued.docked?.[2]?.output, "DP-3");
  assert.equal(rescued.docked?.[2]?.homeOutput, "HDMI-A-1");
  assert.deepEqual(wm.effectiveWorkspaceLayoutMode(rescued, 1, "DP-3", "floating"), {
    mode: "sliding",
    sourceOutput: "HDMI-A-1",
  });
  assert.equal(wm.workspaceLayoutMode(rescued, 1, "DP-3", "floating"), "floating");

  // 3. When HDMI-A-1 turns back on, both Sliding windows and docked windows snap back to HDMI-A-1
  // and DP-3 cleanly reverts to Floating.
  const reconnected = reduce(rescued, {
    type: "sync",
    instance: "session",
    ids: [1, 2, 3, 4],
    outputs: ["DP-3", "HDMI-A-1"],
  });
  assert.equal(reconnected.monitor[1], "HDMI-A-1");
  assert.equal(reconnected.docked?.[2]?.output, "HDMI-A-1");
  assert.equal(reconnected.docked?.[2]?.homeOutput, "HDMI-A-1");
  assert.deepEqual(reconnected.floatingBackup?.[1], { box: box1 });
  assert.deepEqual(wm.effectiveWorkspaceLayoutMode(reconnected, 1, "HDMI-A-1", "floating"), {
    mode: "sliding",
    sourceOutput: "HDMI-A-1",
  });
  assert.deepEqual(wm.effectiveWorkspaceLayoutMode(reconnected, 1, "DP-3", "floating"), {
    mode: "floating",
    sourceOutput: "DP-3",
  });

  // 4. Legacy self-heal: a pre-fix docked entry whose output drifted to DP-3 while home is HDMI-A-1
  // automatically snaps back to HDMI-A-1 on sync once HDMI-A-1 is connected.
  const legacyDrifted = {
    ...reconnected,
    docked: {
      2: { zoneId: "desktop-top-left", layer: "desktop", output: "DP-3", activeAt: 100 },
    },
  };
  const healed = reduce(legacyDrifted, {
    type: "sync",
    instance: "session",
    ids: [1, 2, 3, 4],
    outputs: ["DP-3", "HDMI-A-1"],
  });
  assert.equal(healed.docked?.[2]?.output, "HDMI-A-1");
  assert.equal(healed.docked?.[2]?.homeOutput, "HDMI-A-1");
});
