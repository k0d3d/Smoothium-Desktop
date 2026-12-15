import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { useEffect, useRef, useState } from "react";
import {
  Rect, Screen, Shortcut, Text, useClipboard, useKeyboardGrab, usePersistentState,
  type OutputInfo, type StagePointerEvent,
} from "smoothium";
import { FocusScope, Icon } from "smoothium/ui";

import {
  absorb, clearHistory, dismiss, dismissAll, forget, invoke, notify, setFullscreen,
  setQuiet, useHistory, useNotices, type Notice,
} from "../system/notifications.js";
import watcher from "../system/helpers/indicators.py?url";
import { baseline, form, session, dockReserve } from "../settings.js";
import * as tokens from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

interface Props {
  output: OutputInfo;
  popup: string | null;
  open: (name: string | null) => void;
  active: boolean;
  fullscreen: boolean;
}

export interface Indicator {
  key: string; title: string; icon: string; attention: boolean;
  menu?: boolean; tooltip?: string; status?: string;
}
export interface TrayMenuItem {
  id: number; label: string; enabled: boolean; submenu: boolean;
  separator?: boolean; depth: number;
}
export interface TrayMenu { key: string; items: TrayMenuItem[]; unavailable?: boolean }

export function useIndicators() {
  const [items, setItems] = useState<Indicator[]>([]);
  const [menu, setMenu] = useState<TrayMenu | null>(null);
  const pipe = useRef<ReturnType<typeof spawn> | null>(null);
  useEffect(() => {
    const child = spawn("/usr/bin/python3", ["-I", watcher], {stdio: ["pipe", "pipe", "inherit"]});
    child.on("error", () => console.warn("Status notifier unavailable"));
    child.stdin.on("error", () => {});
    pipe.current = child;
    const lines = createInterface({input: child.stdout});
    lines.on("line", line => {
      let message: any;
      try { message = JSON.parse(line); } catch { return; }
      if (Array.isArray(message)) { setItems(message); return; }
      if (message.type === "items") setItems(message.items ?? []);
      else if (message.type === "menu") {
        if (message.unavailable || !(message.items?.length)) {
          setMenu(null);
          if (message.unavailable) console.warn("Tray item has no DBusMenu; requested its native menu");
        } else setMenu({key: message.key, items: message.items});
      } else if (message.type === "notice") {
        notify({title: "System tray", body: String(message.text ?? "Tray action failed")}, {always: true});
      }
    });
    child.on("exit", () => { if (pipe.current === child) { setItems([]); setMenu(null); } });
    return () => { pipe.current = null; lines.close(); child.stdin.end(); child.kill(); };
  }, []);
  const send = (request: Record<string, unknown>) =>
    pipe.current?.stdin?.write(JSON.stringify(request) + "\n");
  return {
    items, menu,
    activate: (key: string, menuFlag: boolean, x: number, y: number) =>
      send(menuFlag ? {action: "menu", key, x: Math.round(x), y: Math.round(y)}
        : {action: "activate", key, x: Math.round(x), y: Math.round(y)}),
    openMenu: (key: string, x: number, y: number) =>
      send({action: "menu", key, x: Math.round(x), y: Math.round(y)}),
    closeMenu: () => setMenu(null),
    menuEvent: (key: string, id: number, event = "clicked") =>
      send({action: "menu-event", key, id, event}),
  };
}

