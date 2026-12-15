export const layouts = ["grid","strip","carousel","ring","list","overview",
  "stack","dock","compact","spread","columns","fan"] as const;
export type Layout = typeof layouts[number];
export type Scope = "all" | "current" | "other" | number;
export interface Rect {x:number; y:number; width:number; height:number}
export interface WindowItem {
  id:number; title:string; appId:string; width:number; height:number;
  workspace:number; frame:Rect;
}

export function appLabel(appId:string) {
  const last=appId.split(".").at(-1) || appId;
  return last.charAt(0).toUpperCase()+last.slice(1);
}

export function matches(w:WindowItem,query:string) {
  const q=query.trim().toLowerCase();
  return [w.title,w.appId,appLabel(w.appId)].some(s=>s.toLowerCase().includes(q));
}

export function ordered(windows:readonly WindowItem[],stack:readonly number[],active:number,scope:Scope) {
  const rank=new Map(stack.map((id,i)=>[id,i]));
  return windows.filter(w=>scope==="all" || (scope==="other" ? w.workspace!==active :
    w.workspace===(scope==="current"?active:scope)))
    .sort((a,b)=>(rank.get(b.id)??-1)-(rank.get(a.id)??-1));
}

export function slice(count:number,selected:number,max:number) {
  const start=Math.max(0,Math.min(count-max,selected-Math.floor(max/2)));
  return {start,end:Math.min(count,start+max)};
}

function center(r:Rect,width:number,height:number):Rect {
  return {x:r.x+(r.width-width)/2,y:r.y+(r.height-height)/2,width,height};
}

export function project(r:Rect,f:Rect):Rect {
  return {x:r.x+r.width*f.x,y:r.y+r.height*f.y,width:r.width*f.width,height:r.height*f.height};
}

function fit(r:Rect,aspect:number) {
  const width=Math.min(r.width,r.height*aspect);
  return center(r,width,width/aspect);
}

// Centre partial rows and bound the gap even for tiny gallery previews.
function grid(r:Rect,n:number,cols:number,gap:number,i:number):Rect {
  const rows=Math.ceil(n/cols), row=Math.floor(i/cols);
  const g=Math.min(gap,r.width/cols*.35,r.height/rows*.35);
  const width=(r.width+g)/cols-g,height=(r.height+g)/rows-g;
  return {x:r.x+(i%cols+(cols-Math.min(cols,n-row*cols))/2)*(width+g),
    y:r.y+row*(height+g),width,height};
}

export function panels(room:Rect,spaces:readonly number[],columns:boolean,gap:number,aspect=16/9) {
  const n=spaces.length;
  const cols=columns?n:Math.min(n,Math.ceil(Math.sqrt(n*room.width/room.height/aspect)));
  return spaces.map((id,i)=>{
    const box=grid(room,n,cols,gap,i);
    const label=Math.min(30,box.height*.15);
    const content={...box,y:box.y+label,height:box.height-label};
    const screen=columns?content:fit(content,aspect);
    return {id,box:{...box,y:screen.y-label},content:screen};
  });
}

export function cells(items:readonly WindowItem[],room:Rect,layout:Layout,gap:number,preview:number,
                      selected=0,spaces:readonly number[]=[],titles=false,screenAspect=16/9) {
  const n=items.length,{width:W,height:H}=room;
  const groups=panels(room,spaces,layout==="columns",gap,screenAspect);
  const cols=Math.min(n,Math.ceil(Math.sqrt(n*W/H/1.55)));
  const compactCols=Math.max(1,Math.min(n,Math.round(W/(preview*.8+gap))));
  const compactRows=Math.ceil(n/compactCols);
  const compact=center(room,Math.min(W,compactCols*(preview*.8+gap)-gap),
    Math.min(H,compactRows*(preview*.5+gap)-gap));
  return items.map((w,i)=>{
    const active=i===selected, d=(i-selected+n+Math.floor(n/2))%n-Math.floor(n/2);
    const distance=Math.abs(d);
    const aspect=Math.max(1,w.width)/Math.max(1,w.height);
    let angle=0, z=active?n+1:n-i;
    function place():Rect {
      switch(layout) {
        case "overview":
        case "columns": {
          const panel=groups.find(p=>p.id===w.workspace)!;
          if(layout==="overview") return project(panel.content,w.frame);
          const group=items.filter(v=>v.workspace===w.workspace);
          const slot=grid(panel.content,group.length,1,gap,group.indexOf(w));
          return fit(slot,1.55);
        }
        case "list": {
          const row=grid(room,n,1,gap,i);
          return {...row,width:W*.24};
        }
        case "grid": {
          const slot=grid(room,n,cols,gap,i);
          return fit(center(slot,Math.min(preview,slot.width),slot.height),1.48);
        }
        case "spread": return fit(grid(room,n,cols,gap,i),aspect);
        case "compact": return fit(grid(compact,n,compactCols,gap,i),1.6);
        case "strip":
        case "dock": {
          const dock=layout==="dock",size=dock?preview*.65:preview;
          const band=center(room,Math.min(W,n*(size+gap)-gap),H);
          const card=fit(grid(band,n,n,gap,i),1.55);
          if(dock) card.y=room.y+H-card.height-(active?card.height*.23:0);
          return card;
        }
        case "stack": {
          const depth=(i-selected+n)%n;
          z=n-depth;
          const width=Math.min(W*.68,H,preview*1.7)*(1-.28*depth/n);
          const card=center(room,width,width*.62);
          card.x+=W*.17*(depth/n-.5);
          card.y+=H*.26*(.5-depth/n);
          return card;
        }
        case "carousel": {
          z=n-distance;
          const width=Math.min(preview*1.5,W*.38,H*1.4)/(1+distance*.36);
          const card=center(room,width,width*.65);
          card.x+=Math.sign(d)*W*.46*(1-Math.exp(-distance*.75));
          return card;
        }
        case "ring": {
          const rad=2*Math.PI*d/n;
          const width=Math.min(preview,W*.25,H*.45,2*W/n);
          const card=center(room,width,width*.65);
          if(n>1) {
            card.x+=Math.sin(rad)*(W-width)*.48;
            card.y+=Math.cos(rad)*(H-card.height)*.48;
          }
          return card;
        }
        case "fan": {
          const t=(i-(n-1)/2)/Math.max(1,(n-1)/2);
          angle=t*Math.min(46,(n-1)*7);
          const width=Math.min(preview,W/(1.5+Math.min(5,n*.65)),H*.7);
          const card=center(room,width,width*.64);
          card.x+=t*Math.min(W*.49-width*.68,width*.32*(n-1));
          card.y+=width*(.48*t*t-.16-(active?.19:0));
          if(active) angle*=.45;
          return card;
        }
      }
    }
    const slot=place();
    const box=["grid","strip","stack","dock","columns","carousel","fan","ring","list"].includes(layout)
      ? fit(slot,Math.min(2.4,Math.max(.62,aspect))) : slot;
    const detail=active && layout==="list"?
      fit({...room,x:room.x+W*.27,width:W*.73},aspect):undefined;
    const caption=titles && !["compact","overview","list"].includes(layout) &&
      box.width>=100 && box.height>=78 ? 24:0;
    const pad=Math.min(5,box.width*.05,box.height*.05);
    const mirror=fit({x:box.x+pad,y:box.y+pad,width:box.width-2*pad,height:box.height-2*pad-caption},aspect);
    return {id:w.id,title:w.title||appLabel(w.appId),box,mirror,angle,z,caption,detail};
  });
}
