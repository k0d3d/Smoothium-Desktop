import test from "node:test";
import assert from "node:assert/strict";
import {panelLayout, sheet} from "./panelLayout.ts";

test("four islands centre as one and the sheet clears the rim",()=>{
  const rail = panelLayout(1920,1080,4);
  assert.deepEqual(rail.groups.map(g=>[g.x,g.y,g.height]),[
    [1860,226,100],[1860,338,196],[1860,546,52],[1860,610,244]]);
  const box = sheet(rail,"quick",392,480);
  assert.equal(box.x+box.width,1848);
  assert.equal(box.y,540);
  assert.equal(panelLayout(1280,720,4).groups[0].y,46);
});

test("pressure keeps a whole clock, an overflow path and the safe frame",()=>{
  for (let h=160;h<=1200;h+=7) {
    const rail=panelLayout(1024,h,30);
    assert.ok(rail.groups.every(g=>g.y>=8 && g.y+g.height<=h-8));
    const keys=rail.groups.flatMap(g=>g.keys);
    assert.ok(keys.includes("calendar"));
    assert.ok(keys.includes("more") || keys.includes("overflow"));
  }
});

test("horizontal and free placements flip toward available space",()=>{
  const top=panelLayout(1280,720,4,{edge:"top",align:"end"});
  assert.equal(top.groups[0].x,644);
  assert.equal(sheet(top,"quick",392,440).y,72);
  const free=panelLayout(1280,720,4,{edge:"free",x:40,y:10});
  assert.equal(sheet(free,"apps",392,440).x,104);
});

test("short displays fold radios into Quick before overflowing apps",()=>{
  const rail=panelLayout(1024,576,10);
  assert.equal(rail.visible,4);
  assert.deepEqual(rail.groups[1].keys,["app:0","app:1","app:2","app:3","overflow"]);
  assert.deepEqual(rail.groups[3].keys,["quick","calendar"]);
});

test("slim rail has equal inner margins and sits closer to the edge",()=>{
  const rail=panelLayout(1920,1080,4);
  const group=rail.groups[0];
  assert.equal(rail.thickness,52);
  assert.equal(rail.padding,6);
  assert.equal(rail.clearance,8);
  assert.equal(1920-(group.x+group.width),8);
  const cellX=group.x+rail.padding;
  assert.equal(cellX-group.x,group.x+group.width-(cellX+40));
});
