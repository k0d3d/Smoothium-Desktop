import { useEffect, useMemo, useRef, useState } from "react";
import { close as closeWindow, Group, Image, launch, Mirror, Rect, Shortcut, Text, instant, scale, spring, translate, tween, usePersistentState, type WindowInfo } from "smoothium";
import { settingsCommand } from "../policy/activities.js";
import { FocusScope, Icon } from "smoothium/ui";
import { cycle, entries, favorites, type Entry } from "../policy/dockModel.js";
import { isUnsavedCopyNotice } from "../policy/notificationGroups.js";
import { panelLayout, sheet } from "../policy/panelLayout.js";
import { dock, form, panel, placement, theme } from "../settings.js";
import { iconFile, launchApplication, launchApplicationAction, useApplications } from "../system/applications.js";
import { useTime } from "../system/clock.js";
import { useHistory, useNotices } from "../system/notifications.js";
import { run } from "../system/source.js";
import { blur, border, color, easing, elevation, glassFill, hairline, icons, radius, type } from "../ui/tokens.js";
import { Action, Row, Sheet, SymbolIcon } from "./PanelParts.js";
import { Controls, useStatus } from "./Controls.js";
import { PluginBody, PluginFace, usePlugins } from "./Plugins.js";
import type { useIndicators } from "./Services.js";

interface Props {
  width:number; height:number; primary:boolean; windows:readonly WindowInfo[]; focused:number|null;
  spaces:number; index:number; switchBy:(delta:number)=>void; enter:()=>void;
  tray:ReturnType<typeof useIndicators>;interactive:boolean;
  overview:(mode:"windows"|"apps")=>void; activate:(id:number)=>void;
  popup:string|null; open:(page:string|null)=>void; lock:()=>void; onScreenshot:()=>void;
  openHelp?:(section?:string)=>void;
}

function Artwork({icon,name,target=40,iconSize=panel.iconSize,tintSymbolic=false}:{icon?:string;name:string;target?:number;iconSize?:number;tintSymbolic?:boolean}) {
  const src=icon && iconFile(icon);
  const size=Math.min(iconSize,target);
  if (src && tintSymbolic && src.endsWith("-symbolic.svg"))
    return <Icon src={src} size={size} x={(target-size)/2} y={(target-size)/2}
      tint={color.text} interactive={false}/>;
  return src ? <Image src={src} x={(target-size)/2} y={(target-size)/2} width={size} height={size}
    fit="contain" interactive={false}/> :
    <Text width={target} y={Math.round((target-16)/2)} size={Math.max(11,Math.min(15,Math.round(iconSize*0.46)))}
      weight={600} align="center" color={color.text} interactive={false}>
      {name.slice(0,2).toUpperCase()}</Text>;
}

