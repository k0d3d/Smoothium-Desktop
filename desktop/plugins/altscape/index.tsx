import {Fragment,useEffect,useRef,useState} from "react";
import {Group,Mirror,Rect,Screen,Text,close,instant,rotate,scale,translate,tween,
  useFocusedWindow,useKeyboardGrab,useModifiers,type Animation} from "smoothium";
import {Icon} from "smoothium/ui";
import type {DesktopPlugin,OverlayProps} from "../../shell/Plugins.js";
import {cells,layouts,matches,ordered,panels,project,slice,type Layout,type Scope} from "../../policy/altscape.js";
import {Gallery,effects,entrances,label,layoutOf,pose,scopes} from "./gallery.js";
import {OverviewProvider} from "./overview.js";

const names={all:"All workspaces",current:"This workspace",other:"Other workspaces"};

function Switcher(props:OverlayProps) {
  const {target,blocked,subscribe,settings,workspaces:ws,Action,tokens,form}=props;
  const {blur,border,color,elevation,glassFill,type}=tokens;
  const focused=useFocusedWindow();
  const modifiers=useModifiers();
  const held=useRef(false);
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState("");
  const [index,select]=useState(0);
  const [layout,setLayout]=useState(layoutOf(settings.layout));
  const [round,setRound]=useState(0);
  const defaultScope=scopes.find(s=>s===settings.scope)??"all";
  const [scope,setScope]=useState<Scope>(defaultScope);
  const motion=effects.find(e=>e===settings.motion)??"lift";
  const animate=!props.reduceMotion && motion!=="none";
  const transition=animate?tween(Number(settings.speed)/1000,tokens.easing.snappy):instant;
  const gap=Number(settings.gap), preview=Number(settings.preview);
  const {clients:windows,aspect}=open && !blocked?ws.windows():{clients:[],aspect:16/9};
  const shown=ordered(windows,ws.stack,ws.active,scope).filter(w=>matches(w,query));
  const n=shown.length;
  const selected=Math.max(0,Math.min(index,n-1));
  const current=shown[selected];
  const step=(delta:number)=>select(i=>(i+delta+Math.max(1,n))%Math.max(1,n));
  const reset=(s:Scope)=>{setScope(s);select(0);};
  const cancel=()=>{held.current=false;setOpen(false);setQuery("");};
  const visit=(id:number)=>{cancel();ws.visit(id);};
  function activate(id=current?.id) {
    cancel();
    if(id!==undefined) ws.activate(id);
  }
  function save(key:string,value:string|number|boolean) {
    void props.setSetting(key,value).catch(()=>props.notify({title:"Altscape",body:`Could not save ${key}`}));
  }
  const pending=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const desired=useRef<Layout|undefined>(undefined);
  useEffect(()=>()=>clearTimeout(pending.current),[]);
  function change(next:Layout) {
    setLayout(next);
    desired.current=next;
    clearTimeout(pending.current);
    pending.current=setTimeout(()=>{
      if(next===settings.layout) desired.current=undefined;
      else save("layout",next);
    },240);
  }
  function cycle(delta:number) {
    change(layouts[(layouts.indexOf(layout)+delta+layouts.length)%layouts.length]);
  }
  function nextScope() {
    reset(typeof scope==="number"?"all":scopes[(scopes.indexOf(scope)+1)%scopes.length]);
  }
  useEffect(()=>{
    if(desired.current && desired.current!==settings.layout) return;
    desired.current=undefined;
    setLayout(layoutOf(settings.layout));
  },[settings.layout]);
  useEffect(()=>reset(defaultScope),[defaultScope]);
  useEffect(()=>{if(blocked) cancel();},[blocked]);
  useEffect(()=>{if(scope && typeof scope==="number" && !ws.order.includes(scope)) reset("all");},
    [scope,ws.order]);
  useEffect(()=>select(i=>Math.min(i,Math.max(0,n-1))),[n]);
  useEffect(()=>subscribe(key=>{
    if(blocked) return;
    if(key.startsWith("option:")) {
      const name=key.slice(7),value=settings[name];
      const choices:readonly (string|number|boolean)[]=name==="motion"?effects:
        name==="speed"?[100,140,180,240,320,450]:name==="scope"?scopes:
        typeof value==="boolean"?[true,false]:entrances;
      save(name,choices[(choices.indexOf(value)+1)%choices.length]);
      return;
    }
    const fromGallery=key.startsWith("layout:");
    if(fromGallery) change(layoutOf(key.slice(7)));
    if(open) {step(key==="previous"?-1:1);return;}
    // A tap can finish before the overlay mounts. Use the action source rather
    // than inferring shortcut ownership from the current modifier snapshot.
    held.current=key==="open" || key==="previous";
    const list=ordered(ws.windows().clients,ws.stack,ws.active,defaultScope);
    const first=list.findIndex(w=>w.id===focused);
    select(key==="previous"?Math.max(0,list.length-1):first===0 && list.length>1?1:0);
    setScope(defaultScope);
    setQuery("");
    setRound(r=>r+1);
    setOpen(true);
  }));
  useEffect(()=>{
    if(open && !blocked && held.current && !modifiers.includes("alt")) {
      held.current=false;
      if(settings["switch-on-release"]) activate();
    }
  },[open,blocked,modifiers]);

  useKeyboardGrab(open && !blocked?event=>{
    const {key,text,modifiers:down}=event;
    if(!event.pressed || event.repeat) return;
    if(key==="Escape") {if(query) setQuery("");else cancel();return;}
    if(key==="Return" || key==="KP_Enter" || key==="space" && !query) return activate();
    if(key==="Tab") return step(down.includes("shift")?-1:1);
    if(["Right","Down"].includes(key)) return step(1);
    if(["ISO_Left_Tab","Left","Up"].includes(key)) return step(-1);
    if(key==="Home") return select(0);
    if(key==="End") return select(Math.max(0,n-1));
    if(key==="Delete") {if(current) close(current.id);return;}
    if(key==="bracketleft" || key==="bracketright") return cycle(key==="bracketleft"?-1:1);
    if(key==="F2") return nextScope();
    if(!query && /^[1-9]$/.test(key) && ws.order[Number(key)-1]) return visit(ws.order[Number(key)-1]);
    if(key==="BackSpace") {setQuery(q=>q.slice(0,-1));select(0);return;}
    if(text && !down.includes("control") && !down.includes("logo")) {
      setQuery(q=>q+text);select(0);
    }
  }:null);

  if(!open || blocked) return null;
  const {width:W,height:H}=target;
  const header=Math.min(W-32,680), small=H<560;
  const tileH=small?44:70;
  const tileW=Math.min(tileH*1.75,(W-32)/ws.order.length-8);
  const top=96+tileH;
  const room={x:W*.055,y:top+12,width:W*.89,height:Math.max(48,H-top-92)};
  const spaces=ws.order.filter(id=>shown.some(w=>w.workspace===id));
  const grouped=layout==="overview" || layout==="columns";
  const max=layout==="list"?Math.max(1,Math.floor(room.height/58)):
    ["carousel","stack","ring","strip","fan","dock"].includes(layout)?Math.max(3,Math.floor(W/100)):n;
  const range=slice(n,selected,max);
  const cards=cells(shown.slice(range.start,range.end),room,layout,gap,preview,selected-range.start,spaces,
    !!settings.titles,aspect).sort((a,b)=>a.z-b.z);
  const detail=cards.find(c=>c.detail)?.detail;
  const bounds=cards.length?{
    left:Math.min(...cards.map(c=>c.box.x)),top:Math.min(...cards.map(c=>c.box.y)),
    right:Math.max(...cards.map(c=>c.box.x+c.box.width)),
    bottom:Math.max(...cards.map(c=>c.box.y+c.box.height)),
  }:undefined;
  const listLabelWidth=room.x+room.width*.27;
  const corner=form?12:18;
  const scopeName=typeof scope==="number"?`Workspace ${ws.order.indexOf(scope)+1}`:names[scope];
  const reveal=animate?{
    initial:settings.opening==="none"?undefined:{opacity:0,transform:pose(settings.opening,44)},transition,
    exit:settings.closing==="none"?undefined:{opacity:0,transform:pose(settings.closing,36),transition},
  }:{};
  return <Screen output={target.name}>
    <Rect width={W} height={H} fill="#080C16A8" blur={settings.backdrop?blur:0}
      onPointerDown={cancel} initial={{opacity:0}} opacity={1} transition={transition} exit={{opacity:0}}/>
    <Group width={W} height={H} {...reveal} transform={pose("none",0)} opacity={1}>
      <Rect x={(W-header)/2} y={16} width={header} height={52} radius={form?16:26}
        fill={glassFill} border={border} shadow={elevation.rail}>
        <Icon src="/usr/share/icons/Adwaita/symbolic/actions/system-search-symbolic.svg"
          x={18} y={17} size={18} tint={color.textSecondary} interactive={false}/>
        <Text x={46} y={17} width={Math.max(40,header-324)} maxLines={1} {...type.label}
          color={query?color.text:color.textSecondary}>{query||"Type to filter windows…"}</Text>
        <Text x={header-273} y={18} width={86} align="end" {...type.caption}
          color={color.textSecondary}>{n} window{n===1?"":"s"}</Text>
        <Action x={header-178} y={6} width={172} height={40} press={nextScope}>
          <Text y={12} width={172} align="center" {...type.caption} interactive={false}
            color={color.text}>{scopeName}   ·   F2</Text>
        </Action>
      </Rect>
      {ws.order.map((id,i)=>{
        const members=ordered(windows,ws.stack,ws.active,id).reverse();
        const plus=!members.length && i===ws.order.length-1;
        const lit=scope===id || typeof scope!=="number" && id===ws.active;
        return <Rect key={id} x={W/2+(i-ws.order.length/2)*(tileW+8)+4} y={80}
          width={tileW} height={tileH} radius={corner-4} fill={lit?`${color.accent}45`:glassFill}
          border={lit?{width:2,color:color.accent}:border} cursor="pointer"
          onPointerDown={()=>plus || scope===id?visit(id):reset(id)}>
          {members.map(w=><Mirror key={w.id} window={w.id} radius={3}
            {...project({x:5,y:5,width:tileW-10,height:tileH-10},w.frame)}/>)}
          {plus?<Text width={tileW} align="center" y={tileH/2-16} size={26} interactive={false}
            color={color.text}>+</Text>:<Rect x={5} y={5} width={22} height={21} radius={form?6:11}
            fill={lit?color.accent:color.matte} interactive={false}>
            <Text width={22} y={3} align="center" {...type.caption} color={lit?color.onAccent:color.text}>{i+1}</Text>
          </Rect>}
        </Rect>;
      })}
      {grouped && panels(room,spaces,layout==="columns",gap,aspect).map(p=>
        <Group key={p.id}>
          <Text x={p.box.x} y={p.box.y} width={p.box.width} align="center" {...type.caption}
            color={color.text}>Workspace {ws.order.indexOf(p.id)+1}</Text>
          {layout==="overview" && <Rect {...p.content} radius={corner} border={border}
            fill={color.surfaceHover} onPointerDown={()=>visit(p.id)}/>}
        </Group>)}
      {detail && current && <Rect {...detail} cursor="pointer" onPointerDown={()=>activate()}>
        <Mirror window={current.id} width={detail.width} height={detail.height} radius={corner}/>
      </Rect>}
      {layout==="compact" && bounds && <Rect x={bounds.left-10} y={bounds.top-10}
        width={bounds.right-bounds.left+20} height={bounds.bottom-bounds.top+20}
        radius={corner} fill={glassFill} border={border}/>}
      {cards.map(({id,box,mirror,caption,title,angle})=>{
        const active=id===current?.id;
        const radius=Math.min(corner,box.height*.14,box.width*.1);
        const bounce:Animation|undefined=active && animate && motion==="bounce"?{
          y:[0,-11,0,-4,0],composite:"add",duration:Number(settings.speed)/1000,
          key:`${round}-${layout}-${selected}-${id}`,
        }:undefined;
        return <Fragment key={id}>
          <Rect {...box} radius={radius} transition={transition} animate={bounce}
            transform={[translate(0,active && motion==="lift" && animate?-6:0),rotate(angle),
              scale(active && motion==="grow" && animate?1.045:1)]}
            opacity={!active && motion==="spotlight"?.5:1}
            fill={active?`${color.accent}${form?"66":"50"}`:color.matte}
            border={{width:active&&motion==="outline"&&animate?3:active?2:1,
              color:active?color.accent:color.border}}
            shadow={active?motion==="glow"&&animate?{color:color.accent,blur:28,y:0}:elevation.popup:undefined}
            cursor="pointer"
            onPointerMove={()=>{if(!active) select(shown.findIndex(w=>w.id===id));}}
            onPointerDown={e=>e.button===274?close(id):activate(id)}>
            <Mirror window={id} x={mirror.x-box.x} y={mirror.y-box.y} width={mirror.width}
              height={mirror.height} radius={radius*.72} transition={transition}/>
            {!!caption && <Text x={8} width={box.width-16} y={box.height-25} maxLines={1}
              align="center" {...type.caption} color={color.text} interactive={false}>{title}</Text>}
          </Rect>
          {layout==="list" && !!settings.titles && <Text x={box.x+box.width+18}
            y={box.y+box.height/2-9} width={Math.max(24,listLabelWidth-box.x-box.width-28)}
            maxLines={1} size={13} weight={active?600:400} interactive={false}
            color={active?color.text:color.textSecondary}>{title}</Text>}
        </Fragment>;
      })}
      {layout==="compact" && bounds && !!current && !!settings.titles && <Text
        x={bounds.left} y={bounds.bottom+18} width={bounds.right-bounds.left} align="center"
        maxLines={1} {...type.caption} interactive={false} color={color.text}>{current.title}</Text>}
      {!n && <Text y={room.y+room.height/2} width={W} align="center" {...type.body}
        color={color.textSecondary}>{query?"No matching windows":"No windows in this scope"}</Text>}
      <Rect x={(W-header)/2} y={H-60} width={header} height={46} radius={form?14:23}
        fill={glassFill} border={border}>
        <Action x={4} y={3} width={142} press={()=>cycle(1)}>
          <Text y={12} width={142} align="center" {...type.caption} interactive={false}
            color={color.accent}>[   {label(layout)}   ]</Text>
        </Action>
        {current && <Text x={156} y={15} width={Math.max(1,header-326)} maxLines={1}
          {...type.caption} color={color.text}>{selected+1}/{n}   {settings.titles?current.title:current.appId}</Text>}
        <Text x={header-165} y={15} {...type.caption} color={color.textSecondary}>Tab  Next    ↵  Switch</Text>
      </Rect>
    </Group>
  </Screen>;
}

const plugin:DesktopPlugin={
  api:1,nativeShortcuts:true,render:Switcher,overview:{render:OverviewProvider},
  face:{render:({size,tokens})=><Icon src="/usr/share/icons/Adwaita/symbolic/actions/view-dual-symbolic.svg"
    size={size/2} x={size/4} y={size/4} tint={tokens.color.text} interactive={false}/>},
  sheet:{render:Gallery,height:492},
};
export default plugin;
