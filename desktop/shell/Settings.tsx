import { useEffect, useState, type ReactNode } from "react";
import { Group, Rect, Screen, Text, instant, scale, type OutputInfo } from "smoothium";
import { FocusScope, ScrollView, TextField, useFocusable } from "smoothium/ui";
import { fitPanel, nest, parseField, shown, type Field, type Schema } from "../policy/settingsForm.js";
import { form } from "../settings.js";
import { applyProfile, pluginCommand, pluginList, readSchema, resetProfile, type PluginRow } from "../system/profile.js";
import { border, blur, color, elevation, glassFill, radius, space, type } from "../ui/tokens.js";
import { motionFor, popupReveal } from "../ui/motion.js";
import { SymbolIcon } from "./PanelParts.js";

const sections = [
  ["theme", "Appearance", "actions/color-select"],
  ["panel", "Panel & Dock", "actions/view-app-grid"],
  ["tiling", "Tiling", "actions/view-grid"],
  ["switcher", "Switcher", "ui/focus-windows"],
  ["session", "Session", "actions/system-shutdown"],
  ["plugins", "Plugins", "mimetypes/application-x-addon"],
] as const;
const keyOf = (f: Field) => `${f.group}.${f.name}`;
const title = (s:string) => s.charAt(0).toUpperCase()+s.slice(1);
const motion = motionFor("snappy");
const labels:Record<string,string> = {
  accent:"Accent color", background:"Panel and dock color", language:"Design language",
  compact:"Compact layout", radius:"Corner radius (px)", ratios:"Column fractions",
  visible:"Show dock", idleSeconds:"Lock after (seconds, 0 for never)", stayAwake:"Stay awake",
};

function Button({x=0,y=0,width,label,icon,active,disabled,press,toggle}:{
  x?:number;y?:number;width:number;label?:string;icon?:string;active?:boolean;
  disabled?:boolean;press:()=>void;toggle?:boolean;
}) {
  const [hover,setHover]=useState(false);
  const [held,setHeld]=useState(false);
  const focus=useFocusable({disabled,onKeyDown:e=>{
    if (e.pressed && !e.repeat && ["Return","space","KP_Enter"].includes(e.key)) {
      press();
      return true;
    }
  }});
  const nav=icon && label;
  const height=toggle ? 26 : nav ? 40 : 32;
  const fill=held ? color.surfacePressed : hover ? color.surfaceHover :
    active && form ? color.accent+"40" : active || toggle ? color.surfacePressed :
    nav ? "transparent" : color.surface;
  return <Rect x={x} y={y} width={width} height={height} fill={fill}
    radius={toggle || (!form && width===height) ? radius.pill : nav ? radius.container : radius.control}
    border={focus.focusVisible || (active && !nav) ? {width:1,color:color.accent} : undefined}
    cursor={disabled ? "default" : "pointer"} opacity={disabled ? 0.45 : 1}
    transition={held ? instant : motion} transform={[scale(held ? 0.97 : 1)]}
    onPointerEnter={()=>setHover(true)} onPointerLeave={()=>{setHover(false);setHeld(false);}}
    onPointerDown={()=>{if (!disabled) {focus.markPressed();focus.focus("pointer");setHeld(true);press();}}}
    onPointerUp={()=>setHeld(false)}>
    {icon && <SymbolIcon name={icon} target={height} size={nav ? 18 : 16}/>}
    {nav && active && <Rect x={2} y={12} width={3} height={16} radius={2} fill={color.accent} interactive={false}/>}
    {label && <Text x={nav ? 42 : 0} y={height/2-8} width={width-(nav ? 46 : 0)}
      align={nav ? "start" : "center"} {...type.label} maxLines={1} interactive={false}
      color={nav && !active ? color.textSecondary : color.text}>{label}</Text>}
    {toggle && <Rect x={active ? 23 : 3} y={3} width={20} height={20} radius={radius.pill}
      transition={motion} fill={active ? color.accent : color.textSecondary} interactive={false}/>}
  </Rect>;
}

function Entry({x,width,value,change,submit,mono,placeholder}:{
  x:number;width:number;value:string;change:(s:string)=>void;submit?:(s:string)=>void;
  mono?:boolean;placeholder?:string;
}) {
  return <Group x={x} width={width} height={32}>
    <TextField width={width} value={value} onChangeText={change} onSubmit={submit} placeholder={placeholder}
      style={({focused,hovered})=>({height:32,paddingX:space.sm,paddingY:6,radius:radius.control,
        fill:hovered ? color.surfaceHover : color.surface,transition:motion,
        border:{width:1,color:focused ? color.accent : color.borderSubtle}})}
      placeholderStyle={{...type.body,color:color.textSecondary}}
      textStyle={{...type.label,font:mono ? type.mono : type.ui,color:color.text}}/>
  </Group>;
}

