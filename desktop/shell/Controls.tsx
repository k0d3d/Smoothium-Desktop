import { useState, type ComponentProps } from "react";
import { launch, Rect, Text, useIdleInhibit, usePersistentState } from "smoothium";
import { settingsCommand } from "../policy/activities.js";
import { usePlugins } from "./Plugins.js";
import { session } from "../settings.js";
import { useBattery } from "../system/battery.js";
import { useBluetooth, useBluetoothStatus, setBluetoothPower, connectDevice, disconnectDevice } from "../system/bluetooth.js";
import { setBrightness, useBrightness } from "../system/brightness.js";
import { mediaCommand, useMedia } from "../system/media.js";
import { useNetwork, useWifiList, setWifiEnabled, connectWifi } from "../system/network.js";
import { setPowerProfile, usePowerProfile } from "../system/power.js";
import { setVolume, useVolume } from "../system/sound.js";
import { color, hairline, icons as iconSizes, radius, type } from "../ui/tokens.js";
import { Action, Level, Row, Sheet, SymbolIcon } from "./PanelParts.js";
import { standalone } from "./Session.js";
import { useMixer } from "./Mixer.js";

export function useStatus() {
  const network=useNetwork();
  const bluetooth=useBluetoothStatus();
  const volume=useVolume();
  const wifi=network.wifi;
  const link=network.links[0];
  const icons:Record<string,string>={
    wifi:link?.kind==="ethernet" ? "devices/network-wired" : network.online ?
      `status/network-wireless-signal-${["none","weak","ok","good","excellent"][wifi?.level ?? 4]}` : "status/network-offline",
    bluetooth:bluetooth==="on" ? "status/bluetooth-active" : "status/bluetooth-disabled",
    sound:`status/audio-volume-${!volume || volume.muted || !volume.volume ? "muted" :
      volume.volume>.65 ? "high" : volume.volume>.3 ? "medium" : "low"}`,
  };
  const labels={wifi:link?.name || "Network offline",bluetooth:`Bluetooth · ${bluetooth}`,
    sound:volume ? volume.muted ? "Muted" : `Volume · ${Math.round(volume.volume*100)}%` : "Sound unavailable"};
  return {icons,labels,volume,wifi,bluetooth,link};
}

type Props=Pick<ComponentProps<typeof Sheet>,"rail"|"anchor"|"close"|"page"> & {
  status:ReturnType<typeof useStatus>;lock:()=>void;open:(key:string|null)=>void;onScreenshot:()=>void;
};

