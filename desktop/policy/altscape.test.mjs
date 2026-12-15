import test from "node:test";
import assert from "node:assert/strict";
import { appLabel, cells, layouts, matches, ordered, slice } from "./altscape.ts";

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
  frame:{x:i*.25,y:.2,width:.4,height:.6}}));

test("scope uses workspace identity, including unfocused siblings, and frontmost first", () => {
  const ids=scope=>ordered(clients,[1,2,3],4,scope).map(w=>w.id);
  assert.deepEqual(ids("all"),[3,2,1]);
  assert.deepEqual(ids("other"),[3]);
  assert.deepEqual(ids("current"),[2,1]);
  assert.deepEqual(ids(7),[3]);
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
