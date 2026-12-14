import { useState } from "react";
import {
  acceptShare, cancelShare, Rect, Screen, Text, useKeyboardGrab, useOutputs, useWindows,
  type OutputInfo, type ShareInfo,
} from "smoothium";
import { sources } from "../policy/shareSources.js";
import { placement } from "../settings.js";

function Request({request,output}: {request:ShareInfo;output:OutputInfo}) {
  const choices = sources(request.types,useOutputs(),useWindows());
  const [selected,select] = useState("");
  const choice = choices.find(c=>c.key===selected);
  const index = choices.findIndex(c=>c.key===selected);
  const rows = Math.max(1,Math.min(8,Math.floor((output.height-200)/44)));
  const first = Math.max(0,index-rows+1);
  const width = Math.min(492,output.width-32);
  const height = 154+rows*44;
  function move(delta:number) {
    select(choices[Math.max(0,Math.min(choices.length-1,index+delta))]?.key ?? "");
  }
  function share() {
    if (choice) acceptShare(request.id,choice.source);
  }
  useKeyboardGrab(({pressed,key})=>{
    if (!pressed) return;
    if (key==="Escape") cancelShare(request.id);
    if (key==="Up" || key==="Down") move(key==="Up"?-1:1);
    if (key==="Return") share();
  });
  return <>
    <Rect width={output.width} height={output.height} fill="#00000088" onPointerDown={()=>cancelShare(request.id)} />
    <Rect x={(output.width-width)/2} y={(output.height-height)/2} width={width} height={height}
      radius={20} fill="#282830" onWheel={e=>move(Math.sign(e.delta))}>
      <Text x={20} y={16} size={19} weight={700} color="white">Choose what to share</Text>
      <Text x={20} y={46} width={width-40} maxLines={1} size={14} color="#c5c5da">
        {request.app || "An application"} is requesting screen sharing
      </Text>
      {!choices.length && <Text x={20} y={88} size={14} color="white">No available sources</Text>}
      {choices.slice(first,first+rows).map((item,i)=>
        <Rect key={item.key} x={16} y={78+i*44} width={width-32} height={40} radius={10}
          fill={item===choice?"#386bb0":"#3a3a46"} onPointerDown={()=>select(item.key)}>
          <Text x={10} y={10} width={width-52} maxLines={1} size={14} color="white" interactive={false}>{item.label}</Text>
        </Rect>)}
      <Rect x={16} y={height-56} width={106} height={38} radius={19} fill="#444450" onPointerDown={()=>cancelShare(request.id)}>
        <Text y={9} width={106} align="center" size={14} color="white" interactive={false}>Cancel</Text>
      </Rect>
      <Rect x={width-122} y={height-56} width={106} height={38} radius={19} fill={choice?"#386bb0":"#363641"}
        onPointerDown={share}>
        <Text y={9} width={106} align="center" size={14} color={choice?"white":"#90909a"} interactive={false}>Share</Text>
      </Rect>
    </Rect>
  </>;
}

export function SharePicker({shares,output}: {shares:readonly ShareInfo[];output:OutputInfo}) {
  const pending = shares.find(s=>s.source===null);
  const running = shares.filter(s=>s.source!==null);
  if (!shares.length) return null;
  return <Screen output={output.name}>
    {!!running.length && <Rect x={output.width/2-110} y={placement.edge==="top" ? 92 : 16} width={220} height={32} radius={12} fill="#b6283f"
      onPointerDown={()=>running.forEach(s=>cancelShare(s.id))}>
      <Text width={220} y={7} size={14} weight={600} color="white" align="center" interactive={false}>
        {running.length===1?"Stop sharing":`Stop all sharing (${running.length})`}
      </Text>
    </Rect>}
    {pending && <Request key={pending.id} request={pending} output={output} />}
  </Screen>;
}
