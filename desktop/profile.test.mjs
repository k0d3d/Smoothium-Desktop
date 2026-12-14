import test from "node:test";
import assert from "node:assert/strict";

test("custom gaps, split and snap distance agree with the divider after changing presets", async () => {
  process.env.DESKTOP_OPTIONS = JSON.stringify({tiling:{innerGap:6,outerGap:12,ratios:[0.5],edge:4,auto:true}});
  const wm = await import("./policy/workspaces.ts?profile");
  const area = {x:0,y:32,width:1030,height:724};
  const [left,right] = wm.tiles(area,2);
  assert.deepEqual(left,{x:12,y:44,width:500,height:700});
  assert.equal(right.x,518);
  assert.equal(wm.divider(area,512),0.5);
  assert.equal(wm.edge(area,8,90),null);
  assert.equal(wm.edge(area,4,90),0);
});
