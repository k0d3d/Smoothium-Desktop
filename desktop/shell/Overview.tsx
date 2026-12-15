import { useMemo, useRef, useState } from "react";
import {
  close, Group, Image, launch, Mirror, Rect, Screen, Text, tween, useKeyboardGrab,
  type OutputInfo, type StageWheelEvent, type WindowInfo,
} from "smoothium";
import { largeIconFile, launchApplication, useApplications } from "../system/applications.js";
import {
  dragMoved, dragTarget, dropIndex, gridSize, railBoxes, results, settingsCommand, type Item,
} from "../policy/activities.js";
import type { State } from "../policy/workspaces.js";
import { color } from "../ui/tokens.js";
import { wheelDirections, wheelState } from "../policy/wheel.js";
import { reduced } from "../ui/motion.js";

interface Props {
  view: "windows" | "apps";
  output: OutputInfo;
  outputs: OutputInfo[];
  keyboard: boolean;
  enter: () => void;
  transfer: (id:number, output:string, workspace:number) => void;
  preview: (id:number, x:number, y:number, width:number, height:number) => void;
  clearPreview: () => void;
  windows: readonly WindowInfo[];
  state: State;
  finish: (id?: number) => void;
  toggle: () => void;
  switchTo: (position: number, move?: number) => void;
}