function Clipboard({width, height, done}: {width: number; height: number; done: () => void}) {
  const {history, copy, clear} = useClipboard();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = history.filter(s => s.toLowerCase().includes(query.toLowerCase()));
  const selected = Math.max(0, Math.min(index, list.length - 1));
  const rows = Math.max(1, Math.min(8, Math.floor((height - 180) / 46)));
  const first = Math.max(0, selected - rows + 1);
  const w = Math.min(width - 40, 520);
  const activeFill = form ? tokens.color.accent + "3F" : tokens.color.surfacePressed;

  function choose(text?: string) {
    if (text === undefined) return;
    copy(text);
    done();
  }
  useKeyboardGrab(({key, text, pressed, modifiers}) => {
    if (!pressed) return;
    if (key === "Return") return choose(list[selected]);
    if (key === "Escape") return done();
    if (key === "Up" || key === "Down") return setIndex(Math.max(0, Math.min(list.length - 1, selected + (key === "Up" ? -1 : 1))));
    if (key === "BackSpace") setQuery(Array.from(query).slice(0, -1).join(""));
    else if (text && text >= " " && !modifiers.some(m => m !== "shift")) setQuery(query + text);
    else return;
    setIndex(0);
  });

  return <Rect {...popupReveal(0.5, 0)} x={(width - w) / 2} y={16} width={w} height={114 + rows * 46}
    radius={tokens.radius.panel} fill={tokens.glassFill} blur={tokens.blur || undefined}
    border={tokens.border} shadow={tokens.elevation.popup}
    onWheel={e => setIndex(Math.max(0, Math.min(list.length - 1, selected + Math.sign(e.delta))))}>
    <Text x={18} y={14} {...tokens.type.title} color={tokens.color.text}>Clipboard history</Text>
    <Rect x={w - 112} y={10} width={96} height={28} radius={tokens.radius.control}
      fill={tokens.color.surface} border={tokens.hairline} cursor="pointer"
      onPointerDown={() => { clear(); setIndex(0); }}>
      <Text y={6} width={96} align="center" {...tokens.type.caption} color={tokens.color.textSecondary}
        interactive={false}>Clear history</Text>
    </Rect>
    <Rect x={12} y={46} width={w - 24} height={36} radius={tokens.radius.control}
      fill={tokens.color.surface} border={tokens.hairline}>
      <Text x={12} y={9} {...tokens.type.body}
        color={query ? tokens.color.text : tokens.color.textSecondary} width={w - 52} maxLines={1}>
        {query || "Type to filter · Enter to copy"}
      </Text>
    </Rect>
    {!list.length && <Text y={109} width={w} align="center" {...tokens.type.body} color={tokens.color.textSecondary}>
      {query ? "No matches" : "No text copied this session"}
    </Text>}
    {list.slice(first, first + rows).map((s, i) => {
      const isSelected = i + first === selected;
      return <Rect key={i} x={12} y={94 + i * 46} width={w - 24} height={42}
        radius={tokens.radius.control}
        fill={isSelected ? activeFill : tokens.color.surface}
        border={isSelected ? {width: 1, color: tokens.color.accent} : tokens.hairline}
        cursor="pointer"
        onPointerDown={() => choose(s)}>
        <Text x={12} y={12} {...tokens.type.body} width={w - 48} maxLines={1}
          color={tokens.color.text} interactive={false}>
          {s.slice(0, 250).replace(/\s+/g, " ")}
        </Text>
      </Rect>;
    })}
  </Rect>;
}

function Card({notice, x, y, remove, live}: {notice: Notice; x: number; y: number; remove: () => void; live?: number}) {
  const actions = live === undefined ? [] : notice.actions?.slice(0, 2) ?? [];
  const isToast = live !== undefined;
  const activate = () => {
    if (notice.hasDefault && live !== undefined) invoke(live, "default");
    else if (live !== undefined) dismiss(live);
  };
  const stamp = new Date(notice.at).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
  return <Rect x={x} y={y} width={360} height={actions.length ? 120 : 86}
    radius={tokens.radius.container}
    fill={isToast ? tokens.glassFill : tokens.color.surface}
    blur={isToast ? (tokens.blur || undefined) : undefined}
    border={isToast ? tokens.border : tokens.hairline}
    shadow={isToast ? tokens.elevation.popup : undefined}
    cursor="pointer"
    onPointerDown={(e: StagePointerEvent) => e.button === 273 ? remove() : activate()}>
    <Text x={14} y={10} width={224} maxLines={1} {...tokens.type.caption}
      color={tokens.color.textSecondary} interactive={false}>
      {notice.app || "Desktop"}
    </Text>
    <Text x={242} y={10} width={72} align="end" maxLines={1} {...tokens.type.caption} font={tokens.type.mono}
      color={tokens.color.textMuted} interactive={false}>
      {stamp}
    </Text>
    <Text x={14} y={30} width={302} maxLines={1} {...tokens.type.label} weight={600}
      color={tokens.color.text} interactive={false}>{notice.title}</Text>
    <Text x={14} y={54} width={332} maxLines={1} {...tokens.type.body}
      color={tokens.color.textSecondary} interactive={false}>{notice.body ?? ""}</Text>
    <Rect x={322} y={8} width={28} height={28} radius={tokens.radius.control} cursor="pointer"
      onPointerDown={e => { e.stopPropagation(); remove(); }}>
      <Icon src="/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg"
        size={14} x={7} y={7} tint={tokens.color.textSecondary} interactive={false} />
    </Rect>
    {actions.map((a, i) => <Rect key={a.key} x={12 + i * 170} y={80} width={164} height={30}
      radius={tokens.radius.control} fill={tokens.color.surfaceHover} border={tokens.hairline} cursor="pointer"
      onPointerDown={e => { e.stopPropagation(); invoke(live!, a.key); }}>
      <Text x={6} y={7} width={152} maxLines={1} align="center" {...tokens.type.caption}
        color={tokens.color.text} interactive={false}>{a.label}</Text>
    </Rect>)}
  </Rect>;
}

