import {useEffect,useState} from "react";
import {Group, Rect, Text, instant, rotate, scale, translate, tween} from "smoothium";
import {cells, layouts, panels, type Layout} from "../../policy/altscape.js";
import type {OverlayProps} from "../../shell/Plugins.js";

export const effects=["lift","grow","bounce","glow","spotlight","outline","none"] as const;
export const entrances=["zoom","fade","slide","rise","drop","unfold","none"] as const;
export const scopes=["all","current","other"] as const;
export function pose(effect:unknown,distance:number) {
  return [translate(effect==="slide"?distance:0,effect==="rise"?distance:effect==="drop"?-distance:0),
    scale(effect==="zoom"?.87:1,effect==="unfold"?.15:effect==="zoom"?.87:1)];
}
export const label=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1);
export function layoutOf(value:unknown):Layout {
  return layouts.find(l=>l===value)??"overview";
}

// A stable sample keeps every visualiser legible even with no open clients.
const sample=Array.from({length:7},(_,i)=>{
  const workspace=i%4, peer=Math.floor(i/4);
  const frame=workspace===3?{x:.16,y:.12,width:.68,height:.72}:
    peer===0?{x:.05,y:.08,width:.43,height:.8}:{x:.52,y:.18,width:.43,height:.64};
  return {id:i,appId:"",title:"",width:i%3===0?800:1200,height:700,workspace,frame};
});
const room={x:6,y:5,width:96,height:49};
const spaces=[0,1,2,3];
type SheetProps=Pick<OverlayProps,"settings"|"tokens"|"Action"|"reduceMotion"|"form"> & {
  invoke:(key:string)=>void|Promise<void>;
};

export function Gallery({settings,tokens,Action,invoke,reduceMotion,form}:SheetProps) {
  const {color,type}=tokens;
  const [step,setStep]=useState(0);
  const [options,setOptions]=useState(false);
  const current=layoutOf(settings.layout);
  const motion=effects.find(e=>e===settings.motion)??"lift";
  const animate=!reduceMotion && motion!=="none";
  useEffect(()=>{
    if(!animate) return;
    const timer=setInterval(()=>setStep(i=>(i+1)%sample.length),900);
    return ()=>clearInterval(timer);
  },[animate]);
  const transition=animate?tween(Number(settings.speed)/1000,"ease-out"):instant;
  if(options) {
    const rows=[
      ["opening","Opening"],["closing","Closing"],["motion","Selection"],
      ["speed","Duration (ms)"],["scope","Workspaces"],["backdrop","Blur backdrop"],
      ["switch-on-release","Switch on release"],["titles","Window titles"],
    ];
    return <>
      <Action width={344} height={44} press={()=>setOptions(false)}>
        <Text x={14} y={12} {...type.label} color={color.text} interactive={false}>‹   Layouts</Text>
      </Action>
      {rows.map(([key,title],i)=>{
        const value=settings[key];
        const text=typeof value==="boolean"?value?"On":"Off":label(String(value));
        const show=step%2===0;
        const hide=animate && (key==="opening" || key==="closing") && value!=="none" && !show;
        return <Action key={key} y={56+i*54} width={344} height={48} press={()=>void invoke(`option:${key}`)}>
          <Text x={14} y={14} {...type.label} color={color.text} interactive={false}>{title}</Text>
          {i<3 && <Rect x={160} y={16} width={28} height={18} radius={4} interactive={false}
            transition={transition} opacity={hide?0:1} transform={hide?pose(value,12):pose("none",0)}
            fill={color.accent}/>}
          <Text x={196} y={14} width={132} align="end" {...type.label} color={color.accent}
            interactive={false}>{text}   ›</Text>
        </Action>;
      })}
    </>;
  }
  return <>
    <Action width={344} height={44} press={()=>void invoke("panel")}>
      <Text y={12} width={344} align="center" {...type.label} color={color.text} interactive={false}>
        Open window switcher
      </Text>
    </Action>
    <Text y={60} {...type.label} color={color.text}>Layouts</Text>
    {layouts.map((layout,i)=>{
      const chosen=current===layout, index=animate?step:0;
      const cards=cells(sample,room,layout,2,23,index,spaces);
      return <Action key={layout} x={i%3*118} y={86+Math.floor(i/3)*88} width={108} height={80}
        active={chosen} press={()=>void invoke(`layout:${layout}`)}>
        <Group width={108} height={80} interactive={false}>
          {chosen && <Rect width={108} height={80} radius={form?24:16}
            border={{width:1.5,color:color.accent}}/>}
          {layout==="overview" && panels(room,spaces,false,2).map(p=>
            <Rect key={p.id} {...p.content} fill={color.surfacePressed} radius={2}/>)}
          {layout==="list" && <Rect x={34} y={6} width={66} height={46} radius={4} fill={color.surfacePressed}/>}
          {cards.sort((a,b)=>a.z-b.z).map(c=>
            <Rect key={c.id} {...c.box} radius={2} transition={transition}
              transform={[translate(0,animate && c.id===index && motion==="lift"?-2:0),
                rotate(c.angle),scale(animate && c.id===index && motion==="grow"?1.12:1)]}
              opacity={motion==="spotlight" && c.id!==index?.45:1}
              fill={c.id===index?color.accent:color.textSecondary}
              shadow={motion==="glow" && c.id===index && animate?{color:color.accent,blur:6,y:0}:undefined}
              border={{width:c.id===index&&motion==="outline"&&animate?1.4:.6,
                color:c.id===index?color.accent:color.matte}}/>)}
          <Text y={57} width={108} align="center" {...type.caption}
            color={chosen?color.accent:color.text}>{label(layout)}</Text>
        </Group>
      </Action>;
    })}
    <Action y={444} width={344} height={44} press={()=>setOptions(true)}>
      <Text x={14} y={13} {...type.label} color={color.text} interactive={false}>Motion &amp; settings</Text>
      <Text x={176} y={13} width={152} align="end" {...type.label} color={color.accent} interactive={false}>
        {reduceMotion?"Reduced":`${label(motion)}  ›`}
      </Text>
    </Action>
  </>;
}
