import { useEffect, useMemo, useState } from "react";
import { Group, Image, Text } from "smoothium";
import { audioNodes } from "../policy/mixer.js";
import { iconFile } from "../system/applications.js";
import {
  rememberedAudioDevice,
  setAudioDeviceDefault,
  setAudioDeviceVolume,
  toggleAudioDeviceMute,
} from "../system/sound.js";
import { coalesced, follow, latestOnly, run } from "../system/source.js";
import { color, type } from "../ui/tokens.js";
import { Action, Level, Row } from "./PanelParts.js";

type Nodes=ReturnType<typeof audioNodes>;

function Channel({node}:{node:Nodes[number]}) {
  const [level,setLevel]=useState(node.volume);
  useEffect(()=>setLevel(node.volume),[node.volume]);
  const deviceKind = node.kind === "Input" ? "source" : node.kind === "Output" ? "sink" : null;
  const send=useMemo(()=>latestOnly((v:number)=>{
    if (deviceKind) {
      setAudioDeviceVolume(node.id,node.nodeName,deviceKind,node.name,v);
      return Promise.resolve(null);
    }
    return run("wpctl",["set-volume",node.id,v.toFixed(3)]);
  }),[node.id,node.nodeName,node.name,deviceKind]);
  return <Level y={48} value={level} muted={node.muted} icon={node.muted ? "status/audio-volume-muted" :
    node.kind==="Input" ? "devices/audio-input-microphone" : "status/audio-volume-high"}
    change={v=>{setLevel(v);send(v);}}
    detail={()=>{
      if (deviceKind) toggleAudioDeviceMute(node.id,node.nodeName,deviceKind,node.name,node.muted);
      else void run("wpctl",["set-mute",node.id,"toggle"]);
    }}
    muteButton/>;
}

let cachedNodes: Nodes = [];

export function useMixer(visible:boolean) {
  const [apps,setApps]=useState(false);
  const [nodes,setNodes]=useState<Nodes>(() => cachedNodes);
  const [ready,setReady]=useState(() => cachedNodes.length > 0);
  const refreshRef = useMemo(() => ({ current: () => {} }), []);
  useEffect(()=>{
    if (!visible) return;
    let generation=0;
    const refresh=coalesced(async()=>{
      const request=++generation;
      const [graph,sink,source]=await Promise.all([run("pw-dump",[]),run("wpctl",["inspect","@DEFAULT_AUDIO_SINK@"]),
        run("wpctl",["inspect","@DEFAULT_AUDIO_SOURCE@"])]);
      if (generation!==request || !graph) return;
      try {
        const found=audioNodes(JSON.parse(graph),sink ?? "",source ?? "");
        // A transient pw-dump failure must not blank a known-good device list.
        if (found.length) {
          cachedNodes = found;
          setNodes(found);
        }
        setReady(true);
      } catch { /* keep the last successful enumeration */ }
    },100);
    refreshRef.current = refresh;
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
      const deviceKind = node.kind === "Input" ? "source" : "sink";
      const saved = !apps ? rememberedAudioDevice(node.nodeName) : undefined;
      const previewLevel = saved?.volume ?? node.volume;
      const previewMuted = saved?.muted ?? node.muted;
      const badge = previewLevel === undefined ? "" : previewMuted ? "Muted" : `${Math.round(previewLevel * 100)}%`;
      return <Group key={node.id} y={at}>
        {apps ? <>
          {src && <Image src={src} width={32} height={32} fit="contain"/>}
          <Text x={src ? 44 : 0} y={8} width={300} maxLines={1} {...type.label} color={color.text}>{node.name}</Text>
        </> : (
          <Action x={0} y={0} width={344} height={40} active={node.active}
            press={()=>{
              setNodes(prev => prev.map(item =>
                item.kind === node.kind ? { ...item, active: item.id === node.id } : item
              ));
              void setAudioDeviceDefault(node.id,deviceKind,node.nodeName,node.volume,node.muted).then(() => {
                refreshRef.current();
              });
            }}>
            <Text x={14} y={12} width={badge && !showLevel ? 252 : 316} maxLines={1} {...type.label}
              color={color.text} interactive={false}>{node.active ? "✓  " : ""}{node.name}</Text>
            {badge && !showLevel && (
              <Text x={270} y={13} width={60} align="end" maxLines={1} {...type.caption} font={type.mono}
                color={previewMuted ? color.textMuted : color.textSecondary} interactive={false}>
                {badge}
              </Text>
            )}
          </Action>
        )}
        {showLevel && <Channel node={node}/>}
      </Group>;
    });
    if (!rows.length) y+=40;
    return <Group key={kind} y={top}>
      <Text y={6} {...type.title} color={color.text}>{kind}</Text>
      {rows.length ? rows : <Text y={40} {...type.body} color={color.textSecondary}>
        {apps ? "No applications playing audio" : ready ? "No devices available" : "Loading devices…"}</Text>}
    </Group>;
  });
  return {height:y,page:apps ? "streams" : "devices",body:<>
    <Row y={0} width={168} label="Devices" active={!apps} press={()=>setApps(false)}/>
    <Row y={0} x={176} width={168} label="Applications" active={apps} press={()=>setApps(true)}/>
    {sections}
  </>};
}