export function Services({output, popup, open, active, fullscreen}: Props) {
  const {width, height} = output;
  const [quiet, changeQuiet] = usePersistentState("desktop.quiet", false);
  const notices = useNotices();
  const history = useHistory();
  const [offset, setOffset] = useState(0);
  const rows = Math.max(1, Math.min(6, Math.floor((height - 144) / 94)));
  const start = Math.min(offset, Math.max(0, history.length - rows));
  useEffect(() => setQuiet(quiet), [quiet]);
  useEffect(() => setFullscreen(fullscreen), [fullscreen]);
  useEffect(() => {
    if (popup === "notices" && notices.length) absorb(notices.map(n => n.id));
  }, [popup, notices]);
  const toggle = (name: string) => { setOffset(0); open(popup === name ? null : name); };
  const visible = active && !fullscreen;
  const activeFill = form ? tokens.color.accent + "3F" : tokens.color.surfacePressed;

  return <Screen output={output.name}>
    {visible && <>
      <Shortcut keys="Super+v" onPress={() => toggle("notices")} />
      <Shortcut keys="Super+m" onPress={() => toggle("notices")} />
      {!baseline && <Shortcut keys="Super+Shift+v" onPress={() => toggle("clipboard")} />}
      {popup === "clipboard" && <FocusScope trap onEscape={() => open(null)}>
        <Clipboard width={width} height={height} done={() => open(null)} />
      </FocusScope>}
      {!popup && notices.slice(0, Math.min(3, Math.floor((height - 40) / 126))).map((n, i) =>
        <Card key={n.id} x={session.notificationsRight ? Math.max(0, width - dockReserve - 360) : width / 2 - 180}
          y={44 + i * 126} notice={n} live={n.id} remove={() => dismiss(n.id)} />)}
      {popup === "notices" && <FocusScope trap onEscape={() => open(null)}>
        <Rect {...popupReveal(1, 0)} x={width / 2 - 192} y={16} width={384} height={104 + rows * 94}
          radius={tokens.radius.panel} fill={tokens.glassFill} blur={tokens.blur || undefined}
          border={tokens.border} shadow={tokens.elevation.popup}
          onWheel={e => setOffset(Math.max(0, start + Math.sign(e.delta)))}>
          <Text x={16} y={14} {...tokens.type.title} color={tokens.color.text}>Notifications</Text>
          <Rect x={294} y={10} width={78} height={28} radius={tokens.radius.control}
            fill={tokens.color.surface} border={tokens.hairline} cursor="pointer"
            onPointerDown={() => { dismissAll(); clearHistory(); }}>
            <Text y={6} width={78} align="center" {...tokens.type.caption}
              color={tokens.color.textSecondary} interactive={false}>Clear all</Text>
          </Rect>
          <Rect x={12} y={42} width={360} height={32} radius={tokens.radius.control}
            fill={quiet ? activeFill : tokens.color.surface}
            border={quiet ? {width: 1, color: tokens.color.accent} : tokens.hairline}
            cursor="pointer"
            onPointerDown={() => changeQuiet(!quiet)}>
            <Text x={14} y={8} {...tokens.type.caption} color={tokens.color.text}
              interactive={false}>Do Not Disturb</Text>
            <Text x={306} y={8} width={40} align="end" {...tokens.type.caption}
              color={quiet ? tokens.color.text : tokens.color.textSecondary}
              interactive={false}>{quiet ? "On" : "Off"}</Text>
          </Rect>
          {!history.length && <Text y={124} width={384} align="center" {...tokens.type.body}
            color={tokens.color.textSecondary}>No notifications</Text>}
          {history.slice(start, start + rows).map((n, i) =>
            <Card key={n.id} notice={n} x={12} y={92 + i * 94} remove={() => forget(n.id)} />)}
        </Rect>
      </FocusScope>}
    </>}
  </Screen>;
}
