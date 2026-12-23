import { execFile, spawn } from "node:child_process";
import { mkdirSync, renameSync, watch, writeFileSync } from "node:fs";
import { homedir, freemem, totalmem } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import {
  Component, createContext, useContext, useEffect, useRef, useState,
  type ComponentType, type ReactNode,
} from "react";
import { copyToClipboard, hasFeature, Shortcut, Text, type Feature, type OutputInfo } from "smoothium";
import type {Rectangle,WindowInfo} from "smoothium";
import registry from "../../scripts/plugins.py?url";
import portal from "../system/helpers/plugin-shortcuts.py?url";
import { baseline, form, theme } from "../settings.js";
import { notify } from "../system/notifications.js";
import * as tokens from "../ui/tokens.js";
import { isOverlayBlocked, overlayStack } from "../policy/overlayLayers.js";
import { Action, Row } from "./PanelParts.js";

type Settings = Record<string,string|number|boolean>;
type Listener = (key:string)=>void|Promise<void>;
export interface WindowSnapshot extends WindowInfo {
  workspace:number;
  workspaceIndex:number;
  monitor:string;
  home:string;
  frame:Rectangle;
  box:Rectangle;
  restoreBox?:{x:number;y:number;width?:number;height?:number};
  tiled:boolean;
  pinned?:0|1;
  maximized:boolean;
  fullscreen:boolean;
  dock?:{zoneId:string;layer:"desktop"|"ontop";opacity?:number};
}
export interface RestoreSpec {
  workspaceIndex?:number;
  output?:string;
  box?:{x:number;y:number;width?:number;height?:number};
  maximized?:boolean;
  fullscreen?:boolean;
  pinned?:0|1;
  tiled?:boolean;
  dock?:{zoneId:string;layer:"desktop"|"ontop";opacity?:number};
}
type Workspaces = {
  active:number; order:readonly number[]; stack:readonly number[];
  instance?:string|null; standalone?:boolean;
  windows:()=>{clients:WindowSnapshot[];aspect:number};
  activate:(id:number)=>void; visit:(id:number)=>void;
  move?:(id:number,workspace:number,output?:string)=>void;
  reorder?:(workspace:number,toIndex:number)=>void;
  restore?:(id:number,spec:RestoreSpec)=>void;
};
type Session = {
  outputs:OutputInfo[]; target:OutputInfo; blocked:boolean; captureBlocked?:boolean;
  workspaces:Workspaces;
};
const ui = {form, tokens, Action, notify, reduceMotion:theme.reduceMotion};
export type SurfaceProps = typeof ui & {
  settings:Settings; invoke:Listener; size:number;
  workspaces?:Workspaces; close?:()=>void; setHeight?:(height:number)=>void;
  setSetting?:(key:string,value:Settings[string])=>Promise<void>;
  openHelp?:(section?:string)=>void;
};
export type ServiceProps = Pick<Session,"outputs"|"workspaces"> & {
  settings:Settings; notify:typeof notify;
  subscribe:(handler:Listener)=>()=>void;
  setSetting:(key:string,value:Settings[string])=>Promise<void>;
};
export type OverlayProps = Session & typeof ui & {
  settings:Settings; subscribe:(handler:Listener)=>()=>void;
  setSetting:(key:string,value:Settings[string])=>Promise<void>;
};
/** A plugin-provided Desktop Overview composable. It receives the resolved
 * workspace session and owns navigation while it is mounted. */
export type OverviewProps = Omit<OverlayProps,"blocked"|"target"> & {
  view:"windows"|"apps"; output:OutputInfo; keyboard:boolean;
  close:()=>void; toggle:()=>void;
};
/** Shell callbacks exposed to composable app launcher plugins. */
export interface LauncherActions {
  lock:()=>void;
  openSettings:()=>void;
  openDisplays:()=>void;
  openQuickControls:()=>void;
  openCalendar:()=>void;
  captureScreen:()=>void;
  toggleMaximize:()=>void;
  toggleFullscreen:()=>void;
  toggleTile:()=>void;
  cycleTilingLayout:()=>void;
  cycleWorkspaceLayout:()=>void;
  setWorkspaceLayout:(mode:"floating"|"columns"|"sliding")=>void;
  cycleColumnWidth:()=>void;
  stackWindow:()=>void;
  unstackWindow:()=>void;
  toggleShowDesktop:()=>void;
  toggleOnTopDocks:()=>void;
  dockWindowOnTop:()=>void;
  dockWindowToDesktop:()=>void;
  undockWindow:()=>void;
  captureFocusedWindow:()=>void;
  openTerminal:()=>void;
  openHelp:()=>void;
}
/** A plugin-provided App Launcher composable (Raycast/Spotlight/Vicinae style).
 * Replaces the built-in Overview apps grid when enabled. */
