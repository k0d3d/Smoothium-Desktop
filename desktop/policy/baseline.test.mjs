import test from "node:test";
import assert from "node:assert/strict";
import {initial, reduce, arrange} from "./workspaces.ts";

test("baseline overrides captured extras but preserves theme and lock policy", async () => {
  process.env.DESKTOP_BASELINE = "1";
  process.env.DESKTOP_OPTIONS = JSON.stringify({dock:{visible:true}, panel:{cpu:true,windowButtons:true,
    edge:"top", size:56, paddingStart:8, margin:6},
    session:{stayAwake:true,lockOnSleep:true},theme:{glass:true,accent:"#abcdef"}});
  process.env.DESKTOP_CONFIG = "/nonexistent/smoothium/desktop.json";
  const s = await import("../settings.ts?baseline-panel");
  assert.equal(s.dockReserve, 66);
  assert.equal(s.panel.cpu || s.panel.windowButtons || s.session.stayAwake || s.switcher.trackUsage, false);
  assert.equal(s.panel.edge, "top");
  assert.equal(s.panel.size, 56);
  assert.equal(s.panel.paddingStart, 8);
  assert.equal(s.panel.margin, 6);
  assert.equal(s.session.lockOnSleep,true);
  assert.equal(s.theme.accent,"#abcdef");
});

test("baseline floats even a previously pinned client without destroying its saved pin", () => {
  const state = reduce(reduce(initial,{type:"sync",ids:[1],outputs:["A"],instance:"x"}),{type:"snap",id:1,side:0});
  const p = arrange(state,[{id:1,width:400,height:300}],{x:0,y:32,width:1200,height:800},"A",1,false);
  assert.deepEqual(p[1],{tiled:false,box:{x:400,y:282,width:400,height:300}});
  assert.equal(state.pinned[1],0);
});
