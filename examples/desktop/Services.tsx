import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { useEffect, useRef, useState } from "react";
import {
  Group, Image, Rect, Screen, Shortcut, Text, useClipboard, useKeyboardGrab, usePersistentState,
  type OutputInfo, type StagePointerEvent,
} from "proscenium";
import { Icon } from "proscenium/ui";
import { iconFile } from "../lib/system/applications.js";
import {
  absorb, clearHistory, dismiss, dismissAll, forget, invoke, setFullscreen,
  setQuiet, useHistory, useNotices, type Notice,
} from "../omarchy/system/notifications.js";
import { useBattery } from "../lib/system/battery.js";
import { useVolume } from "../lib/system/sound.js";
import { useNetwork } from "../omarchy/system/network.js";
import { useBluetoothStatus } from "../omarchy/system/bluetooth.js";
import watcher from "./indicators.py?url";
import { baseline, bar, panel, session, dockReserve } from "./settings.js";
import * as tokens from "./ui/tokens.js";
import { popupReveal } from "./ui/motion.js";

interface Props {
  output: OutputInfo;
  popup: string | null;
  open: (name: string | null) => void;
  active: boolean;
  fullscreen: boolean;
}

interface Indicator { key: string; title: string; icon: string }

function Indicators({width}: {width:number}) {
  const [items,setItems] = useState<Indicator[]>([]);
  const [offset,setOffset] = useState(0);
  const [hover,setHover] = useState("");
  const pipe = useRef<ReturnType<typeof spawn> | null>(null);
  useEffect(() => {
    const child = spawn("/usr/bin/python3",["-I",watcher],{stdio:["pipe","pipe","inherit"]});
    child.on("error",()=>console.warn("Status notifier unavailable"));
    child.stdin.on("error",()=>{});
    pipe.current = child;
    const lines = createInterface({input:child.stdout});
    lines.on("line",line => setItems(JSON.parse(line)));
    child.on("exit",()=>{ if (pipe.current===child) setItems([]); });
    return () => { pipe.current=null; lines.close(); child.stdin.end(); child.kill(); };
  },[]);
  const count = Math.max(0,Math.floor((width/2-426)/26));
  const start = Math.min(offset,Math.max(0,items.length-count));
  return items.slice(start,start+count).map((item,i) => {
    const src = iconFile(item.icon);
    return <Rect key={item.key} x={width-342-i*26} width={26} height={32} opacity={panel.indicatorOpacity/255}
      onPointerEnter={()=>setHover(item.key)} onPointerLeave={()=>setHover("")}
      onWheel={e=>setOffset(Math.max(0,start+Math.sign(e.delta)))}
      onPointerDown={e=>pipe.current?.stdin?.write(JSON.stringify({
        key:item.key,menu:e.button===273,x:Math.round(e.screenX),y:Math.round(e.screenY),
      })+"\n")}>
      {src ? <Image src={src} x={4} y={7} width={18} height={18} fit="contain" interactive={false}/> :
        <Text width={26} y={7} size={14} align="center" color="white" interactive={false}>{item.title[0]}</Text>}
      {hover===item.key && <Rect x={-77} y={36} width={180} height={30} radius={9} fill="#30303b" interactive={false}>
        <Text x={8} y={6} width={164} maxLines={1} size={13} color="white" align="center" interactive={false}>{item.title}</Text>
      </Rect>}
    </Rect>;
  });
}

