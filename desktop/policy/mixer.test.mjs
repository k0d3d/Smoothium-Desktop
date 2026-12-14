import test from "node:test";
import assert from "node:assert/strict";
import { audioNodes } from "./mixer.ts";

test("mixer includes Bluetooth filter routes, separates playback from capture and converts linear gain",()=>{
  const graph=["Audio/Source","Stream/Output/Audio","Stream/Input/Audio","Audio/Sink","Video/Source"].map((kind,id)=>({
    id,type:"PipeWire:Interface:Node",info:{props:{"media.class":kind,"node.description":"Headset"},
      params:{Props:[{channelVolumes:[.125,.125],mute:true}]}}
  }));
  const nodes=audioNodes(graph,"id 3, type Node","id 0, type Node");
  assert.deepEqual(nodes.map(n=>[n.kind,n.active,n.volume,n.muted]),[
    ["Input",true,.5,true],["Applications",false,.5,true],["Output",true,.5,true]]);
});