export function Overview({view, output, outputs, keyboard, enter, transfer, preview, clearPreview, windows, state, finish, toggle, switchTo}: Props) {
  const {width, height} = output;
  const apps = useApplications();
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(-1);
  const [revision, resetCards] = useState(0);
  const rail = railBoxes(width, state.order.length);
  const active = state.order.indexOf(state.active);
  const cards = !query && view === "windows";
  const items = useMemo<Item[]>(() => {
    if (query) return results(query, apps, windows);
    if (view === "apps") return apps.map(a => ({name:a.name, icon:a.icon, app:a.id}));
    return windows.filter(w => state.owner[w.id] === state.active && state.monitor[w.id] === output.name)
      .map(w => ({name:w.title || w.appId, icon:"", window:w.id}));
  }, [apps, windows, state.owner, state.monitor, output.name, state.active, query, view]);
  const size = gridSize(width,height);
  const cols = cards ? Math.max(1,Math.min(3,Math.ceil(Math.sqrt(items.length)))) : size.cols;
  const rows = cards ? Math.max(1,Math.min(2,Math.ceil(items.length/cols))) : size.rows;
  const perPage = cols * rows;
  const sel = Math.max(0,Math.min(cursor,items.length-1));
  const page = Math.floor(sel/perPage);
  const pages = Math.max(1,Math.ceil(items.length/perPage));
  const cellW = Math.min(cards ? 800 : 162,(width-52)/cols);
  const cellH = Math.max(64,(height-235)/rows);

  function select(item?: Item) {
    if (!item) return;
    finish(item.window);
    if (item.app === "org.gnome.Settings") {
      const command = settingsCommand(item.panel);
      if (command) launch(command);
    } else if (item.app) launchApplication(item.app);
  }
  function changePage(delta: number) {
    setCursor(Math.min(pages-1, Math.max(0,page+delta))*perPage);
  }
  const wheel = useRef(wheelState());
  function overviewWheel(event: StageWheelEvent) {
    for (const direction of wheelDirections(wheel.current, event, performance.now())) {
      if (cards) switchTo(active + direction);
      else changePage(direction);
    }
  }
  function search(value: string) {
    setQuery(value);
    setCursor(0);
  }
  useKeyboardGrab(!keyboard ? null : ({key, text, pressed, modifiers}) => {
    if (!pressed) return;
    if (key === "Escape") return query ? search("") : finish();
    if (key === "Return" || key === "KP_Enter") return select(items[sel]);
    if (key === "BackSpace") return search(Array.from(query).slice(0,-1).join(""));
    if (key === "Prior" || key === "Next") {
      const delta = key === "Prior" ? -1 : 1;
      return cards ? switchTo(active+delta) : changePage(delta);
    }
    const steps: Record<string,number> = {Left:-1, Right:1, Up:-cols, Down:cols, Tab:1, ISO_Left_Tab:-1};
    if (Object.hasOwn(steps,key)) return setCursor(Math.min(items.length-1,Math.max(0,sel+steps[key])));
    if (text && text >= " " && !modifiers.some(m => m !== "shift")) search(query+text);
  });
  return (
    <Screen output={output.name}>
      <Group width={width} height={height} onPointerEnter={enter}
        initial={{opacity:0}} transition={reduced(tween(0.16,"ease-out"))}>
      <Rect width={width} height={height} fill={color.matte}
        onPointerDown={() => finish()} onWheel={overviewWheel} />
      <Rect x={width/2- Math.min(210,width/2-20)} y={18} width={Math.min(420,width-40)} height={42}
        radius={21} fill={color.surfacePressed} border={{width:1,color:query ? color.accent : color.border}}>
        <Text x={18} y={10} size={16} color={query ? "white" : "#c4c4cf"} maxLines={1} width={Math.min(380,width-80)}>
          {query || "Type to search apps, windows and settings"}
        </Text>
      </Rect>
      {rail.map((r,i) => {
        const members = windows.filter(w => state.owner[w.id] === state.order[i] && state.monitor[w.id] === output.name);
        return (
          <Rect key={state.order[i]} {...r} fill={i === active ? color.surfacePressed : color.surface} radius={10}
            border={{width:i === active ? 2 : 1,color:i === active ? color.accent : color.border}}
            onPointerDown={() => { search(""); switchTo(i); }}>
            {members.slice(0,4).map((w,j) => {
              const n = Math.min(4,members.length);
              const slot = (r.width-12)/n;
              const fit = Math.min(Math.max(1,slot-2)/Math.max(1,w.width),52/Math.max(1,w.height));
              const thumbWidth = Math.max(1,Math.round(w.width*fit));
              const thumbHeight = Math.max(1,Math.round(w.height*fit));
              return <Mirror key={w.id} window={w.id} x={Math.round(6+j*slot+(slot-thumbWidth)/2)}
                y={Math.round((r.height-thumbHeight)/2)} width={thumbWidth} height={thumbHeight} />;
            })}
            {!members.length && <Text width={r.width} y={18} align="center" size={24} color="#c6cadb">+</Text>}
          </Rect>
        );
      })}
      {!items.length && <Text width={width} y={height/2} align="center" size={18} color="#dddde5">
        {query ? "No matches" : "No open windows. Type to find an app."}
      </Text>}
      {items.slice(page*perPage,(page+1)*perPage).map((item,i) => {
        const idx = page*perPage+i;
        const selected = idx === (hover < 0 ? sel : hover);
        const x = (width-cols*cellW)/2+(i%cols)*cellW+6;
        const y = 160+Math.floor(i/cols)*cellH;
        const w = cellW-12, h = cellH-10;
        const client = windows.find(c => c.id === item.window);
        const scale = client ? Math.min((w-22)/Math.max(1,client.width),(h-48)/Math.max(1,client.height)) : 1;
        const icon = !client && largeIconFile(item.icon);
        const side = Math.max(20,Math.min(72,h-48,w-18));
        return (
          <Rect key={client ? `window:${client.id}:${revision}` : `${item.app}:${item.panel}`} x={x} y={y} width={w} height={h}
            radius={16} fill={selected ? "#ffffff1e" : "transparent"}
            border={{width:1.5,color:selected ? color.accent : "transparent"}}
            onPointerEnter={() => setHover(idx)} onPointerLeave={() => setHover(-1)}
            draggable={!!client} onPointerDown={client ? undefined : () => select(item)}
            onDrag={e => {
              if (!client) return;
              const mw = client.width*scale, mh = client.height*scale;
              preview(client.id, output.x+e.x+(w-mw)/2, output.y+e.y+(h-28-mh)/2, mw, mh);
            }}
            onDragEnd={e => {
              clearPreview();
              if (!dragMoved(e,x,y)) return select(item);
              resetCards(n => n+1);
              setHover(-1);
              const drop = dragTarget(outputs,output,e);
              if (!drop || !client) return;
              const target = dropIndex(railBoxes(drop.output.width,state.order.length),drop.pointerX,drop.pointerY);
              if (target >= 0 || drop.output !== output)
                transfer(client.id,drop.output.name,state.order[target] ?? state.active);
            }}>
            {client ? <>
              <Mirror window={client.id} width={client.width*scale} height={client.height*scale}
                x={(w-client.width*scale)/2} y={(h-28-client.height*scale)/2} radius={7} />
              <Rect x={w-30} y={4} width={26} height={26} radius={13} fill="#494957" onPointerDown={() => close(client.id)}>
                <Text width={26} y={1} color="white" size={19} align="center" interactive={false}>×</Text>
              </Rect>
            </> : icon ?
              <Image src={icon} x={(w-side)/2} y={(h-32-side)/2} width={side} height={side} fit="contain" interactive={false} /> :
              <Text width={w} y={(h-68)/2} align="center" size={30} color="#b4cbff" interactive={false}>{item.name[0]}</Text>}
            <Text x={5} y={h-27} width={w-10} align="center" maxLines={1} size={14} color="white" interactive={false}>
              {item.name}
            </Text>
          </Rect>
        );
      })}
      {[-1,1].map(step => <Rect key={step} x={width/2+step*128-20} y={height-57} width={40} height={40}
        radius={20} fill="#ffffff18" onPointerDown={() => changePage(step)}>
        <Text width={40} y={4} size={24} align="center" color="white" interactive={false}>{step<0 ? "‹" : "›"}</Text>
      </Rect>)}
      <Rect x={width/2-94} y={height-57} width={188} height={40} radius={20} fill="#414251" onPointerDown={toggle}>
        <Text width={188} y={10} size={14} align="center" weight={600} color="white" interactive={false}>
          {`${view === "windows" ? "Show Apps" : "Windows"}   ·   ${page+1}/${pages}`}
        </Text>
      </Rect>
      </Group>
    </Screen>
  );
}
