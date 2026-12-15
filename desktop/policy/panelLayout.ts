export interface Placement {
  edge?: "left"|"right"|"top"|"bottom"|"free";
  align?: "start"|"center"|"end";
  offset?: number;
  horizontal?: boolean;
  rtl?: boolean;
  x?: number;
  y?: number;
}

export interface PanelMetrics {
  /** Island thickness across its short axis. */
  size?: number;
  /** Rendered app icon size, centred in the target cell. */
  iconSize?: number;
  /** Inner spacing on the physical left (vertical) or top (horizontal) side. */
  paddingStart?: number;
  /** Inner spacing on the physical right (vertical) or bottom (horizontal) side. */
  paddingEnd?: number;
  /** Gap from the output edge. */
  margin?: number;
}

// Defaults in logical pixels: a 48px island with a 40px target, equal 4px
// inner margins and a 4px gap from the output edge.
export const RAIL = {
  size: 48,
  iconSize: 32,
  paddingStart: 4,
  paddingEnd: 4,
  margin: 4,
  inner: 8,
  gap: 12,
  sheetGap: 12,
  sheetMargin: 16,
} as const;

const clamp = (value:number, low:number, high:number) => Math.max(low,Math.min(Math.round(value),high));

export function panelLayout(width:number,height:number,apps:number,placement:Placement={},
                            metrics:PanelMetrics={},plugins:readonly string[]=[]) {
  const {edge="right",align="center",offset=0} = placement;
  const thickness = Math.max(16,Math.round(metrics.size ?? RAIL.size));
  const paddingStart = Math.max(0,Math.round(metrics.paddingStart ?? RAIL.paddingStart));
  const paddingEnd = Math.max(0,Math.round(metrics.paddingEnd ?? RAIL.paddingEnd));
  const iconSize = Math.max(8,Math.round(metrics.iconSize ?? RAIL.iconSize));
  const margin = Math.max(0,Math.round(metrics.margin ?? RAIL.margin));
  const target = Math.max(8,thickness-paddingStart-paddingEnd);
  const cell = target+RAIL.inner;
  const thicknessNow = paddingStart+target+paddingEnd;
  // Multi-item pill islands have semi-circular end caps; add extra main-axis
  // cap padding so the first and last app icons clear the curved rim cleanly.
  const capExtra = (count:number) => count>1 ? Math.max(4,Math.round(thicknessNow*0.16)) : 0;
  const length = (count:number) => paddingStart+paddingEnd+2*capExtra(count)+target*count+RAIL.inner*(count-1);
  const horizontal = edge==="top" || edge==="bottom" || (edge==="free" && !!placement.horizontal);
  const span = horizontal ? width : height;
  const cross = horizontal ? height : width;
  const limit = span-2*margin;
  const navigation = ["apps"];
  const system = ["wifi","bluetooth","sound","quick","calendar"];
  // Navigation, tray and system fit, leaving room for an apps island between.
  const fixed = () => length(navigation.length)+length(1)+length(system.length)+2*RAIL.gap+
    (plugins.length ? length(plugins.length)+RAIL.gap : 0);
  if (fixed()+(apps ? length(apps)+RAIL.gap : 0)>limit) system.splice(0,3);
  const space = limit-fixed()-RAIL.gap;
  const slots = Math.max(0,Math.floor((space-paddingStart-paddingEnd-2*capExtra(2)+RAIL.inner)/cell));
  const visible = apps>slots ? Math.max(0,slots-1) : apps;
  const keys = Array.from({length:visible},(_,i)=>`app:${i}`);
  if (visible<apps) keys.push("overflow");
  let sets = [navigation,keys,[...plugins],["tray"],system].filter(s=>s.length);
  if (fixed()>limit || (apps && !slots)) {
    const fallbacks = [["more","quick","calendar"],["more","calendar"],["more"]];
    sets = [fallbacks.find(keys=>length(keys.length)<=limit) ?? ["more"]];
  }
  if (horizontal && placement.rtl) sets.reverse().forEach(s=>s.reverse());
  const total = sets.reduce((n,s)=>n+length(s.length)+RAIL.gap,-RAIL.gap);
  const start = align==="start" ? margin : align==="end" ? span-total-margin : (span-total)/2;
  const nearSide = edge==="top" || edge==="left";
  const free = edge==="free";
  const requestedSide = free ? (horizontal ? placement.y : placement.x) : undefined;
  const requestedAlong = free ? (horizontal ? placement.x : placement.y) : undefined;
  const side = clamp(requestedSide ?? (nearSide ? margin : cross-thicknessNow-margin),
    margin,cross-thicknessNow-margin);
  let at = clamp(requestedAlong ?? start+offset,margin,span-total-margin);
  const groups = sets.map(keys=>{
    const extra = capExtra(keys.length);
    const size = length(keys.length);
    const group = {keys,x:horizontal ? at : side,y:horizontal ? side : at,
      width:horizontal ? size : thicknessNow,height:horizontal ? thicknessNow : size,
      capStart:paddingStart+extra,capEnd:paddingEnd+extra};
    at+=size+RAIL.gap;
    return group;
  });
  return {width,height,groups,horizontal,side,far:side+thicknessNow/2>=cross/2,visible,
    thickness:thicknessNow,target,cell,iconSize,paddingStart,paddingEnd,margin};
}

export type Rail = ReturnType<typeof panelLayout>;

export function sheet(rail:Rail,key:string,w:number,h:number) {
  const {horizontal,side,far,width,height,groups,thickness,target,cell}=rail;
  const group=groups.find(g=>g.keys.includes(key)) ?? groups.find(g=>g.keys.includes("more")) ?? groups.at(-1)!;
  const center=(horizontal ? group.x : group.y)+group.capStart+target/2+cell*Math.max(0,group.keys.indexOf(key));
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
