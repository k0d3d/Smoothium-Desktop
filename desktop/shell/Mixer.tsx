import { useEffect, useMemo, useState } from "react";
import { Group, Image, Text } from "smoothium";
import { audioNodes } from "../policy/mixer.js";
import { iconFile } from "../system/applications.js";
import { debounced, follow, latestOnly, run } from "../system/source.js";
import { color, type } from "../ui/tokens.js";
import { Level, Row } from "./PanelParts.js";

type Nodes=ReturnType<typeof audioNodes>;

function Channel({node}:{node:Nodes[number]}) {
  const [level,setLevel]=useState(node.volume);
  useEffect(()=>setLevel(node.volume),[node.volume]);
  const send=useMemo(()=>latestOnly((v:number)=>run("wpctl",["set-volume",node.id,v.toFixed(3)])),[node.id]);
  return <Level y={48} value={level} muted={node.muted} icon={node.muted ? "status/audio-volume-muted" :
    node.kind==="Input" ? "devices/audio-input-microphone" : "status/audio-volume-high"}
    change={v=>{setLevel(v);send(v);}} detail={()=>void run("wpctl",["set-mute",node.id,"toggle"])} muteButton/>;
}

export function useMixer(visible:boolean) {
  const [apps,setApps]=useState(false);
  const [nodes,setNodes]=useState<Nodes>([]);
  useEffect(()=>{
    if (!visible) return;
    let generation=0;
    const refresh=debounced(async()=>{
      const request=++generation;
      const [graph,sink,source]=await Promise.all([run("pw-dump",[]),run("wpctl",["inspect","@DEFAULT_AUDIO_SINK@"]),
        run("wpctl",["inspect","@DEFAULT_AUDIO_SOURCE@"])]);
      if (generation!==request) return;
      try { setNodes(audioNodes(JSON.parse(graph || "[]"),sink ?? "",source ?? "")); }
      catch { setNodes([]); }
    },100);
    refresh();
    const stop=follow("pw-mon",["-N"],line=>{if (/^(changed|added|removed):/.test(line)) refresh();});
    return ()=>{generation++;refresh.cancel();stop();};
  },[visible]);
  if (!visible) return {height:0,page:"",body:null};
  let y=56;
  const sections=(apps ? ["Applications"] : ["Output","Input"]).map(kind=>{
    const top=y;
    const list=nodes.filter(n=>n.kind===kind);
    y+=36;
    const rows=list.map(node=>{
      const at=y-top;
      const showLevel=node.active || apps;
      y+=showLevel ? 96 : 48;
      const src=apps && node.icon && iconFile(node.icon);
      return <Group key={node.id} y={at}>
        {apps ? <>
          {src && <Image src={src} width={32} height={32} fit="contain"/>}
          <Text x={src ? 44 : 0} y={8} width={300} maxLines={1} {...type.label} color={color.text}>{node.name}</Text>
        </> : <Row y={0} label={node.name} active={node.active} press={()=>void run("wpctl",["set-default",node.id])}/>}
        {showLevel && <Channel node={node}/>}
      </Group>;
    });
    if (!rows.length) y+=40;
    return <Group key={kind} y={top}>
      <Text y={6} {...type.title} color={color.text}>{kind}</Text>
      {rows.length ? rows : <Text y={40} {...type.body} color={color.textSecondary}>
        {apps ? "No applications playing audio" : "No devices available"}</Text>}
    </Group>;
  });
  return {height:y,page:apps ? "streams" : "devices",body:<>
    <Row y={0} width={168} label="Devices" active={!apps} press={()=>setApps(false)}/>
    <Row y={0} x={176} width={168} label="Applications" active={apps} press={()=>setApps(true)}/>
    {sections}
  </>};
}
