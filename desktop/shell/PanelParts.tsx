import { useState, type ReactNode } from "react";
import { Group, instant, Rect, scale, Text, translate, tween, type StagePointerEvent } from "smoothium";
import { FocusScope, Icon, ScrollView, Slider, useFocusable } from "smoothium/ui";
import { form, panel as panelSettings, theme } from "../settings.js";
import { border, blur, color, easing, elevation, glassFill, icons, radius, type } from "../ui/tokens.js";
import { sheet, type Rail } from "../policy/panelLayout.js";

const symbolSize = Math.min(icons.control, Math.max(icons.tray, Math.round(panelSettings.iconSize * 0.56)));

export function SymbolIcon({name,size=symbolSize,x=0,y=0,target=40,tint=color.text}:{
  name:string;size?:number;x?:number;y?:number;target?:number;tint?:string;
}) {
  return <Icon src={`/usr/share/icons/Adwaita/symbolic/${name}-symbolic.svg`} size={size}
    x={x+(target-size)/2} y={y+(target-size)/2} tint={tint} interactive={false}/>;
}

export function Action({x=0,y=0,width=40,height=40,active=false,plain=false,disabled=false,press,children,enter,leave}:{
  x?:number;y?:number;width?:number;height?:number;active?:boolean;plain?:boolean;disabled?:boolean;
  press:(event?:StagePointerEvent)=>void;children:ReactNode;enter?:()=>void;leave?:()=>void;
}) {
  const [hover,setHover]=useState(false);
  const [held,setHeld]=useState(false);
  const focus=useFocusable({disabled,onKeyDown:e=>{
    if (e.pressed && !e.repeat && ["Return","space","KP_Enter"].includes(e.key)) {
      press();
      return true;
    }
  }});
  const round=width===height && width<=56;
  const inset=round && !form ? 2 : 0;
  const activeFill=form ? color.accent+"3F" : color.surfacePressed;
  const fill=disabled ? (plain ? "#FFFFFF00" : color.surface) :
    held ? color.surfacePressed :
    hover ? color.surfaceHover :
    active ? activeFill :
    plain ? "#FFFFFF00" : color.surface;
  const btnRadius=round ? (form ? radius.pill : radius.control) : radius.control;
  const rim=!disabled && (focus.focusVisible || active) ? {width:1,color:color.accent} : undefined;
  return <Rect x={x} y={y} width={width} height={height} cursor={disabled ? "default" : "pointer"} opacity={disabled ? 0.42 : 1}
    onPointerEnter={()=>{if (!disabled) setHover(true);enter?.();}} onPointerLeave={()=>{setHover(false);setHeld(false);leave?.();}}
    onPointerDown={e=>{if (!disabled) {setHeld(true);press(e);}}} onPointerUp={()=>setHeld(false)}>
    <Group width={width} height={height} transform={[scale(held && !theme.reduceMotion ? .97 : 1)]}
      transition={held || theme.reduceMotion ? instant : tween(.08,easing.snappy)}>
      <Rect x={inset} y={inset} width={width-2*inset} height={height-2*inset} radius={btnRadius}
        fill={fill} transition={held || theme.reduceMotion ? instant : tween(.11,easing.snappy)}
        border={rim} interactive={false}/>
      {children}
    </Group>
  </Rect>;
}

export function Row({label,icon,active,danger,press,x=0,y,width=344}:{
  label:string;icon?:string;active?:boolean;danger?:boolean;press:()=>void;x?:number;y:number;width?:number;
}) {
  const ink = danger ? color.danger : color.text;
  return <Action {...{x,y,width,active,press}}>
    {icon && <SymbolIcon name={icon} size={18} x={4} tint={ink}/>}
    <Text x={icon ? 44 : 14} y={12} width={width-(icon ? 56 : 28)} maxLines={1} {...type.label}
      color={ink} interactive={false}>{active ? "✓  " : ""}{label}</Text>
  </Action>;
}

export function Sheet({rail,anchor,title,close,back,action,children,bodyHeight,page}:{
  rail:Rail;anchor:string;title:string;close:()=>void;back?:()=>void;action?:ReactNode;
  children:ReactNode;bodyHeight:number;page:string;
}) {
  const box=sheet(rail,anchor,392,bodyHeight+104);
  const d=rail.far ? 6 : -6;
  const transform=[translate(rail.horizontal ? 0 : d,rail.horizontal ? d : 0),scale(.97)];
  const reveal=theme.reduceMotion ? {} : {
    initial:{opacity:0,transform},transition:tween(.3,easing.snappy),
    exit:{opacity:0,transform,transition:tween(.15,easing.exit)},
  };
  const viewport=box.height-96;
  // Keep absolute coordinates inside one child: ScrollView lays siblings out
  // in a flex column, which would otherwise add each row's height twice.
  const content=<Group width={344} height={bodyHeight}>{children}</Group>;
  return <Rect {...box} {...reveal} radius={radius.panel} fill={glassFill} blur={blur || undefined}
    border={border} shadow={elevation.popup} clip>
    <FocusScope trap onEscape={close}>
      <Group x={24} y={24}>
        {back && <Action press={back}><SymbolIcon name="actions/go-previous" size={18}/></Action>}
        <Text x={back ? 52 : 0} y={9} {...type.header} color={color.text} width={box.width-152} maxLines={1}>{title}</Text>
        <Group x={box.width-88}>{action ?? <Action press={close}><SymbolIcon name="ui/window-close" size={16}/></Action>}</Group>
      </Group>
      <Group x={24} y={80} key={page}>
        {viewport>=bodyHeight && box.width===392 ? content :
          <ScrollView width={box.width-48} height={viewport} bounces={false}
            contentStyle={{height:bodyHeight+8}}>
            {box.width===392 ? content : <ScrollView horizontal width={box.width-48} height={bodyHeight}
              contentStyle={{width:344}}>{content}</ScrollView>}
          </ScrollView>}
      </Group>
    </FocusScope>
  </Rect>;
}

export function Level({y,value,change,icon,detail,muted,muteButton}:{
  y:number;value?:number;change:(value:number)=>void;icon:string;detail:()=>void;muted?:boolean;muteButton?:boolean;
}) {
  const track={height:form ? 40 : 32,y:form ? 0 : 4,radius:20};
  return <Group y={y}>
    <Slider width={296} style={{height:40}} disabled={value===undefined} value={Math.min(1,value ?? 0)}
      onValueChange={change} railStyle={{...track,fill:color.surfaceHover}}
      fillStyle={{...track,fill:value && !muted ? theme.accent+"66" : "#FFFFFF00"}}
      thumbStyle={{width:form ? 16 : 2,height:16,y:12,radius:8,opacity:value===undefined ? 0 : 1,fill:color.text}}/>
    <SymbolIcon name={icon} x={4} size={18}/>
    <Text x={168} y={12} width={112} align="end" {...type.label} font={type.mono} color={color.text} interactive={false}>
      {value===undefined ? "Unavailable" : muted ? "Muted" : `${Math.round(value*100)}%`}</Text>
    <Action x={304} press={detail}><SymbolIcon name={muteButton ? muted ? "status/audio-volume-high" : "status/audio-volume-muted" : "actions/go-next"} size={16}/></Action>
  </Group>;
}