export function Panel(props:Props) {
  const {width,height,primary,windows,focused,overview,activate,popup,open}=props;
  const apps=useApplications();
  const [pins,setPins]=usePersistentState<string[]|null>("desktop.favorites",null);
  useEffect(()=>{
    if (!primary || pins!==null) return;
    const override=process.env.DESKTOP_FAVORITES;
    if (override!==undefined) return setPins(favorites(override));
    let alive=true;
    void run("gsettings",["get","org.gnome.shell","favorite-apps"]).then(value=>{
      if (alive && value) setPins(old=>old ?? favorites(value));
    });
    return ()=>{alive=false;};
  },[primary,pins]);
  const pinned=useMemo(()=>entries(apps,pins ?? [],[]).map(item=>item.key),[apps,pins]);
  const items=useMemo(()=>primary && dock.visible ? entries(apps,pins ?? [],windows) : [],[primary,apps,pins,windows]);
  const {tray,interactive}=props;
  const status=useStatus();
  const now=useTime();
  const [clock24]=usePersistentState("desktop.clock24",true);
  const unread=useHistory().filter(n=>!isUnsavedCopyNotice(n)).length;
  const liveNotices=useNotices();
  const hours=String(clock24 ? now.getHours() : now.getHours()%12 || 12).padStart(2,"0");
  const minutes=String(now.getMinutes()).padStart(2,"0");
  const time=`${hours}:${minutes}`;
  const plugins=usePlugins();
  const faces=plugins.filter(p=>p.contributes.includes("panel") && p.showInPanel!==false).map(p=>p.key);
  const pluginPage=plugins.find(p=>p.key===popup);
  const [launching,setLaunching]=useState<Record<string,{count:number;until:number}>>({});
  const [pulse,setPulse]=useState(false);

  // Clear launch bounce once a new window for that app maps or timeout expires.
  useEffect(()=>{
    const keys=Object.keys(launching);
    if (!keys.length) return;
    const nowMs=Date.now();
    let changed=false;
    const next:Record<string,{count:number;until:number}>={};
    for (const k of keys) {
      const entry=launching[k]!;
      const item=items.find(it=>it.key===k);
      if ((item && item.ids.length>entry.count) || nowMs>=entry.until) {
        changed=true;
      } else {
        next[k]=entry;
      }
    }
    if (changed) setLaunching(next);
  },[items,launching]);

  const attentionKeys=useMemo(()=>{
    const set=new Set<string>();
    for (const n of liveNotices) {
      const tokensToMatch=[n.desktop,n.app].filter((v):v is string=>!!v).map(v=>v.toLowerCase().replace(/\.desktop$/,""));
      if (!tokensToMatch.length) continue;
      for (const item of items) {
        if (item.ids.includes(focused ?? -1)) continue;
        const candidates=[item.key,item.app?.id,item.name].filter((v):v is string=>!!v)
          .map(v=>v.toLowerCase().replace(/\.desktop$/,""));
        if (tokensToMatch.some(t=>candidates.some(c=>c===t || c.endsWith(`.${t}`) || t.endsWith(`.${c}`)))) {
          set.add(item.key);
        }
      }
    }
    return set;
  },[liveNotices,items,focused]);

  const trayAttention=tray.items.some(i=>i.attention);
  const hasPulse=Object.keys(launching).length>0 || attentionKeys.size>0 || trayAttention;
  useEffect(()=>{
    if (!hasPulse || theme.reduceMotion) { setPulse(false); return; }
    setPulse(true);
    const timer=setInterval(()=>{
      setPulse(p=>!p);
      setLaunching(old=>{
        const nowMs=Date.now();
        const entriesLeft=Object.entries(old).filter(([,v])=>nowMs<v.until);
        return entriesLeft.length===Object.keys(old).length ? old : Object.fromEntries(entriesLeft);
      });
    },420);
    return ()=>clearInterval(timer);
  },[hasPulse]);
  useEffect(()=>{
    if (popup?.startsWith("plugin:") && !pluginPage) open(null);
  },[popup,pluginPage]);
  const rail=panelLayout(width,height,items.length,placement,panel,faces);
  const {horizontal,far,target,thickness,paddingStart,paddingEnd,cell}=rail;
  const [hover,setHover]=useState("");
  const [tip,setTip]=useState("");
  const [source,setSource]=useState("");
  const [keyboard,setKeyboard]=useState(false);
  const [pluginHeight,setPluginHeight]=useState<{key:string;height:number}|null>(null);
  useEffect(()=>{if (!interactive || popup) setKeyboard(false);},[interactive,popup]);
  useEffect(()=>{
    setTip("");
    if (!hover || popup) return;
    const timer=setTimeout(()=>setTip(hover),400);
    return ()=>clearTimeout(timer);
  },[hover,popup]);
  useEffect(()=>{if (!popup) setSource("");},[popup]);
  const wasTray=useRef(false);
  const lastActivated=useRef(tray.activatedSeq);
  useEffect(()=>{
    if (popup==="tray") {
      tray.discover();
      wasTray.current=true;
    } else if (wasTray.current) {
      wasTray.current=false;
      if (tray.menu) tray.closeMenu();
    }
  },[popup]);
  useEffect(()=>{
    if (tray.activatedSeq!==lastActivated.current) {
      lastActivated.current=tray.activatedSeq;
      if (popup==="tray" && !tray.menu) open(null);
    }
  },[tray.activatedSeq,popup,tray.menu]);
  const selected=items.find(item=>popup===`preview:${item.key}`);
  const anchor=source || popup || "quick";
  const close=()=>open(null);
  function choose(item:Entry,button?:number,shift=false) {
    if (item.app && (button===274 || (!item.ids.length && button!==273))) {
      close();
      setLaunching(old=>({...old,[item.key]:{count:item.ids.length,until:Date.now()+2800}}));
      if (item.app.id==="org.gnome.Settings") launch(settingsCommand()!);
      else launchApplication(item.app.id);
    } else if (item.ids.length && (shift || (item.ids.length===1 && button!==273))) {
      activate(cycle(item.ids,focused));
    } else open(popup===`preview:${item.key}` ? null : `preview:${item.key}`);
  }
  const appFor=(key:string)=>key.startsWith("app:") ? items[Number(key.slice(4))] : undefined;
  const labels:Record<string,string>={apps:"Applications",
    tray:"System tray",quick:"Quick controls",overflow:"More applications",more:"More",
    calendar:now.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}),...status.labels};
  const hint=sheet(rail,tip,206,34);
  const overflow=items.slice(rail.visible);
  for (const plugin of plugins) labels[plugin.key]=plugin.name;
  const more=["apps",...(overflow.length ? ["overflow"] : []),...faces,"tray","quick","calendar"];
  const common={rail,anchor,close,page:popup ?? ""};
  const isPinned=selected && pinned.includes(selected.key);
  const list=popup==="more" ? more : [];
  function selectKey(key:string) {
    if (key==="apps") return overview("apps");
    open(popup===key ? null : key);
  }
  return <>
    {primary && interactive && <Shortcut keys="Super+F10" onPress={()=>{close();setKeyboard(!keyboard);}}/>}
    <FocusScope trap={keyboard && interactive} autoFocus={keyboard && interactive} onEscape={()=>setKeyboard(false)}>
      {rail.groups.map(group=><Rect key={group.keys[0]} x={group.x} y={group.y} width={group.width} height={group.height}
        radius={form ? Math.min(24,Math.round(thickness/2)) : Math.round(thickness/2)} fill={glassFill} blur={blur || undefined} border={border} shadow={elevation.rail}
        onPointerEnter={props.enter}>
        {group.keys.map((key,i)=>{
          const item=appFor(key);
          const plugin=plugins.find(p=>p.key===key);
          const active=item?.ids.includes(focused ?? -1);
          const isLaunching=!!(item && launching[item.key]);
          const isAttention=!!(item && attentionKeys.has(item.key));
          const divider=item && pinned.length && item===items[pinned.length];
          const activeMark = active || isLaunching;
          const markLen = activeMark ? 10 : 3;
          const markThick = activeMark ? 2 : 3;
          const lane = far ? target + paddingEnd - markThick - 1 : 1 - paddingStart;
          const step=horizontal && placement.rtl ? cell-4 : -4;
          const center=Math.round((target-24)/2);
          const hopDist=isLaunching && pulse ? (far ? -4 : 4) : 0;
          const iconScale=(isLaunching || isAttention) && pulse ? 1.09 : 1;
          const iconMotion=theme.reduceMotion ? instant : spring({duration:0.36,bounce:0.28});
          return <Group key={item ? `id:${item.key}` : key}
            x={horizontal ? group.capStart + i * cell : paddingStart}
            y={horizontal ? paddingStart : group.capStart + i * cell}>
            {!!divider && <Rect x={horizontal ? step : center} y={horizontal ? center : step} width={horizontal ? 1 : 24}
              height={horizontal ? 24 : 1} fill={color.borderSubtle} interactive={false}/>}
            {(!!item?.ids.length || isLaunching || isAttention) && <Rect
              x={horizontal ? Math.round((target-markLen)/2) : lane} y={horizontal ? lane : Math.round((target-markLen)/2)}
              width={horizontal ? markLen : markThick} height={horizontal ? markThick : markLen} radius={radius.pill}
              opacity={isLaunching && !item?.ids.length ? (pulse ? 1 : 0.35) : activeMark || isAttention ? 1 : 0.72}
              fill={isAttention ? color.warning : activeMark ? color.accent : color.textSecondary}
              transition={theme.reduceMotion ? instant : tween(0.18,easing.snappy)}
              interactive={false}/>}
            <Rect width={target} height={target}>
              <Action width={target} height={target} plain active={!!popup && anchor===key && !item}
                enter={()=>setHover(key)} leave={()=>setHover("")}
                press={e=>{
                  setKeyboard(false);
                  setSource(key);
                  if (item) choose(item,e?.button,e?.modifiers.includes("shift"));
                  else if (key==="calendar" && e?.button===273) open("notices");
                  else selectKey(key);
                }}>
                {plugin ? <PluginFace plugin={plugin} size={target}/> :
                  item ? <Group width={target} height={target} originX={0.5} originY={0.5}
                    transform={[translate(horizontal ? 0 : hopDist, horizontal ? hopDist : 0), scale(iconScale)]}
                    transition={iconMotion} interactive={false}>
                    <Artwork icon={item.app?.icon} name={item.name} target={target} iconSize={rail.iconSize}/>
                  </Group> :
                  key==="calendar" && !horizontal ? (() => {
                    const fs = target <= 32 ? 10 : 11;
                    return <Group width={target} height={target} interactive={false}>
                      <Text y={Math.round(target/2 - fs)} width={target} align="center"
                        font={type.mono} size={fs} weight={700} lineHeight={1} color={color.text} interactive={false}>
                        {hours}
                      </Text>
                      <Text y={Math.round(target/2)} width={target} align="center"
                        font={type.mono} size={fs} weight={500} lineHeight={1} color={color.textSecondary} interactive={false}>
                        {minutes}
                      </Text>
                    </Group>;
                  })() :
                  key==="calendar" || key==="overflow" ?
                    <Text y={Math.round((target-16)/2)} x={Math.round(target/2-24)} width={48} align="center" {...type.label}
                      font={type.mono} color={color.text} interactive={false}>
                      {key==="calendar" ? time : `+${overflow.length}`}</Text> :
                  key==="quick" ? [0,1,2].map(j=><Group key={j} x={Math.round(target/2-10)} y={Math.round(target/2-8)+j*7}>
                    <Rect width={20} height={2} radius={1} fill={color.text} interactive={false}/>
                    <Rect x={j===1 ? 12 : 3} y={-2} width={5} height={6} radius={2} fill={color.text} interactive={false}/>
                  </Group>) :
                  key==="tray" ? <Group x={Math.round((target-16)/2)} y={Math.floor((target-13)/2)}>
                    <Rect width={16} height={13} radius={3} border={{width:1.6,color:color.text}} interactive={false}/>
                    <Rect x={1} y={7} width={14} height={1.5} fill={color.text} interactive={false}/>
                    <Rect x={6} y={7} width={4} height={3} radius={1} fill={color.text} interactive={false}/>
                  </Group> :
                  <SymbolIcon target={target} name={key==="apps" ? "actions/view-app-grid" : status.icons[key] ?? "actions/view-more-horizontal"}/>}
                {key==="calendar" && !!unread && <Rect
                  x={horizontal ? Math.round(target/2-2) : target-6}
                  y={horizontal ? target-5 : 4}
                  width={4} height={4} radius={radius.pill}
                  fill={color.accent} interactive={false}/>}
                {key==="tray" && trayAttention && <Rect
                  x={target-12} y={Math.round(target*0.16)} width={7} height={7} radius={radius.pill}
                  originX={0.5} originY={0.5}
                  transform={[scale(pulse ? 1.3 : 1)]}
                  transition={theme.reduceMotion ? instant : tween(0.22,easing.snappy)}
                  fill={color.warning} interactive={false}/>}
              </Action>
            </Rect>
          </Group>;
        })}
      </Rect>)}
    </FocusScope>
    {tip && tip===hover && !popup && <Rect {...hint} radius={12} border={border} fill={color.matte} interactive={false}>
      <Text x={8} y={9} width={hint.width-16} maxLines={1} align="center" {...type.body} color={color.text} interactive={false}>
        {appFor(tip)?.name ?? labels[tip]}</Text>
    </Rect>}
    {popup==="tray" && (()=>{
      const menu=tray.menu, current=menu ? tray.items.find(item=>item.key===menu.key) : undefined;
      const rowH=58, rowGap=6, rowStep=rowH+rowGap;
      const listH=tray.items.length ? tray.items.length*rowStep-rowGap : 68;
      const bodyHeight=menu ? 8+menu.items.reduce((n,item)=>n+(item.separator?12:38),0)
        : listH;
      const singleLine=(s?:string)=>(s ?? "").replace(/\s*\n+\s*/g," · ").replace(/\s+/g," ").trim();
      return <Sheet {...common}
        title={menu ? singleLine(current?.title) || "App menu" : "System tray"}
        back={menu ? ()=>tray.closeMenu() : undefined}
        action={!menu && tray.items.length ? <Group>
          <Rect x={-36} y={10} width={28} height={20} radius={radius.pill}
            fill={color.surfacePressed} border={hairline} interactive={false}>
            <Text y={2} width={28} align="center" {...type.micro} font={type.mono}
              color={color.textSecondary} interactive={false}>{tray.items.length}</Text>
          </Rect>
          <Action press={close}><SymbolIcon name="ui/window-close" size={16}/></Action>
        </Group> : undefined}
        bodyHeight={Math.max(76,bodyHeight)}>
        {menu ? <>
          {!menu.items.length && <Rect width={344} height={64} radius={radius.container} fill={color.surface}
            border={hairline} interactive={false}>
            <Text x={16} y={22} width={312} {...type.body} color={color.textSecondary} interactive={false}>
              No menu items available
            </Text>
          </Rect>}
          {(()=>{
            let y=0;
            return menu.items.map(item=>{
              const top=y;
              y+=item.separator ? 12 : 38;
              if (item.separator) return <Rect key={`sep:${item.id}`} x={12} y={top+5} width={320} height={1}
                fill={color.borderSubtle} interactive={false}/>;
              if (item.submenu) return <Text key={item.id} x={12+item.depth*14} y={top+11} width={320-item.depth*14}
                maxLines={1} {...type.caption} weight={600} color={color.textSecondary} interactive={false}>
                {singleLine(item.label)}
              </Text>;
              return <Action key={item.id} x={item.depth*14} y={top} width={344-item.depth*14} height={36}
                disabled={!item.enabled}
                press={()=>{if (!item.enabled) return; tray.menuEvent(menu.key,item.id); close();}}>
                <Text x={12} y={9} width={320-item.depth*14} maxLines={1} {...type.label}
                  color={item.enabled ? color.text : color.textMuted} interactive={false}>{singleLine(item.label) || "—"}</Text>
              </Action>;
            });
          })()}
        </> : <>
          {!tray.items.length && <Rect width={344} height={68} radius={radius.container} fill={color.surface}
            border={hairline} interactive={false}>
            <Text x={16} y={14} width={312} {...type.label} color={color.text} interactive={false}>
              No background apps
            </Text>
            <Text x={16} y={36} width={312} {...type.caption} color={color.textSecondary} interactive={false}>
              Apps with system tray icons will appear here.
            </Text>
          </Rect>}
          {tray.items.map((item,i)=>{
            const hasMenu=!!(item.hasMenu || item.menu);
            const cleanTitle=singleLine(item.title) || item.key;
            const cleanTip=singleLine(item.tooltip);
            const subtitle=item.attention
              ? "Needs attention"
              : (cleanTip && cleanTip!==cleanTitle)
                ? cleanTip
                : hasMenu ? "Click to open · Menu available" : "Running in background";
            return <Group key={item.key} y={i*rowStep} width={344} height={rowH} clip>
              <Action width={344} height={rowH} press={e=>{
                const right=e?.button===273;
                const x=e?.screenX ?? 0, y=e?.screenY ?? 0;
                if (right || item.menu) tray.openMenu(item.key,x,y);
                else tray.activate(item.key,false,x,y);
              }}>
                <Rect x={10} y={11} width={36} height={36} radius={radius.control}
                  fill={color.surfaceHover} border={item.attention ? {width:1,color:color.warning} : hairline}
                  interactive={false}>
                  <Artwork icon={item.icon} name={cleanTitle} target={36} iconSize={22} tintSymbolic/>
                </Rect>
                <Text x={56} y={10} width={hasMenu ? 236 : 272} maxLines={1}
                  {...type.label} weight={600} color={color.text} interactive={false}>{cleanTitle}</Text>
                <Text x={56} y={30} width={hasMenu ? 236 : 272} maxLines={1}
                  {...type.caption} color={item.attention ? color.warning : color.textSecondary}
                  interactive={false}>{subtitle}</Text>
                {item.attention && <Rect x={hasMenu ? 290 : 326} y={26} width={6} height={6}
                  radius={radius.pill} fill={color.warning} interactive={false}/>}
              </Action>
              {hasMenu && <Group x={302} y={13} width={32} height={32}>
                <Action width={32} height={32} press={e=>{
                  e?.stopPropagation();
                  tray.openMenu(item.key,e?.screenX ?? 0,e?.screenY ?? 0);
                }}>
                  <SymbolIcon name="actions/open-menu" size={16} target={32}/>
                </Action>
              </Group>}
            </Group>;
          })}
        </>}
      </Sheet>;
    })()}
    {popup==="more" && <Sheet {...common} title="More" bodyHeight={list.length*48}>
      {list.map((key,i)=><Row key={key} y={48*i} label={labels[key]} press={()=>selectKey(key)}/>)}
    </Sheet>}
    {popup==="overflow" && <Sheet {...common} title="More applications" bodyHeight={overflow.length*48}>
      {overflow.map((item,i)=><Action key={item.key} width={344} y={i*48} press={e=>choose(item,e?.button)}>
        <Group x={6}><Artwork icon={item.app?.icon} name={item.name} iconSize={icons.action}/></Group>
        <Text x={54} y={12} width={276} maxLines={1} {...type.label} color={color.text} interactive={false}>{item.name}</Text>
      </Action>)}
    </Sheet>}
    {selected && (()=>{
      const app=selected.app;
      const appActions=app?.actions ?? [];
      const hasNewWindowAction=appActions.some(a=>/new[-_]?window/i.test(a.id) || /\bnew\s+window\b/i.test(a.name));
      const actionIcon=(id:string,name:string)=>{
        const combined=`${id} ${name}`.toLowerCase();
        if (combined.includes("private") || combined.includes("incognito") || combined.includes("guest"))
          return "status/channel-secure";
        if (combined.includes("window") || combined.includes("tab") || combined.includes("new"))
          return "actions/tab-new";
        return "actions/system-run";
      };
      const triggerLaunch=(runLaunch:()=>void)=>{
        close();
        setLaunching(old=>({...old,[selected.key]:{count:selected.ids.length,until:Date.now()+2800}}));
        runLaunch();
      };
      const winCount=selected.ids.length;
      const showGenericLaunch=!!app && !hasNewWindowAction;
      const launchRows=(showGenericLaunch ? 1 : 0)+appActions.length;
      const lifecycleRows=(app ? 1 : 0)+(winCount > 0 ? 1 : 0);
      const winH=winCount ? winCount*64-8 : 0;
      const sep1=winH > 0 && (launchRows > 0 || lifecycleRows > 0) ? 14 : 0;
      const launchH=launchRows ? launchRows*44-4 : 0;
      const sep2=launchH > 0 && lifecycleRows > 0 ? 14 : 0;
      const lifeH=lifecycleRows ? lifecycleRows*44-4 : 0;
      const totalH=Math.max(48,winH+sep1+launchH+sep2+lifeH);
      let cursorY=0;
      return <Sheet {...common} title={winCount ? `${selected.name} · ${winCount}` : selected.name} bodyHeight={totalH}>
        {selected.ids.map(id=>{
          const w=windows.find(item=>item.id===id);
          if (!w) return null;
          const y=cursorY;
          cursorY+=64;
          const s=Math.min(84/Math.max(1,w.width),44/Math.max(1,w.height));
          return <Group key={id} y={y} width={344} height={56}>
            <Action width={344} height={56} active={id===focused} press={()=>activate(id)}>
              <Mirror window={id} x={52-w.width*s/2} y={28-w.height*s/2} width={w.width*s} height={w.height*s}/>
              <Text x={104} y={12} width={196} maxLines={2} {...type.body} color={color.text} interactive={false}>
                {w.title || selected.name}
              </Text>
            </Action>
            <Group x={308} y={14} width={28} height={28}>
              <Action width={28} height={28} plain press={e=>{e?.stopPropagation(); closeWindow(id);}}>
                <SymbolIcon name="ui/window-close" size={14} target={28} tint={color.textSecondary}/>
              </Action>
            </Group>
          </Group>;
        })}
        {sep1 > 0 && (()=>{
          const y=cursorY-2;
          cursorY+=sep1-8;
          return <Rect key="sep-win" y={y} width={344} height={1} fill={color.borderSubtle} interactive={false}/>;
        })()}
        {showGenericLaunch && app && (()=>{
          const y=cursorY;
          cursorY+=44;
          return <Row key="open-new" y={y} icon="actions/tab-new"
            label={winCount > 0 ? "New Window" : "Open"}
            press={()=>triggerLaunch(()=>{
              if (app.id==="org.gnome.Settings") launch(settingsCommand()!);
              else launchApplication(app.id);
            })}/>;
        })()}
        {app && appActions.map(act=>{
          const y=cursorY;
          cursorY+=44;
          return <Row key={`act:${act.id}`} y={y} icon={actionIcon(act.id,act.name)} label={act.name}
            press={()=>triggerLaunch(()=>launchApplicationAction(app.id,act.id))}/>;
        })}
        {sep2 > 0 && (()=>{
          const y=cursorY+4;
          cursorY+=sep2-4;
          return <Rect key="sep-life" y={y} width={344} height={1} fill={color.borderSubtle} interactive={false}/>;
        })()}
        {app && (()=>{
          const y=cursorY;
          cursorY+=44;
          return <Row key="pin" y={y} icon={isPinned ? "actions/list-remove" : "actions/view-pin"}
            label={isPinned ? "Remove from Dock" : "Pin to Dock"}
            press={()=>{setPins(isPinned ? pinned.filter(id=>id!==selected.key) : [...pinned,selected.key]);close();}}/>;
        })()}
        {winCount > 0 && (()=>{
          const y=cursorY;
          cursorY+=44;
          return <Row key="quit" y={y} icon="actions/application-exit" danger
            label={winCount > 1 ? `Close All ${winCount} Windows` : "Quit"}
            press={()=>{for (const id of selected.ids) closeWindow(id); close();}}/>;
        })()}
      </Sheet>;
    })()}
    {pluginPage && <Sheet {...common} title={pluginPage.name}
      bodyHeight={(pluginHeight?.key===pluginPage.key ? pluginHeight.height : undefined) ?? pluginPage.module.sheet?.height ??
        48*(1+Object.keys(pluginPage.module.actions ?? pluginPage.widget.actions ?? {}).length)}>
      <PluginBody plugin={pluginPage} close={close} openHelp={props.openHelp}
        setHeight={height=>setPluginHeight(old=>old?.key===pluginPage.key && old.height===height ? old : {key:pluginPage.key,height})}/>
    </Sheet>}
    <Controls {...props} {...common} status={status}/>
  </>;
}
