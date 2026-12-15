import test from "node:test";
import assert from "node:assert/strict";
import {panelLayout, sheet} from "./panelLayout.ts";

test("plugin cells participate in layout and fold into More on small outputs",()=>{
  const keys=["plugin:a","plugin:b"];
  const normal=panelLayout(1920,1080,2,{}, {},keys);
  assert.ok(normal.groups.some(g=>keys.every(key=>g.keys.includes(key))));
  const tiny=panelLayout(1024,170,8,{}, {},keys);
  assert.ok(tiny.groups.flatMap(g=>g.keys).includes("more"));
  assert.ok(tiny.groups.every(g=>g.y>=4 && g.y+g.height<=166));
});

test("four islands centre as one and the sheet clears the rim",()=>{
  const rail = panelLayout(1920,1080,4);
  // Multi-item pill islands include +8px cap clearance at each end; single-item islands stay 48x48 circles.
  assert.deepEqual(rail.groups.map(g=>[g.x,g.y,g.height]),[
    [1868,242,48],[1868,302,208],[1868,522,48],[1868,582,256]]);
  const box = sheet(rail,"quick",392,480);
  assert.equal(box.x+box.width,1856);
  assert.equal(box.y,518);
  assert.equal(panelLayout(1280,720,4).groups[0].y,62);
});

test("pressure keeps a whole clock, an overflow path and the safe frame",()=>{
  for (let h=160;h<=1200;h+=7) {
    const rail=panelLayout(1024,h,30);
    assert.ok(rail.groups.every(g=>g.y>=4 && g.y+g.height<=h-4));
    const keys=rail.groups.flatMap(g=>g.keys);
    assert.ok(keys.includes("calendar"));
    assert.ok(keys.includes("more") || keys.includes("overflow"));
  }
});

test("horizontal and free placements flip toward available space",()=>{
  const top=panelLayout(1280,720,4,{edge:"top",align:"end"});
  assert.equal(top.groups[0].x,680);
  assert.equal(sheet(top,"quick",392,440).y,64);
  const free=panelLayout(1280,720,4,{edge:"free",x:40,y:10});
  assert.equal(sheet(free,"apps",392,440).x,100);
});

test("short displays fold radios into Quick before overflowing apps",()=>{
  const rail=panelLayout(1024,576,10);
  assert.equal(rail.visible,5);
  assert.deepEqual(rail.groups[1].keys,["app:0","app:1","app:2","app:3","app:4","overflow"]);
  assert.deepEqual(rail.groups[3].keys,["quick","calendar"]);
});

test("slim rail has equal inner margins and sits closer to the edge",()=>{
  const rail=panelLayout(1920,1080,4);
  const group=rail.groups[0];
  assert.equal(rail.thickness,48);
  assert.equal(rail.paddingStart,4);
  assert.equal(rail.paddingEnd,4);
  assert.equal(rail.margin,4);
  assert.equal(1920-(group.x+group.width),4);
  const cellX=group.x+rail.paddingStart;
  assert.equal(cellX-group.x,group.x+group.width-(cellX+rail.target));
});

test("panel size, icon size and horizontal top/bottom spacing come from settings",()=>{
  const metrics={size:56,iconSize:24,paddingStart:8,paddingEnd:4,margin:6};
  const side=panelLayout(1920,1080,1,{edge:"right"},metrics);
  const g=side.groups[1];
  assert.equal(g.width,56);
  assert.equal(g.x+56,1920-6);
  assert.equal(g.x+8+side.target+4,g.x+56);
  const top=panelLayout(1280,720,1,{edge:"top"},metrics);
  const t=top.groups[1];
  assert.equal(t.height,56);
  assert.equal(t.y,6);
  assert.equal(top.horizontal,true);
  assert.equal(t.y+8+top.target+4,t.y+56);
  assert.equal(side.target,44);
  assert.equal(top.target,44);
});
