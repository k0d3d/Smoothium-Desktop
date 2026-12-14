export interface Placement {
  edge?: "left"|"right"|"top"|"bottom"|"free";
  align?: "start"|"center"|"end";
  offset?: number;
  horizontal?: boolean;
  rtl?: boolean;
  x?: number;
  y?: number;
}

const clamp = (value:number, max:number) => Math.max(16,Math.min(Math.round(value),max-16));
const length = (count:number) => 16+48*count;

export function panelLayout(width:number,height:number,apps:number,placement:Placement={}) {
  const {edge="right",align="center",offset=0} = placement;
  const horizontal = edge==="top" || edge==="bottom" || (edge==="free" && !!placement.horizontal);
  const span = horizontal ? width : height;
  const cross = horizontal ? height : width;
  const limit = span-32;
  const navigation = ["apps","spaces"];
  const system = ["wifi","bluetooth","sound","quick","calendar"];
  const fixed = () => length(2)+64+length(system.length)+24;
  if (fixed()+(apps ? length(apps)+12 : 0)>limit) system.splice(0,3);
  const slots = Math.max(0,Math.floor((limit-fixed()-28)/48));
  const visible = apps>slots ? Math.max(0,slots-1) : apps;
  const keys = Array.from({length:visible},(_,i)=>`app:${i}`);
  if (visible<apps) keys.push("overflow");
  let sets = [navigation,keys,["tray"],system].filter(s=>s.length);
  if (fixed()>limit || (apps && !slots)) sets = [limit>=160 ? ["more","quick","calendar"] :
    limit>=112 ? ["more","calendar"] : ["more"]];
  if (horizontal && placement.rtl) sets.reverse().forEach(s=>s.reverse());
  const total = sets.reduce((n,s)=>n+length(s.length)+12,-12);
  const start = align==="start" ? 16 : align==="end" ? span-total-16 : (span-total)/2;
  let at = clamp(edge==="free" ? (horizontal ? placement.x : placement.y) ?? start : start+offset,span-total);
  const side = clamp(edge==="free" ? (horizontal ? placement.y : placement.x) ?? cross-80 :
    edge==="top" || edge==="left" ? 16 : cross-80,cross-64);
  const groups = sets.map(keys=>{
    const size = length(keys.length);
    const group = {keys,x:horizontal ? at : side,y:horizontal ? side : at,
      width:horizontal ? size : 64,height:horizontal ? 64 : size};
    at+=size+12;
    return group;
  });
  return {width,height,groups,horizontal,side,far:side+32>=cross/2,visible};
}

export type Rail = ReturnType<typeof panelLayout>;

export function sheet(rail:Rail,key:string,w:number,h:number) {
  const {horizontal,side,far,width,height,groups}=rail;
  const group=groups.find(g=>g.keys.includes(key)) ?? groups.find(g=>g.keys.includes("more")) ?? groups.at(-1)!;
  const center=(horizontal ? group.x : group.y)+32+48*Math.max(0,group.keys.indexOf(key));
  const room=far ? side-28 : (horizontal ? height : width)-side-92;
  const sw=Math.min(w,width-32,horizontal ? Infinity : room);
  const sh=Math.min(h,height-32,horizontal ? room : Infinity);
  const perpendicular=far ? side-12-(horizontal ? sh : sw) : side+76;
  const x=horizontal ? clamp(center-sw/2,width-sw) : perpendicular;
  const y=horizontal ? perpendicular : clamp(center-sh/2,height-sh);
  return {x,y,width:sw,height:sh,originX:horizontal ? (center-x)/sw : Number(far),
    originY:horizontal ? Number(far) : (center-y)/sh};
}
