import test from "node:test";
import assert from "node:assert/strict";
import * as dock from "./dockModel.ts";

const apps = [
  {id:"org.gnome.Nautilus",name:"Files",wmClass:"Nautilus"},
  {id:"code_code",name:"Code",wmClass:"Code"},
  {id:"foot",name:"Terminal"},
];

test("GNOME favorites retain order, spaces and embedded desktop suffixes", () => {
  assert.deepEqual(dock.favorites("['Files Here.desktop', 'ai.opencode.desktop.desktop', 'foot.desktop']"),
    ["Files Here","ai.opencode.desktop","foot"]);
  assert.deepEqual(dock.favorites("@as []"), []);
});
test("favorites and running windows merge by exact ID and WM class across workspaces", () => {
  const windows = [
    {id:1, appId:"code"}, {id:2, appId:"code_code"}, {id:3, appId:"foot"},
    {id:4, appId:""}, {id:5,appId:""},
  ];
  const items = dock.entries(apps,["missing","code_code","org.gnome.Nautilus","code_code"],windows);
  assert.deepEqual(items.map(item=>item.ids),[[1,2],[],[3],[4],[5]]);
  assert.equal(items[1].name,"Files");
  assert.equal(items[2].name,"Terminal");
  assert.equal(dock.cycle(items[0].ids,1),2);
  assert.equal(dock.cycle(items[0].ids,2),1);
});
test("short displays scroll rather than hiding running applications", () => {
  const range = dock.range(42, 660, 100);
  assert.equal(range.start+range.count,42);
  assert.ok(range.count*range.step<=660 && range.step>=22);
  assert.equal(dock.range(10,660,10).start,0);
});
test("Snap and Wayland app_ids merge into pinned desktop entries", () => {
  const snapApps = [
    ...apps,
    {id:"brave_brave",name:"Brave Web Browser",wmClass:"brave-browser",exec:"/snap/bin/brave %U"},
  ];
  const items = dock.entries(snapApps, ["brave_brave"], [{id:10, appId:"brave", title:"Brave"}]);
  assert.equal(items.length, 1);
  assert.equal(items[0].key, "brave_brave");
  assert.deepEqual(items[0].ids, [10]);
});
test("month grid starts Monday and accounts for leap February", () => {
  const days = dock.monthDays(2024,1);
  assert.equal(days[3],1);
  assert.equal(days.at(-1),29);
  assert.equal(dock.monthDays(2025,1).at(-1),28);
});