function Clipboard({width,height,done}: {width:number;height:number;done:()=>void}) {
  const {history,copy,clear} = useClipboard();
  const [query,setQuery] = useState("");
  const [index,setIndex] = useState(0);
  const list = history.filter(s=>s.toLowerCase().includes(query.toLowerCase()));
  const selected = Math.max(0,Math.min(index,list.length-1));
  const rows = Math.max(1,Math.min(8,Math.floor((height-180)/46)));
  const first = Math.max(0,selected-rows+1);
  const w = Math.min(width-40,520);
  function choose(text?:string) {
    if (text===undefined) return;
    copy(text);
    done();
  }
  useKeyboardGrab(({key,text,pressed,modifiers})=>{
    if (!pressed) return;
    if (key==="Return") return choose(list[selected]);
    if (key==="Escape") return done();
    if (key==="Up" || key==="Down") return setIndex(Math.max(0,Math.min(list.length-1,selected+(key==="Up"?-1:1))));
    if (key==="BackSpace") setQuery(Array.from(query).slice(0,-1).join(""));
    else if (text && text>=" " && !modifiers.some(m=>m!=="shift")) setQuery(query+text);
    else return;
    setIndex(0);
  });
  return <Rect {...popupReveal(0.5, 0)} x={(width-w)/2} y={bar+16} width={w} height={114+rows*46}
    radius={tokens.radius.rail} fill={tokens.glassFill} blur={tokens.blur || undefined}
    border={tokens.border} shadow={tokens.elevation.popup}
    onWheel={e=>setIndex(Math.max(0,Math.min(list.length-1,selected+Math.sign(e.delta))))}>
    <Text x={18} y={14} {...tokens.type.title} color={tokens.color.text}>Clipboard history</Text>
    <Text x={w-108} y={16} {...tokens.type.caption} color={tokens.color.accent}
      onPointerDown={()=>{clear();setIndex(0);}}>Clear history</Text>
    <Rect x={12} y={44} width={w-24} height={36} radius={tokens.radius.control} fill={tokens.color.surface}>
      <Text x={12} y={9} {...tokens.type.body} color={tokens.color.text} width={w-52} maxLines={1}>
        {query || "Type to filter · Enter to copy"}</Text>
    </Rect>
    {!list.length && <Text y={109} width={w} align="center" size={14} color="#bebecd">
      {query ? "No matches" : "No text copied this session"}
    </Text>}
    {list.slice(first,first+rows).map((s,i)=><Rect key={i} x={12} y={94+i*46} width={w-24} height={42}
      radius={9} fill={i+first===selected?"#385782":"#32323b"} onPointerDown={()=>choose(s)}>
      <Text x={12} y={10} size={14} width={w-48} maxLines={1} color="white" interactive={false}>
        {s.slice(0,250).replace(/\s+/g," ")}
      </Text>
    </Rect>)}
  </Rect>;
}

