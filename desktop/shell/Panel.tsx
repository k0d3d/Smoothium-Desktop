import { useState } from "react";
import { Group, instant, launch, Rect, Text, tween, useIdleInhibit, usePersistentState } from "smoothium";
import { Icon, Slider } from "smoothium/ui";
import { useTime } from "../system/clock.js";
import { setVolume, toggleMute, useVolume, useMicrophones, setMicrophone, setMicrophoneMute } from "../system/sound.js";
import { setBrightness, useBrightness } from "../system/brightness.js";
import { useBattery } from "../system/battery.js";
import { usePowerProfile, setPowerProfile } from "../system/power.js";
import { mediaCommand, useMedia } from "../system/media.js";
import { useNetwork, setWifiEnabled } from "../system/network.js";
import { useBluetooth, useBluetoothStatus, setBluetoothPower } from "../system/bluetooth.js";
import { settingsCommand } from "../policy/activities.js";
import { monthDays } from "../policy/dockModel.js";
import { standalone } from "./Session.js";
import { baseline, bar, dockReserve, panel, session } from "../settings.js";
import { Vitals } from "./Vitals.js";
import * as tokens from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

const symbolic = (name: string) => `/usr/share/icons/Adwaita/symbolic/${name}-symbolic.svg`;

function Button({x,y,width,label,active,icon,press}: {
  x:number; y:number; width:number; label:string; active?:boolean; icon?:string; press:()=>void;
}) {
  const [held,setHeld] = useState(false);
  return <Rect x={x} y={y} width={width} height={32} radius={tokens.radius.control}
    fill={active ? tokens.color.surfacePressed : tokens.color.surface}
    border={active ? {width:1,color:tokens.color.accent} : undefined}
    transition={held ? instant : tween(tokens.duration.fast, tokens.easing.snappy)}
    onPointerDown={()=>{setHeld(true);press();}} onPointerUp={()=>setHeld(false)}
    onPointerLeave={()=>setHeld(false)}>
    {icon && <Icon src={symbolic(icon)} size={16} tint={active ? tokens.color.accent : tokens.color.textSecondary}
      x={8} y={8} interactive={false} />}
    <Text x={icon ? 28 : 4} y={8} {...tokens.type.caption} color={tokens.color.text}
      width={width - (icon ? 34 : 8)} align={icon ? "start" : "center"} maxLines={1}
      interactive={false}>{label}</Text>
  </Rect>;
}

function MediaButton({x,icon,press}: {x:number; icon:string; press:()=>void}) {
  return <Rect x={x} y={32} width={104} height={32} radius={tokens.radius.control}
    fill={tokens.color.surface} onPointerDown={press}>
    <Icon src={symbolic(icon)} size={20} tint={tokens.color.text} x={42} y={6} interactive={false} />
  </Rect>;
}

function Calendar({now,clock24,toggle}: {now:Date;clock24:boolean;toggle:()=>void}) {
  const [offset,setOffset] = useState(0);
  const month = new Date(now.getFullYear(),now.getMonth()+offset,1);
  return <>
    <Button x={12} y={12} width={36} label="‹" press={()=>setOffset(offset-1)} />
    <Button x={256} y={12} width={36} label="›" press={()=>setOffset(offset+1)} />
    <Text width={192} x={56} y={19} align="center" {...tokens.type.title} color={tokens.color.text}
      onPointerDown={()=>setOffset(0)}>
      {month.toLocaleDateString(undefined,{month:"long",year:"numeric"})}
    </Text>
    {Array.from("MTWTFSS",(day,i) =>
      <Text key={i} x={12+40*i} y={62} width={40} {...tokens.type.micro} align="center"
        color={tokens.color.textSecondary}>{day}</Text>)}
    {monthDays(month.getFullYear(),month.getMonth()).map((day,i) => day && (
      <Rect key={day} x={15+i%7*40} y={85+Math.floor(i/7)*36} width={34} height={34} radius={tokens.radius.pill}
        fill={!offset && day===now.getDate() ? tokens.color.accent : undefined}>
        <Text y={8} width={34} size={13} align="center"
          color={!offset && day===now.getDate() ? tokens.color.onAccent : tokens.color.text}>{day}</Text>
      </Rect>
    ))}
    <Button x={12} y={310} width={288} label={clock24 ? "Use 12-hour clock" : "Use 24-hour clock"} press={toggle} />
  </>;
}