export function Controls({status,open,lock,onScreenshot,...common}:Props) {
  const {page,close}=common;
  const plugins=usePlugins().filter(p=>p.contributes.includes("quick-settings"));
  const {wifi,volume,bluetooth,link,icons}=status;
  const devices=useBluetooth(page==="bluetooth" || page==="quick");
  const networks=useWifiList(page==="wifi");
  const battery=useBattery();
  const light=useBrightness();
  const power=usePowerProfile(page==="quick" || page==="power");
  const media=useMedia();
  const [quiet,setQuiet]=usePersistentState("desktop.quiet",false);
  const [awake,setAwake]=useState(session.stayAwake && process.env.DESKTOP_IDLE_SECONDS===undefined);
  useIdleInhibit(awake);
  const editor=process.env.DESKTOP_EDITOR;
  const back=()=>open("quick");
  function settings(name?:string) {
    const command=settingsCommand(name);
    if (command) launch(command);
    close();
  }
  const settingsButton=(name?:string)=><Action press={()=>{
    if (name) settings(name);
    else if (editor) open("settings");
  }}><SymbolIcon name="categories/preferences-system" size={iconSizes.control}/></Action>;
  const footer=media ? 304 : 232;
  const mixer=useMixer(page==="sound");
  const titles:Record<string,string>={quick:"Quick controls",wifi:"Network",bluetooth:"Bluetooth",sound:"Sound",
    power:"Power",logout:"Log out?",display:"Display"};
  if (!titles[page]) return null;
  const sheetProps={...common,title:titles[page],back:page==="quick" ? undefined : back};
  if (page==="sound") return <Sheet {...sheetProps} page={mixer.page} action={settingsButton("sound")} bodyHeight={mixer.height}>
    {mixer.body}
  </Sheet>;
  if (page==="wifi" || page==="bluetooth") {
    const radio=page==="wifi";
    const enabled=radio ? !!wifi?.enabled : bluetooth==="on";
    const available=radio ? !!wifi : ["on","off"].includes(bluetooth);
    const list=radio ? networks.networks.map(point=>({
      label:`${point.ssid}  ·  ${point.signal}%${point.secured ? "  ·  Secured" : ""}`,active:point.active,
      press:()=>point.active || (!point.known && point.secured) ? settings("wifi") : void connectWifi(point),
    })) : devices.devices.map(device=>({
      label:device.name+(device.battery!==null ? `  ·  ${device.battery}%` : ""),active:device.connected,
      press:()=>void (device.connected ? disconnectDevice(device) : connectDevice(device)),
    }));
    return <Sheet {...sheetProps} action={settingsButton(radio && !wifi ? "network" : page)} bodyHeight={104+list.length*48}>
      <Row y={0} label={`${radio ? "Wi-Fi" : "Bluetooth"} · ${available ? enabled ? "On" : "Off" : "Unavailable"}`}
        active={enabled} press={()=>!available ? settings(radio ? "network" : page) :
          void (radio ? setWifiEnabled(!enabled) : setBluetoothPower(!enabled))}/>
      <Text y={56} {...type.body} width={344} maxLines={1} color={color.text}>
        {radio ? networks.failed?.reason || link?.name || "No network connected" :
          devices.devices.find(d=>d.failed)?.failed || `${list.filter(d=>d.active).length} connected`}</Text>
      {list.map((row,i)=><Row key={i} {...row} y={88+i*48}/>)}
    </Sheet>;
  }
  if (page==="display") return <Sheet {...sheetProps} bodyHeight={88}>
    <Row y={0} label="Displays" press={()=>open("displays")}/>
    <Row y={48} label="Screenshot" press={onScreenshot}/>
  </Sheet>;
  if (page==="power") return <Sheet {...sheetProps} bodyHeight={standalone ? 184 : 136}>
    <Row y={0} label={`Power mode · ${power?.current ?? "Unavailable"}`} press={()=>power ?
      setPowerProfile(power.available[(power.available.indexOf(power.current)+1)%power.available.length]) : settings()}/>
    <Row y={48} label="Stay awake" active={awake} press={()=>setAwake(!awake)}/>
    <Row y={96} label="Suspend" press={()=>{close();launch(["systemctl","suspend"]);}}/>
    {standalone && <Row y={144} label="Log out…" press={()=>open("logout")}/>}
  </Sheet>;
  if (page==="logout") return <Sheet {...sheetProps} bodyHeight={88}>
    <Text y={8} {...type.body} color={color.text}>Unsaved work may be lost.</Text>
    <Row y={48} width={168} label="Cancel" press={close}/>
    <Row y={48} x={176} width={168} label="Log out" press={()=>{
      if (standalone && process.ppid>1 && process.ppid===Number(process.env.SMOOTHIUM_PARENT)) process.kill(process.ppid,"SIGTERM");
    }}/>
  </Sheet>;
  const connected=devices.devices.find(d=>d.connected);
  return <Sheet {...sheetProps} action={settingsButton()} bodyHeight={footer+40+plugins.length*48}>
    {["wifi","bluetooth"].map((key,i)=>{
      const active=i ? bluetooth==="on" : !!link;
      return <Action key={key} width={168} height={64} x={i*176} active={active} press={()=>open(key)}>
        <Rect x={12} y={14} width={36} height={36} radius={radius.control}
          fill={color.surface} border={hairline} interactive={false}/>
        <SymbolIcon name={icons[key]} x={10} y={12} size={iconSizes.control}/>
        <Text x={56} y={14} {...type.label} weight={600} color={color.text} interactive={false}>
          {i ? "Bluetooth" : link?.kind==="ethernet" ? "Wired" : "Wi-Fi"}</Text>
        <Text x={56} y={34} width={86} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
          {i ? connected?.name || bluetooth : link?.name || (wifi?.enabled ? "Offline" : "Off")}</Text>
        <SymbolIcon name="actions/go-next" size={12} x={132} y={12}/>
      </Action>;
    })}
    {[
      {icon:"devices/camera-photo",press:onScreenshot},
      {icon:quiet ? "status/notifications-disabled" : "legacy/preferences-system-notifications",press:()=>setQuiet(!quiet),active:quiet},
      {icon:"devices/computer",press:()=>open("displays")},
      {icon:"status/power-profile-balanced",press:()=>open("power")},
    ].map(({icon,press,active},i)=><Action key={i} x={20+i*88} y={80} active={active} press={press}><SymbolIcon name={icon}/></Action>)}
    <Level y={136} value={volume?.volume} muted={volume?.muted} icon={icons.sound} change={setVolume} detail={()=>open("sound")}/>
    <Level y={184} value={light ? light.percent/100 : undefined} icon="status/display-brightness"
      change={v=>setBrightness(v*100,5)} detail={()=>open("display")}/>
    {media && <Rect y={240} width={344} height={56} radius={radius.container} fill={color.surface} border={hairline}>
      <Text x={14} y={9} width={184} maxLines={1} {...type.label} color={color.text}>{media.title || media.identity}</Text>
      <Text x={14} y={30} width={184} maxLines={1} {...type.caption} color={color.textSecondary}>{media.artist}</Text>
      {(["Previous","PlayPause","Next"] as const).map((action,i)=><Action key={action} x={208+i*44} y={8}
        press={()=>mediaCommand(action)}><SymbolIcon size={16} name={"actions/media-"+["skip-backward",media.playing ? "playback-pause" : "playback-start","skip-forward"][i]}/></Action>)}
    </Rect>}
    <Row y={footer} width={152} label={battery ? `Battery ${battery.percent}%` : editor ? "Preferences" : "Sound"}
      press={()=>{if (battery) open("power"); else if (editor) open("settings"); else open("sound");}}/>
    <Row x={160} y={footer} width={84} label="Lock" press={()=>{close();lock();}}/>
    <Row x={252} y={footer} width={92} label="Power" press={()=>open("power")}/>
    {plugins.map((p,i)=><Row key={p.id} y={footer+48+i*48} label={p.name} press={()=>open(p.key)}/>)}
  </Sheet>;
}
