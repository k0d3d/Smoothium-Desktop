import {Fragment, useEffect, useRef, useState} from "react";
import {
  close as closeWindow, Group, instant, Mirror, Rect, Screen, Text, rotate, translate, tween,
  useKeyboardGrab,
} from "smoothium";
import type {OverviewProps} from "../../shell/Plugins.js";
import {cells, layouts, matches, ordered, panels, project, slice, type Layout} from "../../policy/altscape.js";
import {label, layoutOf} from "./gallery.js";

/** The Desktop Overview composable contributed by Altscape. Super opens this
 * window layout, using the layout selected in Altscape, and every workspace is
 * available through the live strip. */
export function OverviewProvider(props: OverviewProps) {
  const {output, keyboard, workspaces: ws, settings, tokens, Action, form, reduceMotion,
    close: closeOverview, toggle, setSetting, notify} = props;
  const {color, elevation, glassFill, type} = tokens;
  const {width: W, height: H} = output;
  const [layout, setLayout] = useState<Layout>(() => layoutOf(settings.layout));
  const [query, setQuery] = useState("");
  const [index, select] = useState(0);
  const desired = useRef<Layout | undefined>(undefined);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);
  useEffect(() => {
    if (desired.current && desired.current !== settings.layout) return;
    desired.current = undefined;
    setLayout(layoutOf(settings.layout));
  }, [settings.layout]);
  function change(next: Layout) {
    setLayout(next);
    desired.current = next;
    clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      if (next === settings.layout) desired.current = undefined;
      else void setSetting("layout", next).catch(() => notify({title:"Altscape",body:"Could not save layout"}));
    }, 240);
  }
  function cycle(delta: number) {
    change(layouts[(layouts.indexOf(layout) + delta + layouts.length) % layouts.length]);
  }

  const {clients: windows, aspect} = ws.windows();
  const shown = ordered(windows, ws.stack, ws.active, "all").filter(w => matches(w, query));
  const n = shown.length;
  const selected = Math.max(0, Math.min(index, n - 1));
  const current = shown[selected];
  useEffect(() => select(i => Math.min(i, Math.max(0, n - 1))), [n]);
  const step = (delta: number) => select(i => (i + delta + Math.max(1, n)) % Math.max(1, n));
  function visitWorkspace(id: number) {
    if (!ws.order.includes(id)) return;
    ws.visit(id);
    select(0);
  }
  function search(value: string) {
    setQuery(value);
    select(0);
  }

  useKeyboardGrab(!keyboard ? null : ({key, text, pressed, repeat, modifiers}) => {
    if (!pressed || repeat) return;
    if (key === "Escape") return query ? search("") : closeOverview();
    if (key === "Return" || key === "KP_Enter") return current && ws.activate(current.id);
    if (key === "Tab") return step(modifiers.includes("shift") ? -1 : 1);
    if (["Right", "Down"].includes(key)) return step(1);
    if (["ISO_Left_Tab", "Left", "Up"].includes(key)) return step(-1);
    if (key === "Home") return select(0);
    if (key === "End") return select(Math.max(0, n - 1));
    if (key === "Delete") return current && closeWindow(current.id);
    if (key === "bracketleft" || key === "bracketright") return cycle(key === "bracketleft" ? -1 : 1);
    if (!query && /^[1-9]$/.test(key) && ws.order[Number(key) - 1]) return visitWorkspace(ws.order[Number(key) - 1]);
    if (key === "BackSpace") return search(Array.from(query).slice(0, -1).join(""));
    if (text && text >= " " && !modifiers.includes("control") && !modifiers.includes("logo") && !modifiers.includes("alt"))
      search(query + text);
  });

  const header = Math.min(W - 32, 680), small = H < 560;
  const tileH = small ? 44 : 70;
  const tileW = Math.min(tileH * 1.75, (W - 32) / ws.order.length - 8);
  const top = 96 + tileH;
  const room = {x: W * .055, y: top + 12, width: W * .89, height: Math.max(48, H - top - 92)};
  const spaces = ws.order.filter(id => shown.some(w => w.workspace === id));
  const grouped = layout === "overview" || layout === "columns";
  const gap = Number(settings.gap), preview = Number(settings.preview);
  const max = layout === "list" ? Math.max(1, Math.floor(room.height / 58)) :
    ["carousel", "stack", "ring", "strip", "fan", "dock"].includes(layout) ? Math.max(3, Math.floor(W / 100)) : n;
  const range = slice(n, selected, max);
  const cards = cells(shown.slice(range.start, range.end), room, layout, gap, preview, selected - range.start,
    spaces, !!settings.titles, aspect).sort((a, b) => a.z - b.z);
  const detail = cards.find(c => c.detail)?.detail;
  const bounds = cards.length ? {
    left: Math.min(...cards.map(c => c.box.x)), top: Math.min(...cards.map(c => c.box.y)),
    right: Math.max(...cards.map(c => c.box.x + c.box.width)),
    bottom: Math.max(...cards.map(c => c.box.y + c.box.height)),
  } : undefined;
  const listLabelWidth = room.x + room.width * .27;
  const corner = form ? 12 : 18;
  const transition = reduceMotion ? instant : tween(.16, "ease-out");
  const rank = new Map(ws.stack.map((id, i) => [id, i]));

  return <Screen output={output.name}>
    <Rect width={W} height={H} fill={color.matte} onPointerDown={closeOverview}
      initial={reduceMotion ? undefined : {opacity: 0}} opacity={1}
      transition={transition} onWheel={e => step(Math.sign(e.delta))}/>
    <Group width={W} height={H} initial={reduceMotion ? undefined : {opacity: 0}}
      transition={transition} opacity={1}>
      <Rect x={(W - header) / 2} y={16} width={header} height={52} radius={form ? 16 : 26}
        fill={glassFill} border={{width: 1, color: color.border}} shadow={elevation.rail}>
        <Text x={20} y={17} width={Math.max(40, header - 300)} maxLines={1} {...type.label}
          color={query ? color.text : color.textSecondary} interactive={false}>
          {query || "Type to filter windows…"}
        </Text>
        <Text x={header - 236} y={18} width={86} align="end" {...type.caption}
          color={color.textSecondary} interactive={false}>{n} window{n === 1 ? "" : "s"}</Text>
        <Text x={header - 140} y={18} width={120} align="end" {...type.caption}
          color={color.textSecondary} interactive={false}>Esc  Close</Text>
      </Rect>
      {ws.order.map((id, i) => {
        const members = windows.filter(w => w.workspace === id).sort((a, b) => rank.get(b.id)! - rank.get(a.id)!);
        const plus = !members.length && i === ws.order.length - 1;
        const lit = id === ws.active;
        return <Rect key={id} x={W / 2 + (i - ws.order.length / 2) * (tileW + 8) + 4} y={80}
          width={tileW} height={tileH} radius={corner - 4} fill={lit ? `${color.accent}45` : glassFill}
          border={lit ? {width: 2, color: color.accent} : {width: 1, color: color.border}}
          cursor="pointer" onPointerDown={() => visitWorkspace(id)}>
          {members.map(w => <Mirror key={w.id} window={w.id} radius={3}
            {...project({x: 5, y: 5, width: tileW - 10, height: tileH - 10}, w.frame)}/>)}
          {plus ? <Text width={tileW} align="center" y={tileH / 2 - 16} size={26} interactive={false}
            color={color.text}>+</Text> : <Rect x={5} y={5} width={22} height={21} radius={form ? 6 : 11}
            fill={lit ? color.accent : color.matte} interactive={false}>
            <Text width={22} y={3} align="center" {...type.caption} color={lit ? color.onAccent : color.text}>{i + 1}</Text>
          </Rect>}
        </Rect>;
      })}
      {grouped && panels(room, spaces, layout === "columns", gap, aspect).map(p =>
        <Group key={p.id}>
          <Text x={p.box.x} y={p.box.y} width={p.box.width} align="center" {...type.caption}
            color={color.text}>Workspace {ws.order.indexOf(p.id) + 1}</Text>
          {layout === "overview" && <Rect {...p.content} radius={corner} border={{width: 1, color: color.border}}
            fill={color.surfaceHover} onPointerDown={() => visitWorkspace(p.id)}/>}
        </Group>)}
      {detail && current && <Rect {...detail} cursor="pointer" onPointerDown={() => ws.activate(current.id)}>
        <Mirror window={current.id} width={detail.width} height={detail.height} radius={corner}/>
      </Rect>}
      {layout === "compact" && bounds && <Rect x={bounds.left - 10} y={bounds.top - 10}
        width={bounds.right - bounds.left + 20} height={bounds.bottom - bounds.top + 20}
        radius={corner} fill={glassFill} border={{width: 1, color: color.border}}/>}
      {cards.map(({id, box, mirror, caption, title, angle}) => {
        const active = id === current?.id;
        const radius = Math.min(corner, box.height * .14, box.width * .1);
        return <Fragment key={id}>
          <Rect {...box} radius={radius} transition={transition}
            transform={[translate(0, active && !reduceMotion ? -4 : 0), rotate(angle)]}
            fill={active ? `${color.accent}${form ? "66" : "50"}` : color.matte}
            border={{width: active ? 2 : 1, color: active ? color.accent : color.border}}
            shadow={active ? elevation.popup : undefined} cursor="pointer"
            onPointerMove={() => {if (!active) select(shown.findIndex(w => w.id === id));}}
            onPointerDown={e => e.button === 274 ? closeWindow(id) : ws.activate(id)}>
            <Mirror window={id} x={mirror.x - box.x} y={mirror.y - box.y} width={mirror.width}
              height={mirror.height} radius={radius * .72} transition={transition}/>
            {!!caption && <Text x={8} width={box.width - 16} y={box.height - 25} maxLines={1}
              align="center" {...type.caption} color={color.text} interactive={false}>{title}</Text>}
          </Rect>
          {layout === "list" && !!settings.titles && <Text x={box.x + box.width + 18}
            y={box.y + box.height / 2 - 9} width={Math.max(24, listLabelWidth - box.x - box.width - 28)}
            maxLines={1} size={13} weight={active ? 600 : 400} interactive={false}
            color={active ? color.text : color.textSecondary}>{title}</Text>}
        </Fragment>;
      })}
      {layout === "compact" && bounds && !!current && !!settings.titles && <Text
        x={bounds.left} y={bounds.bottom + 18} width={bounds.right - bounds.left} align="center"
        maxLines={1} {...type.caption} interactive={false} color={color.text}>{current.title}</Text>}
      {!n && <Text y={room.y + room.height / 2} width={W} align="center" {...type.body}
        color={color.textSecondary} interactive={false}>{query ? "No matching windows" : "No open windows"}</Text>}
      <Rect x={(W - header) / 2} y={H - 60} width={header} height={46} radius={form ? 14 : 23}
        fill={glassFill} border={{width: 1, color: color.border}}>
        <Action x={4} y={3} width={142} press={() => cycle(1)}>
          <Text y={12} width={142} align="center" {...type.caption} interactive={false}
            color={color.accent}>[   {label(layout)}   ]</Text>
        </Action>
        {current && <Text x={156} y={15} width={Math.max(1, header - 350)} maxLines={1}
          {...type.caption} color={color.text}>{selected + 1}/{n}   {settings.titles ? current.title : current.appId}</Text>}
        <Action x={header - 94} y={3} width={90} press={toggle}>
          <Text y={12} width={90} align="center" {...type.caption} interactive={false}
            color={color.text}>Apps  ›</Text>
        </Action>
      </Rect>
    </Group>
  </Screen>;
}