export function Panel({width,popup,open,lock,showPopups = true,onScreenshot}: {width:number;popup:string|null;open:(key:string|null)=>void;lock:()=>void;showPopups?:boolean;onScreenshot?:()=>void}) {
  const now = useTime();
  const [clock24,setClock24] = usePersistentState("desktop.clock24",true);
  const volume = useVolume();
  const microphones = useMicrophones();
  const microphone = microphones?.find(m=>m.default);
  const battery = useBattery();
  const network = useNetwork();
  const bluetooth = useBluetoothStatus();
  const quick = popup === "quick";
  const [awake,setAwake] = useState(session.stayAwake && process.env.DESKTOP_IDLE_SECONDS===undefined);
  useIdleInhibit(awake);
  const editor = process.env.DESKTOP_EDITOR;
  const devices = useBluetooth(quick && panel.bluetoothBattery);
  const levels = panel.bluetoothBattery ? devices.devices.filter(d=>d.connected && d.battery!==null)
    .map(d=>`${d.name} ${d.battery}%`).join(" · ") : "";
  const showPercent = !!battery && panel.batteryPercent;
  const light = useBrightness();
  const media = useMedia();
  const power = usePowerProfile(quick);
  const wifi = network.wifi;
  const icons = [
    network.links[0]?.kind==="ethernet" ? "devices/network-wired" :
      network.online ? "status/network-wireless-signal-excellent" : "status/network-offline",
    ...(bluetooth==="on" ? ["status/bluetooth-active"] : []),
    ...(volume ? [`status/audio-volume-${volume.muted ? "muted" : volume.volume>.65 ? "high" : "low"}`] : []),
    ...(battery ? ["devices/battery"] : []),
  ];
  const percentWidth = showPercent ? 46 : 0;
  const statusWidth = Math.max(120, 12 + percentWidth + icons.length * 24);
  const iconX = (i: number) => statusWidth - 10 - (icons.length - i) * 24 + 4;
  const row = 48;
  const powerY = 156 + (baseline ? 2 : 3) * row;
  const extraY = powerY + (power ? row : 0);
  const mediaY = extraY + row + 6 + (levels ? 26 : 0);
  const endY = mediaY + (media ? 94 : 0);
  const date = now.toLocaleDateString(undefined, {
    weekday: panel.weekday ? "short" : undefined,
    month: panel.date ? "short" : undefined,
    day: panel.date ? "numeric" : undefined,
  }).replace(",", "");
  const time = now.toLocaleTimeString(undefined, {hour:"2-digit",minute:"2-digit",hour12:!clock24});
  const clock = panel.date ? `${date} · ${time}` : time;

  function settings(panelName?:string) {
    const command = settingsCommand(panelName);
    if (command) launch(command);
    open(null);
  }

  return <>
    {(panel.memory || panel.cpu) && width>=1200 && <Vitals width={width}/>}
    <Rect x={width/2-110} width={220} height={bar} onPointerDown={()=>open(popup==="calendar" ? null : "calendar")}>
      <Text y={Math.round((bar-14)/2)} {...tokens.type.caption} font={tokens.type.mono}
        color={tokens.color.text} width={220} align="center" interactive={false}>{clock}</Text>
    </Rect>
    <Rect x={width-statusWidth} width={statusWidth} height={bar}
      onPointerDown={()=>open(quick ? null : "quick")}>
      {showPercent && <Text x={iconX(0)-46} y={Math.round((bar-13)/2)} width={40} align="end"
        {...tokens.type.micro} font={tokens.type.mono} color={tokens.color.text}
        interactive={false}>{`${battery!.percent}%`}</Text>}
      {icons.map((icon,i)=><Icon key={icon} src={symbolic(icon)} size={tokens.icons.tray}
        tint={tokens.color.text} y={Math.round((bar-tokens.icons.tray)/2)}
        x={iconX(i)} interactive={false}/>)}
    </Rect>
    {showPopups && popup==="calendar" && <Rect {...popupReveal(0.5, 0)} x={width/2-156} y={bar+16} width={312} height={360}
      radius={tokens.radius.panel} fill={tokens.glassFill} blur={tokens.blur || undefined}
      border={tokens.border} shadow={tokens.elevation.popup}>
      <Rect x={12} y={0} width={288} height={1} fill="#FFFFFF2E" interactive={false} />
      <Calendar now={now} clock24={clock24} toggle={()=>setClock24(!clock24)} />
    </Rect>}
    {showPopups && popup==="microphones" && <Rect {...popupReveal(0.5, 0)} x={width/2-182} y={bar+16} width={364}
      height={90+Math.min(6,microphones?.length ?? 0)*38+(microphone ? 38 : 0)} radius={tokens.radius.panel} fill={tokens.glassFill}
      blur={tokens.blur || undefined} border={tokens.border} shadow={tokens.elevation.popup}>
      <Rect x={12} y={0} width={340} height={1} fill="#FFFFFF2E" interactive={false} />
      <Text x={12} y={14} width={340} {...tokens.type.title} color={tokens.color.text}>Microphone</Text>
      {(microphones ?? []).slice(0,6).map((mic,i)=>
        <Button key={mic.id} x={12} y={46+i*38} width={340} label={`${mic.default ? "✓ " : ""}${mic.name}${mic.muted ? " (muted)" : ""}`}
          active={mic.default} press={()=>{setMicrophone(mic.id); open(null);}} />)}
      {microphone && <Button x={12} y={46+Math.min(6,microphones?.length ?? 0)*38} width={340}
        label={microphone.muted ? "Unmute microphone" : "Mute microphone"} icon={microphone.muted ? "status/audio-volume-muted" : "status/audio-input-microphone"}
        press={()=>setMicrophoneMute(!microphone.muted)} />}
      <Button x={12} y={46+Math.min(6,microphones?.length ?? 0)*38+(microphone ? 38 : 0)} width={340} label="Sound settings" icon="status/audio-volume-high"
        press={()=>settings("sound")} />
    </Rect>}
    {showPopups && popup==="logout" && standalone && <Rect {...popupReveal(0.5, 0)} x={width/2-182} y={bar+16} width={364} height={136}
      radius={tokens.radius.panel} fill={tokens.glassFill} blur={tokens.blur || undefined}
      border={tokens.border} shadow={tokens.elevation.popup}>
      <Rect x={12} y={0} width={340} height={1} fill="#FFFFFF2E" interactive={false} />
      <Text x={12} y={14} {...tokens.type.title} color={tokens.color.text}>Log out of Smoothium?</Text>
      <Text x={12} y={40} {...tokens.type.body} color={tokens.color.textSecondary}>Unsaved work may be lost.</Text>
      <Button x={12} y={72} width={160} label="Cancel" press={()=>open(null)} />
      <Button x={180} y={72} width={160} label="Log Out" icon="actions/system-log-out" active press={()=>{
        if (process.ppid > 1 && process.ppid === Number(process.env.SMOOTHIUM_PARENT)) {
          process.kill(process.ppid,"SIGTERM");
        }
      }} />
    </Rect>}
    {showPopups && quick && <Rect {...popupReveal(1, 0)} x={Math.max(0,width-dockReserve-16-364)} y={bar+16} width={364}
      height={endY+(standalone ? 52 : 12)} radius={tokens.radius.panel} fill={tokens.glassFill}
      blur={tokens.blur || undefined} border={tokens.border} shadow={tokens.elevation.popup}>
      <Rect x={12} y={0} width={340} height={1} fill="#FFFFFF2E" interactive={false} />
      <Text x={12} y={18} width={138} maxLines={1} {...tokens.type.title} color={tokens.color.text}>
        {battery ? `${battery.percent}%${battery.charging ? " · Charging" : ""}` : "Quick Settings"}
      </Text>
      <Button x={162} y={12} width={70} label="Lock" icon="status/system-lock-screen" press={lock} />
      <Button x={240} y={12} width={104} label="Settings" icon="categories/preferences-system" press={()=>settings()} />
      {[{label:volume?.muted ? "Unmute" : "Sound",icon:"status/audio-volume-high",value:volume?.volume,change:setVolume,press:volume ? toggleMute : ()=>settings("sound")},
        {label:"Brightness",icon:"status/display-brightness",value:light ? light.percent/100 : undefined,change:(v:number)=>setBrightness(v*100,5)}]
        .map(({label,icon,value,change,press},i)=>
          <Group key={i} x={12} y={61+i*46}>
            <Rect width={96} height={32} radius={tokens.radius.control}
              fill={press ? tokens.color.surfaceHover : undefined} onPointerDown={press}>
              <Icon src={symbolic(icon)} size={16} tint={tokens.color.textSecondary} x={8} y={8} interactive={false} />
              <Text x={28} y={8} {...tokens.type.caption} width={62} align="start"
                color={tokens.color.text} interactive={false}>{label}</Text>
            </Rect>
            {value!==undefined ? <>
              <Group x={104} y={6}>
                <Slider width={164} value={Math.min(1,value)} onValueChange={change} focusable={false}
                  railStyle={{height:4, y:8, radius:2, fill:tokens.color.surfacePressed}}
                  fillStyle={{height:4, y:8, radius:2, fill:tokens.color.accent}}
                  thumbStyle={{width:12, height:12, y:4, radius:6, fill:tokens.color.text}} />
              </Group>
              <Text x={272} y={8} {...tokens.type.micro} font={tokens.type.mono} width={50}
                align="end" color={tokens.color.text}>{`${Math.round(value*100)}%`}</Text>
            </> : <Text x={110} y={8} {...tokens.type.caption} color={tokens.color.textSecondary}>Unavailable</Text>}
          </Group>)}
      <Button x={12} y={156} width={118} active={wifi?.enabled} label="Wi-Fi" icon="status/network-wireless-signal-excellent"
        press={()=>wifi ? void setWifiEnabled(!wifi.enabled) : settings("wifi")} />
      <Button x={136} y={156} width={36} label="›" press={()=>settings("wifi")} />
      <Button x={184} y={156} width={118} active={bluetooth==="on"} label="Bluetooth" icon="status/bluetooth-active"
        press={()=>bluetooth==="on" || bluetooth==="off" ? void setBluetoothPower(bluetooth==="off") : settings("bluetooth")} />
      <Button x={308} y={156} width={36} label="›" press={()=>settings("bluetooth")} />
      <Button x={12} y={156+row} width={160} icon="status/network-wireless-signal-excellent" label={network.links[0]?.name || "Network"} press={()=>settings("network")} />
      <Button x={184} y={156+row} width={160} label={microphone ? `Mic: ${microphone.name}` : "Microphone"} icon="status/audio-input-microphone" press={()=>open("microphones")} />
      {!baseline && <Button x={12} y={156+2*row} width={editor ? 160 : 332} icon="status/weather-clear" label={awake ? "Stay Awake · On" : "Stay Awake · Off"}
        active={awake} press={()=>setAwake(!awake)} />}
      {!baseline && editor && <Button x={184} y={156+2*row} width={160} label="Desktop Preferences" icon="categories/preferences-system"
        press={()=>{open(null);launch([editor,"edit"]);}} />}
      {power && <Button x={12} y={powerY} width={332} icon="status/power-profile-balanced" label={`Power mode: ${power.current}`}
        press={()=>setPowerProfile(power.available[(power.available.indexOf(power.current)+1)%power.available.length])} />}
      <Button x={12} y={extraY} width={104} label="Screenshot" icon="devices/camera-photo" press={()=>onScreenshot?.()} />
      <Button x={124} y={extraY} width={104} label="Displays" icon="legacy/preferences-desktop-display" press={()=>open("displays")} />
      <Button x={236} y={extraY} width={104} label="Suspend" icon="legacy/gnome-power-manager"
        press={()=>{open(null);launch(["systemctl","suspend"]);}} />
      {!!levels && <Text x={12} y={mediaY-24} width={332} {...tokens.type.caption}
        color={tokens.color.text} maxLines={1}>{levels}</Text>}
      {media && <Group x={12} y={mediaY}>
        <Text width={332} {...tokens.type.caption} color={tokens.color.text} align="center"
          maxLines={1}>{media.title || media.identity}</Text>
        {([["Previous","actions/media-skip-backward"],["PlayPause",media.playing ? "actions/media-playback-pause" : "actions/media-playback-start"],["Next","actions/media-skip-forward"]] as const).map(([action,icon],i) =>
          <MediaButton key={action} x={i*114} icon={icon} press={()=>mediaCommand(action)} />)}
      </Group>}
      {standalone && <Button x={12} y={endY} width={332} icon="actions/system-log-out" label="Log Out…" press={()=>open("logout")} />}
    </Rect>}
  </>;
}