export type LauncherProps = Omit<OverlayProps,"blocked"|"target"> & {
  output:OutputInfo; keyboard:boolean;
  close:()=>void; toggleOverview:()=>void;
  shell:LauncherActions;
};
export interface HelpPluginInfo {
  id:string; name:string; active:boolean; contributes:readonly string[];
  description?:string; docPath?:string; version?:string;
  shortcuts?:Record<string,[string,string]>;
  settings?:Record<string,{label:string;type:string;default:string|number|boolean;min?:number;max?:number;choices?:string[]}>;
}
/** A plugin-provided Interactive Help Studio composable. */
export type HelpProps = Omit<OverlayProps,"blocked"|"target"> & {
  output:OutputInfo;
  close:()=>void;
  initialSection?:string;
  plugins:readonly HelpPluginInfo[];
};
export interface DesktopPlugin {
  api:1;
  nativeShortcuts?:boolean;
  render?:ComponentType<OverlayProps>;
  service?:{render:ComponentType<ServiceProps>};
  overview?:{render:ComponentType<OverviewProps>};
  launcher?:{render:ComponentType<LauncherProps>};
  help?:{render:ComponentType<HelpProps>};
  face?:{render:ComponentType<SurfaceProps>};
  sheet?:{render:ComponentType<SurfaceProps>; height?:number};
  actions?:Record<string,(settings:Settings)=>void|Promise<void>>;
}
interface Manifest {
  id:string; name:string; version?:string; description?:string; docPath?:string;
  active:boolean; digest:string; path:string; native:boolean;
  showInPanel?:boolean;
  contributes:string[]; permissions:string[]; requires:Feature[]; values:Settings;
  overlayLayer?:string;
  settings?:Record<string,{label:string;type:string;default:string|number|boolean;min?:number;max?:number;choices?:string[]}>;
  shortcuts:Record<string,[string,string]>;
  widget:{face?:string;sheet?:string;actions?:Record<string,{type:string;text?:string}>};
}
interface Loaded extends Manifest {
  key:string; module:DesktopPlugin; fail:(error:unknown)=>void;
  bound:(actions:string[])=>void;
  invoke:Listener; subscribe:OverlayProps["subscribe"];
}
type PluginSummary = HelpPluginInfo;
const Context = createContext<Loaded[]>([]);
const CatalogContext = createContext<readonly PluginSummary[]>([]);
const WorkspacesContext = createContext<Workspaces | undefined>(undefined);
const OpenHelpContext = createContext<((section?:string)=>void) | undefined>(undefined);
export const usePlugins = () => useContext(Context);

