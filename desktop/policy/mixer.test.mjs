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

test("mixer lists real Bluetooth endpoints, skips loopback filters and maps the default back to the endpoint",()=>{
  const node=(id, mediaClass, props, volume=.5)=>({
    id, type:"PipeWire:Interface:Node",
    info:{props:{"media.class":mediaClass,"node.description":"kora strom",...props},
      params:{Props:[{channelVolumes:[volume*volume*volume],mute:false}]}},
  });
  const graph=[
    node(46,"Audio/Source/Internal",{"node.name":"bluez_input.44_72_74_A0_14_E8.0"},.64),
    node(173,"Audio/Source",{"node.name":"bluez_input.44:72:74:A0:14:E8",
      "bluez5.loopback":true,"filter.smart":true,"node.group":"loopback-1","node.driver-id":46},1),
    node(175,"Audio/Sink/Internal",{"node.name":"bluez_output.44_72_74_A0_14_E8.1"},.87),
    node(176,"Audio/Sink",{"node.name":"bluez_output.44:72:74:A0:14:E8",
      "filter.smart":true,"node.group":"loopback-2","node.driver-id":175},1),
  ];
  const nodes=audioNodes(graph,"id 176, type Node","id 173, type Node");
  assert.deepEqual(nodes.map(n=>[n.id,n.kind,n.active]),[
    ["46","Input",true],["175","Output",true]]);
  assert.ok(Math.abs(nodes[0].volume-.64)<.001);
  assert.ok(Math.abs(nodes[1].volume-.87)<.001);
});

test("a directly selected real endpoint still reads as active",()=>{
  const graph=[{
    id:46,type:"PipeWire:Interface:Node",
    info:{props:{"media.class":"Audio/Source/Internal","node.description":"Phone","node.name":"bluez_input.x"},
      params:{Props:[{channelVolumes:[.25],mute:false}]}},
  }];
  const nodes=audioNodes(graph,"id 0, type Node","id 46, type Node");
  assert.equal(nodes[0].active,true);
});
