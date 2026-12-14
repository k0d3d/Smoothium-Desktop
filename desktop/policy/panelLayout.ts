export interface Placement {
  edge?: "left"|"right"|"top"|"bottom"|"free";
  align?: "start"|"center"|"end";
  offset?: number;
  horizontal?: boolean;
  rtl?: boolean;
  x?: number;
  y?: number;
}

// Rail metrics in logical pixels. A 40px target gets equal 6px margins on
// both sides (52px islands); the rail sits 8px from the output edge.
export const RAIL = {
  item: 40,
  inner: 8,
  padding: 6,
  thickness: 52,
  cell: 48,
  gap: 12,
  clearance: 8,
  sheetGap: 12,
  sheetMargin: 16,
} as const;

const clamp = (value:number, low:number, high:number) => Math.max(low,Math.min(Math.round(value),high));
const length = (count:number) => count > 0
  ? 2*RAIL.padding + RAIL.item*count + RAIL.inner*(count-1)
  : 2*RAIL.padding - RAIL.inner;

export function panelLayout(width:number,height:number,apps:number,placement:Placement={}) {
  const {edge="right",align="center",offset=0} = placement;
  const horizontal = edge==="top" || edge==="bottom" || (edge==="free" && !!placement.horizontal);
  const span = horizontal ? width : height;
  const cross = horizontal ? height : width;
  const limit = span-2*RAIL.clearance;
  const navigation = ["apps","spaces"];
  const system = ["wifi","bluetooth","sound","quick","calendar"];
  // Navigation, tray and system fit, leaving room for an apps island between.
  const fixed = () => length(2)+length(1)+length(system.length)+2*RAIL.gap;
  if (fixed()+(apps ? length(apps)+RAIL.gap : 0)>limit) system.splice(0,3);
  const slots = Math.max(0,Math.floor((limit-fixed()-RAIL.gap-length(0))/RAIL.cell));
  const visible = apps>slots ? Math.max(0,slots-1) : apps;
  const keys = Array.from({length:visible},(_,i)=>`app:${i}`);
  if (visible<apps) keys.push("overflow");
  let sets = [navigation,keys,["tray"],system].filter(s=>s.length);
  if (fixed()>limit || (apps && !slots)) {
    const fallbacks = [["more","quick","calendar"],["more","calendar"],["more"]];
    sets = [fallbacks.find(keys=>length(keys.length)<=limit) ?? ["more"]];
  }
  if (horizontal && placement.rtl) sets.reverse().forEach(s=>s.reverse());
  const total = sets.reduce((n,s)=>n+length(s.length)+RAIL.gap,-RAIL.gap);
  const start = align==="start" ? RAIL.clearance : align==="end" ? span-total-RAIL.clearance : (span-total)/2;
  const nearSide = edge==="top" || edge==="left";
  const free = edge==="free";
  const requestedSide = free ? (horizontal ? placement.y : placement.x) : undefined;
  const requestedAlong = free ? (horizontal ? placement.x : placement.y) : undefined;
  const side = clamp(requestedSide ?? (nearSide ? RAIL.clearance : cross-RAIL.thickness-RAIL.clearance),
    RAIL.clearance,cross-RAIL.thickness-RAIL.clearance);
  let at = clamp(requestedAlong ?? start+offset,RAIL.clearance,span-total-RAIL.clearance);
  const groups = sets.map(keys=>{
    const size = length(keys.length);
    const group = {keys,x:horizontal ? at : side,y:horizontal ? side : at,
      width:horizontal ? size : RAIL.thickness,height:horizontal ? RAIL.thickness : size};
    at+=size+RAIL.gap;
    return group;
  });
  return {width,height,groups,horizontal,side,far:side+RAIL.thickness/2>=cross/2,visible,
    thickness:RAIL.thickness,padding:RAIL.padding,clearance:RAIL.clearance};
}

export type Rail = ReturnType<typeof panelLayout>;

export function sheet(rail:Rail,key:string,w:number,h:number) {
  const {horizontal,side,far,width,height,groups,thickness}=rail;
  const group=groups.find(g=>g.keys.includes(key)) ?? groups.find(g=>g.keys.includes("more")) ?? groups.at(-1)!;
  const center=(horizontal ? group.x : group.y)+thickness/2+RAIL.cell*Math.max(0,group.keys.indexOf(key));
  const cross = horizontal ? height : width;
  const room=far ? side-RAIL.sheetGap-RAIL.sheetMargin
    : cross-side-thickness-RAIL.sheetGap-RAIL.sheetMargin;
  const sw=Math.min(w,width-2*RAIL.sheetMargin,horizontal ? Infinity : room);
  const sh=Math.min(h,height-2*RAIL.sheetMargin,horizontal ? room : Infinity);
  const perpendicular=far ? side-RAIL.sheetGap-(horizontal ? sh : sw)
    : side+thickness+RAIL.sheetGap;
  const x=horizontal ? clamp(center-sw/2,RAIL.sheetMargin,width-sw-RAIL.sheetMargin) : perpendicular;
  const y=horizontal ? perpendicular : clamp(center-sh/2,RAIL.sheetMargin,height-sh-RAIL.sheetMargin);
  return {x,y,width:sw,height:sh,originX:horizontal ? (center-x)/sw : Number(far),
    originY:horizontal ? Number(far) : (center-y)/sh};
}