function Card({notice,x,y,remove,live}: {notice:Notice;x:number;y:number;remove:()=>void;live?:number}) {
  const actions = live===undefined ? [] : notice.actions?.slice(0,2) ?? [];
  const activate = () => {
    if (notice.hasDefault && live!==undefined) invoke(live,"default");
    else if (live!==undefined) dismiss(live);
  };
  return <Rect x={x} y={y} width={360} height={actions.length ? 120 : 86} radius={15} fill="#353541"
    onPointerDown={(e:StagePointerEvent)=>e.button===273 ? remove() : activate()}>
    <Text x={14} y={10} width={294} maxLines={1} color="#b7cafa" size={12} interactive={false}>
      {notice.app || "Desktop"} · {new Date(notice.at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}
    </Text>
    <Text x={14} y={30} width={308} maxLines={1} size={15} weight={700} color="white" interactive={false}>{notice.title}</Text>
    <Text x={14} y={54} width={332} maxLines={1} size={13} color="#e1e1ed" interactive={false}>{notice.body ?? ""}</Text>
    <Rect x={320} y={6} width={32} height={32} onPointerDown={e=>{e.stopPropagation();remove();}}>
      <Text width={32} y={3} align="center" size={19} color="white" interactive={false}>×</Text>
    </Rect>
    {actions.map((a,i)=><Rect key={a.key} x={12+i*170} y={80} width={164} height={30} radius={10} fill="#505063"
      onPointerDown={e=>{e.stopPropagation();invoke(live!,a.key);}}>
      <Text x={6} y={6} width={152} maxLines={1} align="center" size={13} color="white" interactive={false}>{a.label}</Text>
    </Rect>)}
  </Rect>;
}

export function Services({output,popup,open,active,fullscreen}: Props) {
  const {width,height} = output;
  const [quiet,changeQuiet] = usePersistentState("desktop.quiet",false);
  const notices = useNotices();
  const history = useHistory();
  const [offset,setOffset] = useState(0);
  const rows = Math.max(1, Math.min(6,Math.floor((height-144)/94)));
  // The same cluster Panel draws, so the two buttons sit right beside it.
  const battery = useBattery();
  const volume = useVolume();
  const bluetooth = useBluetoothStatus();
  useNetwork();
  const count = 1 + (bluetooth === "on" ? 1 : 0) + (volume ? 1 : 0) + (battery ? 1 : 0);
  const statusWidth = Math.max(120, 12 + (battery && panel.batteryPercent ? 46 : 0) + count * 24);
  const bellX = width - statusWidth - tokens.space.sm - 28;
  const clipboardX = bellX - tokens.space.sm - 28;
  const barY = Math.round((bar - 28) / 2);
  const start = Math.min(offset,Math.max(0,history.length-rows));
  useEffect(()=>setQuiet(quiet),[quiet]);
  useEffect(()=>setFullscreen(fullscreen),[fullscreen]);
  useEffect(()=>{
    if (popup==="notices" && notices.length) absorb(notices.map(n=>n.id));
  },[popup,notices]);
  const toggle = (name:string) => {setOffset(0);open(popup===name ? null : name);};
  const visible = active && !fullscreen;
  return <Screen output={output.name}>
    <Group visible={visible}>
      {!baseline && <>
      <Indicators width={width} />
      <Rect x={clipboardX} width={28} height={28} y={barY} radius={tokens.radius.control}
        onPointerDown={()=>toggle("clipboard")}>
        <Icon x={6} y={6} size={tokens.icons.tray} tint={tokens.color.text} interactive={false}
          src="/usr/share/icons/Adwaita/symbolic/actions/edit-paste-symbolic.svg" />
      </Rect>
      </>}
      <Rect x={bellX} width={28} height={28} y={barY} radius={tokens.radius.control}
        onPointerDown={()=>toggle("notices")}>
        <Icon x={6} y={6} size={tokens.icons.tray} tint={tokens.color.text} interactive={false}
          src={`/usr/share/icons/Adwaita/symbolic/${quiet?"status/notifications-disabled":"legacy/preferences-system-notifications"}-symbolic.svg`} />
        {!!history.length && <Text x={17} y={15} {...tokens.type.micro} font={tokens.type.mono}
          color={tokens.color.textSecondary} interactive={false}>{history.length}</Text>}
      </Rect>
    </Group>
    {visible && <>
      <Shortcut keys="Super+v" onPress={()=>toggle("notices")} />
      <Shortcut keys="Super+m" onPress={()=>toggle("notices")} />
      {!baseline && <Shortcut keys="Super+Shift+v" onPress={()=>toggle("clipboard")} />}
      {popup==="clipboard" && <Clipboard width={width} height={height} done={()=>open(null)} />}
      {!popup && notices.slice(0,Math.min(3,Math.floor((height-40)/126))).map((n,i)=>
        <Card key={n.id} x={session.notificationsRight ? Math.max(0,width-dockReserve-360) : width/2-180}
          y={44+i*126} notice={n} live={n.id} remove={()=>dismiss(n.id)} />)}
      {popup==="notices" && <Rect {...popupReveal(1, 0)} x={width/2-192} y={bar+16} width={384} height={104+rows*94}
        radius={tokens.radius.rail} fill={tokens.glassFill} blur={tokens.blur || undefined}
        border={tokens.border} shadow={tokens.elevation.popup}
        onWheel={e=>setOffset(Math.max(0,start+Math.sign(e.delta)))}>
        <Text x={16} y={14} {...tokens.type.title} color={tokens.color.text}>Notifications</Text>
        <Text x={306} y={16} {...tokens.type.caption} color={tokens.color.accent}
          onPointerDown={()=>{dismissAll();clearHistory();}}>Clear all</Text>
        <Rect x={12} y={42} width={360} height={32} radius={tokens.radius.control}
          fill={quiet?tokens.color.accent:tokens.color.surface} onPointerDown={()=>changeQuiet(!quiet)}>
          <Text x={14} y={8} {...tokens.type.caption} color={quiet?tokens.color.onAccent:tokens.color.text}
            interactive={false}>Do Not Disturb</Text>
          <Text x={314} y={8} {...tokens.type.caption} color={quiet?tokens.color.onAccent:tokens.color.text}
            interactive={false}>{quiet?"On":"Off"}</Text>
        </Rect>
        {!history.length && <Text y={124} width={384} align="center" color="#cdcddd" size={14}>No notifications</Text>}
        {history.slice(start,start+rows).map((n,i)=>
          <Card key={n.id} notice={n} x={12} y={92+i*94} remove={()=>forget(n.id)} />)}
      </Rect>}
    </>}
  </Screen>;
}