function PluginEntry({value,save,width}:{value:string;save:(s:string)=>void;width:number}) {
  const [draft,setDraft]=useState(value);
  return <Entry x={0} width={width} value={draft} change={setDraft} submit={save}/>;
}

export function Settings({output,close}:{output:OutputInfo;close:()=>void}) {
  const [schema,setSchema]=useState<Schema>();
  const [values,setValues]=useState<Record<string,unknown>>({});
  const [page,setPage]=useState(0);
  const [plugins,setPlugins]=useState<PluginRow[]>([]);
  const [path,setPath]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState<PluginRow | "reset">();
  const [section,heading]=sections[page]!;
  const managing=section==="plugins";
  const width=Math.min(800,output.width-2*space.lg), height=Math.min(640,output.height-2*space.lg);
  const x=Math.round((output.width-width)/2), y=Math.round((output.height-height)/2);
  const rail=width>=680 ? 196 : 64;
  const left=rail+space.xl, inner=width-left-space.xl, right=inner-space.lg;
  const fieldWidth=Math.min(208,Math.floor(inner*0.45));
  const rows:ReactNode[]=[];
  let cursor=0;

  function fail(e:unknown) {
    setError(String((e as {stderr?:string})?.stderr || (e instanceof Error ? e.message : e)).trim());
  }
  useEffect(()=>{
    console.info("[settings] opened");
    void readSchema().then(s=>{
      setValues(Object.fromEntries(s.fields.map(f=>[keyOf(f),f.value])));
      setSchema(s);
    }).catch(fail);
    return ()=>console.info("[settings] closed");
  },[]);

  async function registry(...args:string[]) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (args.length) await pluginCommand(...args);
      if (args[0]==="install") setPath("");
      setPlugins(await pluginList());
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  }
  function change(key:string,value:unknown) {
    setError("");
    setValues(old=>{
      const next={...old,[key]:value};
      const keys=["panel.size","panel.iconSize","panel.paddingStart","panel.paddingEnd"];
      if (keys.includes(key)) {
        const numbers=keys.map(k=>Number(next[k]));
        if (keys.every((k,i)=>{
          const f=schema?.fields.find(item=>keyOf(item)===k);
          return f && Number.isInteger(numbers[i]) && numbers[i]!>=f.min! && numbers[i]!<=f.max!;
        })) {
          const fitted=fitPanel(key.slice(6),numbers[0]!,numbers[1]!,numbers[2]!,numbers[3]!);
          keys.forEach((k,i)=>{next[k]=fitted[i];});
        }
      }
      return next;
    });
  }
  async function save(reset=false) {
    if (!schema || busy) return;
    setBusy(true);
    try {
      if (reset) await resetProfile();
      else {
        const parsed={...values};
        for (const f of schema.fields) {
          const key=keyOf(f);
          if (typeof parsed[key]==="string") {
            try {parsed[key]=parseField(f,String(parsed[key]));}
            catch {throw Error(`${f.label}: invalid ${f.type}`);}
          }
        }
        await applyProfile(nest(parsed));
      }
      close();
    } catch (e) {fail(e);}
    finally {setBusy(false);}
  }
  function group(name:string,count:number) {
    if (!count) return;
    if (cursor) cursor+=space.lg+space.xs;
    rows.push(<Text key={"heading:"+name} y={cursor} {...type.title} color={color.text}>{name}</Text>);
    cursor+=28;
    if (form) rows.push(<Rect key={"bg:"+name} y={cursor} width={inner} height={count*52}
      radius={radius.container} fill={color.surface} interactive={false}/>);
  }
  function row(key:string,label:string,control:ReactNode,extent:number,detail?:string) {
    rows.push(<Group key={key} y={cursor} width={inner} height={52}>
      {!form && <Rect width={inner} height={48} y={2} radius={radius.container} fill={color.surface} interactive={false}/>}
      {form && <Rect x={space.lg} width={right-space.lg} height={1} fill={color.borderSubtle} interactive={false}/>}
      <Text x={space.lg} y={detail ? 7 : 17} width={right-extent-24} {...type.label} maxLines={1}
        color={color.text} interactive={false}>{label}</Text>
      {detail && <Text x={space.lg} y={27} width={right-extent-24} {...type.caption}
        color={color.textSecondary} maxLines={1} interactive={false}>{detail}</Text>}
      <Group x={right-extent} y={10} width={extent} height={32}>{control}</Group>
    </Group>);
    cursor+=52;
  }
  const free=values["panel.edge"]==="free";
  const horizontal=free ? !!values["panel.horizontal"] : ["top","bottom"].includes(String(values["panel.edge"]));
  function fields(name:string,keys:string[]) {
    const list=keys.map(key=>schema?.fields.find(f=>keyOf(f)===key)).filter((f):f is Field=>!!f);
    group(name,list.length);
    for (const f of list) {
      const key=keyOf(f), value=values[key];
      const label=labels[f.name] ?? shown(f,horizontal);
      const set=(v:unknown)=>change(key,v);
      if (f.type==="boolean") {
        row(key,label,<Button toggle width={46} y={3} active={!!value} press={()=>set(!value)}/>,46);
      } else if (f.choices) {
        const choices=f.choices;
        const w=Math.min(92,Math.floor((inner-160)/choices.length)-4);
        row(key,label,choices.map((v,i)=><Button key={v} x={i*(w+4)} width={w}
          active={v===value} label={title(v)} press={()=>set(v)}/>),choices.length*(w+4)-4);
      } else if (f.type==="integer") {
        const n=Number(value), low=f.min!, high=f.max!;
        row(key,label,<>
          <Button width={32} label="−" disabled={n<=low} press={()=>set(Math.max(low,n-1))}/>
          <Entry x={36} width={76} value={String(value)} change={set} mono/>
          <Button x={116} width={32} label="+" disabled={n>=high} press={()=>set(Math.min(high,n+1))}/>
        </>,148);
      } else {
        const text=Array.isArray(value) ? JSON.stringify(value) : String(value);
        const swatch=f.type==="color";
        row(key,label,<>
          {swatch && /^#[\da-f]{6}$/i.test(text) && <Rect x={4} y={4} width={24} height={24}
            radius={radius.pill} fill={text} border={border}/>}
          <Entry x={swatch ? 36 : 0} width={fieldWidth-(swatch ? 36 : 0)}
            value={text} change={set} mono={swatch || f.type==="list"}/>
        </>,fieldWidth,f.type==="list" ? "JSON list, from 0.05 to 0.95" : undefined);
      }
    }
  }
  if (section==="theme") {
    fields("Style",["theme.language","theme.glass","theme.compact"]);
    fields("Colors",["theme.accent","theme.background"]);
    fields("Typography",["theme.uiFont","theme.monoFont"]);
    fields("Shape & motion",["theme.radius","theme.reduceMotion","theme.slideMs"]);
  } else if (section==="panel") {
    fields("Position",["panel.edge",...(free ? ["panel.horizontal","panel.x","panel.y"] : ["panel.align","panel.offset"]),"panel.rtl"]);
    fields("Dimensions",["panel.size","panel.iconSize","panel.paddingStart","panel.paddingEnd"]);
    fields("Spacing",["panel.margin","panel.windowGap"]);
    fields("Dock",["dock.visible"]);
  } else if (!managing) {
    fields(section==="tiling" ? "Window placement" : section==="session" ? "Lock & notifications" : "Window previews",
      schema?.fields.filter(f=>f.group===section).map(keyOf) ?? []);
  } else {
    rows.push(<Group key="install" height={32} width={inner}>
      <Entry x={0} width={inner-100} value={path} change={setPath} placeholder="Plugin folder or example ID"
        submit={s=>{if (s.trim()) void registry("install",s.trim());}}/>
      <Button x={inner-92} width={92} label="Install" disabled={busy || !path.trim()}
        press={()=>void registry("install",path.trim())}/>
    </Group>);
    cursor=36;
    for (const p of plugins) {
      const settings=Object.entries(p.settings ?? {});
      const shortcuts=Object.entries(p.shortcuts ?? {});
      const permissions=p.permissions?.join(", ");
      group(p.name,1+settings.length+shortcuts.length);
      row(p.id,p.active ? "Enabled" : p.enabled ? "Inactive" : "Disabled",
        <Button toggle width={46} y={3} active={p.enabled} disabled={busy || !p.version} press={()=>{
          if (!p.enabled && p.native && !p.system) setConfirm(p);
          else void registry(p.enabled ? "disable" : "enable",p.id);
        }}/>,46,`${p.system ? "Built-in" : "Local"} · ${p.version ?? p.id}`);
      for (const [name,[description,keys]] of shortcuts) {
        const missing=p.unbound?.includes(name);
        row(`${p.id}:shortcut:${name}`,description,<Text y={8} width={fieldWidth} align="end"
          {...type.label} color={missing ? color.warning : color.textSecondary}>
          {keys.split("+").map(k=>k==="LOGO" ? "Super" : k.length===1 ? k.toUpperCase() : title(k.toLowerCase())).join("+")}</Text>,fieldWidth,
          missing ? "Unavailable" : p.bound?.includes(name) ? "Bound" : undefined);
      }
      for (const [name,f] of settings) {
        const value=p.values[name], key=`${p.id}:${name}`;
        const set=(s:string)=>void registry("set",p.id,name,s);
        if (f.type==="boolean") row(key,f.label,<Button toggle width={46} y={3} active={!!value}
          disabled={busy} press={()=>set(String(!value))}/>,46);
        else row(key,f.label,<PluginEntry key={String(value)} value={String(value)} save={set} width={fieldWidth}/>,fieldWidth);
      }
      for (const line of [p.error || p.reason && p.enabled && p.reason,permissions && `Permissions: ${permissions}`]) {
        if (!line) continue;
        rows.push(<Text key={`${p.id}:${cursor}`} x={8} y={cursor+6} width={inner-16} maxLines={2}
          {...type.caption} color={line===p.error ? color.warning : color.textSecondary}>{line}</Text>);
        cursor+=38;
      }
      if (!p.system && p.version) {
        rows.push(<Button key={`update:${p.id}`} y={cursor} width={156} label="Update from source"
          disabled={busy} press={()=>void registry("update",p.id)}/>);
        cursor+=40;
      }
    }
  }
  const viewport=height-136;
  const reset=confirm==="reset";
  return <Screen output={output.name}>
    <Rect width={output.width} height={output.height} fill={color.base} opacity={0.48} onPointerDown={close}/>
    <Rect {...popupReveal(0.5,0.5)} x={x} y={y} width={width} height={height} radius={radius.panel}
      fill={glassFill} blur={blur || undefined} border={border} shadow={elevation.popup} clip>
      <FocusScope trap onEscape={close}>
        <Rect width={rail} height={height} fill={color.surface} interactive={false}/>
        <Rect x={rail} width={1} height={height} fill={color.borderSubtle} interactive={false}/>
        {rail>64 && <Text x={20} y={22} {...type.title} color={color.text}>Desktop Settings</Text>}
        {sections.map(([id,label,icon],i)=><Button key={id} icon={icon} label={rail>64 ? label : undefined}
          x={12} y={68+i*44+(id==="plugins" ? 20 : 0)} width={rail-24} active={page===i}
          press={()=>{setPage(i);setError("");if (id==="plugins") void registry();}}/>)}
        <Rect x={20} y={296} width={rail-40} height={1} fill={color.border} interactive={false}/>
        <Text x={left} y={20} {...type.header} color={color.text}>{heading}</Text>
        <Button x={width-52} y={16} width={32} icon="ui/window-close" press={close}/>
        <Group x={left} y={64} width={inner+12} height={viewport}>
          <ScrollView key={section} width={inner+12} height={viewport} bounces={false} contentStyle={{height:cursor+12}}>
            <Group width={inner} height={cursor}>{rows}</Group>
          </ScrollView>
        </Group>
        <Rect x={rail} y={height-60} width={width-rail} height={1} fill={color.borderSubtle} interactive={false}/>
        <Text x={left} y={height-44} width={inner-(managing ? 112 : 208)} maxLines={2} {...type.caption}
          color={error ? color.warning : color.textSecondary}>{error || (busy ? "Working…" : managing ?
            "Switches apply immediately. Press Enter to save text." : !schema ? "Loading…" :
            schema.fields.some(f=>values[keyOf(f)]!==f.value) ? "Unsaved changes" : "")}</Text>
        {managing ? <Button x={width-116} y={height-46} width={92} label="Refresh" disabled={busy}
          press={()=>void registry()}/> : <>
          <Button x={width-216} y={height-46} width={92} label="Reset…" disabled={!schema || busy} press={()=>setConfirm("reset")}/>
          <Button x={width-116} y={height-46} width={92} label="Save" active disabled={!schema || busy} press={()=>void save()}/>
        </>}
      </FocusScope>
      {confirm && <FocusScope trap autoFocus onEscape={()=>setConfirm(undefined)}>
        <Rect width={width} height={height} fill={color.base} opacity={0.7} onPointerDown={()=>setConfirm(undefined)}/>
        <Rect x={24} y={(height-184)/2} width={width-48} height={184} radius={radius.container} fill={color.matte} border={border}>
          <Text x={24} y={20} {...type.title} width={width-96} maxLines={1} color={color.text}>
            {reset ? "Reset desktop settings?" : `Trust ${confirm.name}?`}</Text>
          <Text x={24} y={56} width={width-96} maxLines={3} {...type.body} color={color.textSecondary}>
            {reset ? "Restore the captured profile and discard unsaved changes?" :
              "Native plugins run code with full access to your desktop and files. Only enable code you trust."}</Text>
          <Button x={24} y={128} width={92} label="Cancel" press={()=>setConfirm(undefined)}/>
          <Button x={width-232} y={128} width={160} label={reset ? "Restore defaults" : "Trust and enable"}
            press={()=>{setConfirm(undefined);if (reset) void save(true);else void registry("enable",confirm.id,"--trust-native");}}/>
        </Rect>
      </FocusScope>}
    </Rect>
  </Screen>;
}