class Boundary extends Component<{plugin:Loaded;children:ReactNode}> {
  state = {failed:false};
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch(error:unknown) { this.props.plugin.fail(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

function expand(p:Manifest,text="") {
  return text.replace(/\{([a-z0-9.-]+)\}/g,(_,key:string)=>{
    if (key==="memory" && p.permissions.includes("system.metrics"))
      return `${Math.round(100*(1-freemem()/totalmem()))}%`;
    return Object.hasOwn(p.values,key) ? String(p.values[key]) : "";
  });
}

async function load(p:Manifest):Promise<DesktopPlugin> {
  const missing = p.requires.filter(feature=>!hasFeature(feature));
  if (missing.length) throw Error(`Missing capability: ${missing.join(", ")}`);
  if (!p.native) return {api:1};
  const host = globalThis as typeof globalThis & {__smoothiumImport?:(path:string)=>Promise<DesktopPlugin>};
  if (!host.__smoothiumImport) throw Error("Rebuild the Smoothium SDK for plugin support");
  let timeout:ReturnType<typeof setTimeout>|undefined;
  const limit = new Promise<never>((_,reject)=>{
    timeout=setTimeout(()=>reject(Error("Import timed out")),5000);
  });
  const mod = await Promise.race([host.__smoothiumImport(p.path),limit]).finally(()=>clearTimeout(timeout));
  if (mod?.api!==1) throw Error("Expected a default plugin export with api: 1");
  if (p.contributes.includes("panel") && typeof mod.face?.render!=="function")
    throw Error("Missing panel face");
  if (p.contributes.includes("overlay") && typeof mod.render!=="function")
    throw Error("Missing overlay");
  if (p.contributes.includes("overview") && typeof mod.overview?.render!=="function")
    throw Error("Missing overview");
  if (p.contributes.includes("launcher") && typeof mod.launcher?.render!=="function")
    throw Error("Missing launcher");
  if (p.contributes.includes("service") && typeof mod.service?.render!=="function")
    throw Error("Missing service");
  if (p.contributes.includes("help") && typeof mod.help?.render!=="function")
    throw Error("Missing help");
  if (mod.overview && !p.contributes.includes("overview")) throw Error("Undeclared overview");
  if (mod.launcher && !p.contributes.includes("launcher")) throw Error("Undeclared launcher");
  if (mod.service && !p.contributes.includes("service")) throw Error("Undeclared service");
  if (mod.help && !p.contributes.includes("help")) throw Error("Undeclared help");
  if (mod.actions && !p.contributes.includes("actions")) throw Error("Undeclared actions");
  if (mod.sheet && (typeof mod.sheet.render!=="function" ||
      mod.sheet.height!==undefined && (!Number.isFinite(mod.sheet.height) || mod.sheet.height<1)))
    throw Error("Invalid plugin sheet");
  if (mod.actions && Object.values(mod.actions).some(action=>typeof action!=="function"))
    throw Error("Invalid plugin action");
  if (!p.contributes.includes("overlay") && !p.contributes.includes("service") && Object.keys(p.shortcuts).some(k=>!Object.hasOwn(mod.actions ?? {},k)))
    throw Error("Shortcut has no action");
  return mod;
}

function NativeShortcuts({plugin}:{plugin:Loaded}) {
  useEffect(()=>plugin.bound(Object.keys(plugin.shortcuts)),[plugin]);
  return <>{Object.entries(plugin.shortcuts).map(([name,[,keys]])=>
    <Shortcut key={name} keys={keys.split("+").map(part=>part==="LOGO"?"Super":
      part==="ALT"?"Alt":part==="SHIFT"?"Shift":part==="CTRL"?"Ctrl":part).join("+")}
      onPress={()=>void plugin.invoke(name)}/>)}</>;
}

function Shortcuts({plugin}:{plugin:Loaded}) {
  useEffect(()=>{
    if (process.env.XDG_CURRENT_DESKTOP!=="smoothium" || !process.env.DBUS_SESSION_BUS_ADDRESS) return;
    let stopped = false;
    let retry:ReturnType<typeof setTimeout>;
    function start() {
      const child = spawn("/usr/bin/python3",["-I",portal,plugin.id,JSON.stringify(plugin.shortcuts)],
        {stdio:["pipe","pipe","inherit"]});
      child.on("error",plugin.fail);
      const lines = createInterface({input:child.stdout});
      lines.on("line",key=>{
        if (stopped) return;
        if (key.startsWith("@bound:")) plugin.bound(key.slice(7).split(",").filter(Boolean));
        else if (Object.hasOwn(plugin.shortcuts,key)) void plugin.invoke(key);
      });
      child.on("close",()=>{
        if (stopped) return;
        plugin.bound([]);
        retry=setTimeout(()=>{ current=start(); },1500);
      });
      return child;
    }
    let current=start();
    return ()=>{ stopped=true; clearTimeout(retry); current.kill(); };
  },[plugin]);
  return null;
}

const exec = promisify(execFile);
async function updateSetting(p:Manifest,key:string,value:Settings[string]) {
  await exec("/usr/bin/python3",["-I",registry,"set",p.id,key,String(value)]);
}
const directory = join(process.env.XDG_CONFIG_HOME || join(homedir(),".config"),"smoothium");
const report = join(process.env.XDG_RUNTIME_DIR || directory,"smoothium-plugins.json");
const reloaders = new Set<() => void>();
/** Force active PluginHost instances to re-read plugins.json immediately. */
export function reloadPlugins(): void {
  for (const fn of reloaders) fn();
}

export function PluginHost({children,open,openHelp,...session}:Session & {
  children:ReactNode; open:(key:string)=>void; openHelp?:(section?:string)=>void;
}) {
  const [plugins,setPlugins] = useState<Loaded[]>([]);
  const [catalog,setCatalog] = useState<readonly PluginSummary[]>([]);
  const current = useRef({open,session});
  current.current={open,session};
  useEffect(()=>{
    let stopped=false, generation=0;
    let timer:ReturnType<typeof setTimeout>;
    const cache=new Map<string,Loaded>();
    const failed=new Map<string,string>();
    const errors:Record<string,string>=Object.create(null);
    const bound:Record<string,string[]>=Object.create(null);
    let digest:Record<string,string>={};
    function publish() {
      if (stopped) return;
      try {
        const temp=`${report}.${process.pid}`;
        writeFileSync(temp,JSON.stringify({pid:process.pid,digest,errors,bound}),{mode:0o600});
        renameSync(temp,report);
      } catch (error) { console.warn("[plugins] diagnostics:",error); }
    }
    function failure({id,digest,values}:Manifest,error:unknown) {
      failed.set(id,digest+JSON.stringify(values));
      errors[id]=String(error).slice(0,500);
      console.error(`[plugin:${id}]`,errors[id]);
      publish();
    }
    async function refresh() {
      const ticket=++generation;
      const {stdout}=await exec("/usr/bin/python3",["-I",registry,"list","--json","--live"],{
        env:{...process.env,DESKTOP_BASELINE:baseline?"1":"0"},maxBuffer:8*1024*1024,
      });
      if (stopped || ticket!==generation) return;
      const entries:Manifest[]=JSON.parse(stdout);
      setCatalog(entries.map(p=>({
        id:p.id,name:p.name,active:p.active,contributes:p.contributes,
        description:p.description,docPath:p.docPath,version:p.version,
        shortcuts:p.shortcuts,settings:p.settings,
      })));
      syncWatchers(entries);
      digest=Object.fromEntries(entries.map(p=>[p.id,p.digest]));
      const next:Loaded[]=[];
      for (const id of failed.keys()) {
        if (!entries.some(p=>p.id===id && p.active)) {
          failed.delete(id);
          delete errors[id];
        }
      }
      for (const p of entries) {
        if (!p.active) continue;
        if (failed.get(p.id)===p.digest+JSON.stringify(p.values)) continue;
        const old=cache.get(p.id);
        if (old?.digest===p.digest && JSON.stringify(old.values)===JSON.stringify(p.values)) {
          old.showInPanel=p.showInPanel;
          next.push(old);
          continue;
        }
        delete errors[p.id];
        failed.delete(p.id);
        try {
          const module=old?.digest===p.digest ? old.module : await load(p);
          if (stopped || ticket!==generation) return;
          let listener:Listener|undefined;
          const plugin:Loaded={...p,module,key:`plugin:${p.id}`,
            subscribe(handler) { listener=handler; return ()=>{listener=undefined;}; },
            bound(actions) {
              if (stopped || cache.get(p.id)!==plugin) return;
              bound[p.id]=actions;
              publish();
            },
            fail(error) {
              if (stopped || cache.get(p.id)!==plugin) return;
              failure(p,error);
              cache.delete(p.id);
              setPlugins(list=>list.filter(item=>item!==plugin));
            },
            async invoke(key) {
              const s = current.current.session;
              if (stopped || cache.get(p.id)!==plugin || isOverlayBlocked(p.overlayLayer, s.blocked, s.captureBlocked)) return;
              try {
                const action=p.widget.actions?.[key];
                if (action?.type==="open") current.current.open(plugin.key);
                else if (action?.type==="notify" && p.permissions.includes("notifications"))
                  notify({title:p.name,body:expand(p,action.text)});
                else if (action?.type==="copy" && p.permissions.includes("clipboard.write"))
                  copyToClipboard(expand(p,action.text));
                else if (module.actions && Object.hasOwn(module.actions,key)) await module.actions[key](p.values);
                else if (listener) await listener(key);
              } catch (error) { plugin.fail(error); }
            },
          };
          next.push(plugin);
        } catch (error) {
          if (stopped || ticket!==generation) return;
          failure(p,error);
        }
      }
      if (stopped || ticket!==generation) return;
      for (const id of Object.keys(bound)) {
        if (!next.some(plugin=>plugin.id===id && cache.get(id)===plugin)) delete bound[id];
      }
      cache.clear();
      for (const p of next) cache.set(p.id,p);
      setPlugins(next);
      publish();
    }
    const reload=()=>void refresh().catch(error=>console.error("[plugins]",error));
    reloaders.add(reload);
    /* Watch the config (enable/disable/settings) and every plugin's own
     * directory, so editing a plugin's files reloads it in place instead of
     * waiting for a plugins.json write. The digest check in refresh() keeps
     * unchanged plugins mounted as they are. */
    const dirWatchers=new Map<string,ReturnType<typeof watch>>();
    function watchDir(dir:string,recursive=false){
      if(dirWatchers.has(dir)) return;
      try {
        const w=watch(dir,{recursive},(_,name)=>{
          /* The config dir sees frequent unrelated writes; only plugins.json matters there. */
          if(dir===directory && name && name!=="plugins.json") return;
          clearTimeout(timer); timer=setTimeout(reload,80);
        });
        w.on("error",()=>{ w.close(); dirWatchers.delete(dir); });
        dirWatchers.set(dir,w);
      } catch { /* a missing plugin dir registers on the next refresh */ }
    }
    function syncWatchers(entries:Manifest[]){
      const wanted=new Set(entries.map(p=>join(p.path,"..")));
      for(const [dir,w] of dirWatchers)
        if(dir!==directory && !wanted.has(dir)){ w.close(); dirWatchers.delete(dir); }
      for(const dir of wanted) watchDir(dir,true);
    }
    try {
      mkdirSync(directory,{recursive:true,mode:0o700});
      watchDir(directory);
    } catch (error) { console.warn("[plugins]",error); }
    reload();
    return ()=>{ stopped=true; reloaders.delete(reload); clearTimeout(timer);
      for(const w of dirWatchers.values()) w.close(); };
  },[]);
  const overlays=overlayStack(plugins.filter(p=>p.contributes.includes("overlay") && p.module.render));
  const services=plugins.filter(p=>p.contributes.includes("service") && p.module.service?.render);
  return <Context.Provider value={plugins}>
    <CatalogContext.Provider value={catalog}>
      <WorkspacesContext.Provider value={session.workspaces}>
        <OpenHelpContext.Provider value={openHelp}>
          {children}
        </OpenHelpContext.Provider>
      </WorkspacesContext.Provider>
    </CatalogContext.Provider>
    {services.map(p=>{
      const Service=p.module.service!.render;
      return <Boundary key={"service:"+p.id+p.digest} plugin={p}>
        <Service outputs={session.outputs} workspaces={session.workspaces}
          settings={p.values} notify={notify} subscribe={p.subscribe}
          setSetting={(key,value)=>updateSetting(p,key,value)}/>
      </Boundary>;
    })}
    {plugins.map(p=>p.contributes.includes("shortcuts") &&
      <Boundary key={"shortcut:"+p.id+p.digest} plugin={p}>
        {p.module.nativeShortcuts
          ? !isOverlayBlocked(p.overlayLayer, session.blocked, session.captureBlocked) && <NativeShortcuts plugin={p}/> : <Shortcuts plugin={p}/>}
      </Boundary>)}
    {overlays.map(p=>{
      const Overlay=p.module.render!;
      return <Boundary key={"overlay:"+p.id+p.digest} plugin={p}>
        <Overlay {...ui} {...session} blocked={isOverlayBlocked(p.overlayLayer, session.blocked, session.captureBlocked)}
          settings={p.values} subscribe={p.subscribe}
          setSetting={(key,value)=>updateSetting(p,key,value)}/>
      </Boundary>;
    })}
  </Context.Provider>;
}

/** Render the last enabled plugin's overview composable for windows mode. The
 * built-in Overview remains the fallback. */
export function PluginOverview({session,overview,fallback,active=true}:{
  session:Pick<Session,"outputs"|"workspaces">;
  overview:Pick<OverviewProps,"view"|"output"|"keyboard"|"close"|"toggle">;
  fallback:ReactNode;
  active?:boolean;
}) {
  const plugins=usePlugins();
  const provider=[...plugins].reverse().find(p=>p.contributes.includes("overview") && p.module.overview?.render);
  if (overview.view!=="windows" || !provider) return <>{fallback}</>;
  if (!active) return null;
  const Provider=provider.module.overview!.render;
  return <Boundary key={"overview:"+provider.id+provider.digest} plugin={provider}>
    <Provider {...ui} outputs={session.outputs} workspaces={session.workspaces}
      settings={provider.values} subscribe={provider.subscribe}
      setSetting={(key,value)=>updateSetting(provider,key,value)} {...overview}/>
  </Boundary>;
}

/** Render the last enabled plugin's launcher composable for apps mode. The
 * built-in Overview apps grid remains the fallback. */
export function PluginLauncher({session,launcher,fallback,active=true}:{
  session:Pick<Session,"outputs"|"workspaces">;
  launcher:Pick<LauncherProps,"output"|"keyboard"|"close"|"toggleOverview"|"shell">;
  fallback:ReactNode;
  active?:boolean;
}) {
  const plugins=usePlugins();
  const provider=[...plugins].reverse().find(p=>p.contributes.includes("launcher") && p.module.launcher?.render);
  if (!provider) return <>{fallback}</>;
  if (!active) return null;
  const Provider=provider.module.launcher!.render;
  return <Boundary key={"launcher:"+provider.id+provider.digest} plugin={provider}>
    <Provider {...ui} outputs={session.outputs} workspaces={session.workspaces}
      settings={provider.values} subscribe={provider.subscribe}
      setSetting={(key,value)=>updateSetting(provider,key,value)} {...launcher}/>
  </Boundary>;
}

/** Render the last enabled plugin's interactive help composable. Falls back
 * to the built-in card when no help provider is enabled. */
export function PluginHelp({session,help,fallback}:{
  session:Pick<Session,"outputs"|"workspaces">;
  help:Pick<HelpProps,"output"|"close"|"initialSection">;
  fallback:ReactNode;
}) {
  const plugins=usePlugins();
  const catalog=useContext(CatalogContext);
  const provider=[...plugins].reverse().find(p=>p.contributes.includes("help") && p.module.help?.render);
  if (!provider) return <>{fallback}</>;
  const Provider=provider.module.help!.render;
  const summary=catalog.length
    ? catalog
    : plugins.map(p=>({
        id:p.id,name:p.name,active:p.active,contributes:p.contributes,
        description:p.description,docPath:p.docPath,version:p.version,
        shortcuts:p.shortcuts,settings:p.settings,
      }));
  return <Boundary key={"help:"+provider.id+provider.digest} plugin={provider}>
    <Provider {...ui} outputs={session.outputs} workspaces={session.workspaces}
      settings={provider.values} subscribe={provider.subscribe}
      setSetting={(key,value)=>updateSetting(provider,key,value)}
      plugins={summary} {...help}/>
  </Boundary>;
}

export function PluginFace({plugin:p,size}:{plugin:Loaded;size:number}) {
  const Face=p.module.face?.render;
  const workspaces=useContext(WorkspacesContext);
  const openHelp=useContext(OpenHelpContext);
  const [,tick]=useState(0);
  useEffect(()=>{
    if (!p.permissions.includes("system.metrics")) return;
    const timer=setInterval(()=>tick(n=>n+1),3000);
    return ()=>clearInterval(timer);
  },[p]);
  return <Boundary plugin={p}>{Face ?
    <Face {...ui} settings={p.values} invoke={p.invoke} size={size} workspaces={workspaces} openHelp={openHelp}/> :
    <Text width={size} y={(size-16)/2} {...tokens.type.caption} align="center" maxLines={1}
      color={tokens.color.text} interactive={false}>{expand(p,p.widget.face)}</Text>}
  </Boundary>;
}

export function PluginBody({plugin:p,close,setHeight,openHelp:openHelpProp}:{
  plugin:Loaded;close:()=>void;setHeight?:(height:number)=>void;openHelp?:(section?:string)=>void;
}) {
  const Body=p.module.sheet?.render;
  const workspaces=useContext(WorkspacesContext);
  const openHelpCtx=useContext(OpenHelpContext);
  const openHelp=openHelpProp ?? openHelpCtx;
  const actions=Object.keys(p.module.actions ?? p.widget.actions ?? {});
  return <Boundary plugin={p}>{Body ?
    <Body {...ui} settings={p.values} invoke={p.invoke} size={344} workspaces={workspaces} close={close} setHeight={setHeight}
      setSetting={(key,value)=>updateSetting(p,key,value)} openHelp={openHelp}/> : <>
    <Text width={344} y={8} maxLines={2} {...tokens.type.body} color={tokens.color.text}>
      {expand(p,p.widget.sheet ?? p.name)}
    </Text>
    {actions.map((name,i)=><Row key={name} label={name} y={48+i*48}
      press={()=>{close(); void p.invoke(name);}}/>)}
  </>}</Boundary>;
}
