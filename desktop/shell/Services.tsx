import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { useEffect, useState } from "react";
import {
  Group, Image, Rect, Screen, Shortcut, Text, instant, scale, translate, tween,
  useClipboard, useKeyboardGrab, usePersistentState,
  type OutputInfo, type StagePointerEvent, type WindowInfo,
} from "smoothium";
import { FocusScope, Icon, ScrollView } from "smoothium/ui";

import { launchApplication, useApplications, type ApplicationInfo } from "../system/applications.js";
import {
  absorb, clearHistory, dismiss, dismissAll, forget, hold, invoke, notify, setFullscreen,
  setQuiet, useHistory, useNotices, type Notice,
} from "../system/notifications.js";
import watcher from "../system/helpers/indicators.py?url";
import { baseline, dockReserve, form, placement, session, theme } from "../settings.js";
import * as tokens from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

interface Props {
  output: OutputInfo;
  popup: string | null;
  open: (name: string | null) => void;
  active: boolean;
  fullscreen: boolean;
  windows: readonly WindowInfo[];
  activate: (id?: number) => void;
}

export interface Indicator {
  key: string; title: string; icon: string; attention: boolean;
  menu?: boolean; hasMenu?: boolean; tooltip?: string; status?: string;
}
export interface TrayMenuItem {
  id: number; label: string; enabled: boolean; submenu: boolean;
  separator?: boolean; depth: number;
}
export interface TrayMenu { key: string; items: TrayMenuItem[]; unavailable?: boolean }

type NoticePosition = "bottom-right" | "top-right" | "top-center" | "bottom-center" | "bottom-left" | "top-left";

const bellIcon = "/usr/share/icons/Adwaita/symbolic/legacy/preferences-system-notifications-symbolic.svg";
const bellMutedIcon = "/usr/share/icons/Adwaita/symbolic/status/notifications-disabled-symbolic.svg";
const closeIcon = "/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg";
const hoverMotion = theme.reduceMotion ? instant : tween(0.11, tokens.easing.snappy);

interface TrayDaemon {
  child: ChildProcess | null;
  version: string;
  users: number;
  idle: ReturnType<typeof setTimeout> | null;
  items: Indicator[];
  menu: TrayMenu | null;
  listeners: Set<() => void>;
  hooked: boolean;
}

const trayDaemon = ((globalThis as {smoothiumTray?: TrayDaemon}).smoothiumTray ??= {
  child: null, version: "", users: 0, idle: null, items: [], menu: null,
  listeners: new Set(), hooked: false,
});

function trayVersion(): string {
  try { return createHash("sha1").update(readFileSync(watcher)).digest("hex"); }
  catch { return ""; }
}

function notifyTray() {
  for (const fn of trayDaemon.listeners) fn();
}

function startTrayDaemon() {
  const version = trayVersion();
  if (trayDaemon.child && trayDaemon.version === version) return;
  const previous = trayDaemon.child;
  if (previous) {
    trayDaemon.child = null;
    previous.stdin?.end();
    previous.kill();
  }
  const launch = () => {
    if (trayDaemon.users <= 0 || trayDaemon.child) return;
    const child = spawn("/usr/bin/python3", ["-I", watcher], {stdio: ["pipe", "pipe", "inherit"]});
    trayDaemon.child = child;
    trayDaemon.version = version;
    child.on("error", () => console.warn("Status notifier unavailable"));
    child.stdin.on("error", () => {});
    const lines = createInterface({input: child.stdout});
    lines.on("line", line => {
      let message: any;
      try { message = JSON.parse(line); } catch { return; }
      if (Array.isArray(message)) { trayDaemon.items = message; notifyTray(); return; }
      if (message.type === "items") { trayDaemon.items = message.items ?? []; notifyTray(); }
      else if (message.type === "menu") {
        if (message.unavailable || !(message.items?.length)) {
          trayDaemon.menu = null;
          if (message.unavailable) console.warn("Tray item has no DBusMenu; requested its native menu");
        } else trayDaemon.menu = {key: message.key, items: message.items};
        notifyTray();
      } else if (message.type === "notice") {
        notify({title: "System tray", body: String(message.text ?? "Tray action failed")}, {always: true});
      }
    });
    child.on("exit", () => {
      lines.close();
      if (trayDaemon.child === child) {
        trayDaemon.child = null;
        trayDaemon.items = [];
        trayDaemon.menu = null;
        notifyTray();
      }
    });
  };
  if (previous && previous.exitCode === null) previous.once("exit", launch);
  else launch();
}

export function useIndicators() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick(n => n + 1);
    trayDaemon.listeners.add(listener);
    trayDaemon.users++;
    if (trayDaemon.idle) { clearTimeout(trayDaemon.idle); trayDaemon.idle = null; }
    if (!trayDaemon.hooked) {
      trayDaemon.hooked = true;
      process.once("exit", () => { trayDaemon.child?.stdin?.end(); trayDaemon.child?.kill(); });
    }
    startTrayDaemon();
    return () => {
      trayDaemon.listeners.delete(listener);
      trayDaemon.users = Math.max(0, trayDaemon.users - 1);
      if (trayDaemon.users === 0) {
        trayDaemon.idle = setTimeout(() => {
          trayDaemon.idle = null;
          if (trayDaemon.users === 0 && trayDaemon.child) {
            const c = trayDaemon.child;
            trayDaemon.child = null;
            c.stdin?.end();
            c.kill();
          }
        }, 2500);
      }
    };
  }, []);
  const send = (request: Record<string, unknown>) =>
    trayDaemon.child?.stdin?.write(JSON.stringify(request) + "\n");
  return {
    items: trayDaemon.items,
    menu: trayDaemon.menu,
    discover: () => send({action: "discover"}),
    activate: (key: string, menuFlag: boolean, x: number, y: number) =>
      send(menuFlag ? {action: "menu", key, x: Math.round(x), y: Math.round(y)}
        : {action: "activate", key, x: Math.round(x), y: Math.round(y)}),
    openMenu: (key: string, x: number, y: number) =>
      send({action: "menu", key, x: Math.round(x), y: Math.round(y)}),
    closeMenu: () => { trayDaemon.menu = null; notifyTray(); },
    menuEvent: (key: string, id: number, event = "clicked") =>
      send({action: "menu-event", key, id, event}),
  };
}

function noticeAnchor(position: NoticePosition, width: number, boxW: number) {
  const edge = placement.edge ?? "right";
  const rightPad = edge === "right" ? dockReserve + 12 : 16;
  const leftPad = edge === "left" ? dockReserve + 12 : 16;
  const topPad = edge === "top" ? dockReserve + 12 : 16;
  const bottomPad = edge === "bottom" ? dockReserve + 12 : 16;

  const isBottom = position.startsWith("bottom");
  const isRight = position.endsWith("right");
  const isLeft = position.endsWith("left");
  const x = isRight
    ? Math.max(12, width - rightPad - boxW)
    : isLeft
      ? leftPad
      : Math.round((width - boxW) / 2);
  return {x, topPad, bottomPad, isBottom, isRight, isLeft};
}

function cardHeight(notice: Notice, live: boolean): number {
  const hasBody = !!notice.body?.trim();
  const hasProgress = notice.progress !== undefined;
  const hasActions = live && (notice.actions?.length ?? 0) > 0;
  let h = hasBody ? 84 : 62;
  if (hasProgress) h += 14;
  if (hasActions) h += 38;
  return h;
}

function Clipboard({width, height, done}: {width: number; height: number; done: () => void}) {
  const {history, copy, clear} = useClipboard();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = history.filter(s => s.toLowerCase().includes(query.toLowerCase()));
  const selected = Math.max(0, Math.min(index, list.length - 1));
  const rows = Math.max(1, Math.min(7, Math.floor((height - 200) / 46)));
  const first = Math.max(0, selected - rows + 1);
  const w = Math.min(width - 40, 460);
  const boxH = 114 + rows * 46;
  const edge = placement.edge ?? "right";
  const boxX = edge === "right"
    ? Math.max(12, width - dockReserve - 12 - w)
    : edge === "left"
      ? dockReserve + 12
      : edge === "free"
        ? Math.max(12, width - 16 - w)
        : Math.round((width - w) / 2);
  const boxY = edge === "top"
    ? dockReserve + 12
    : edge === "bottom"
      ? Math.max(16, height - dockReserve - 12 - boxH)
      : Math.max(16, height - boxH - 16);
  const originX = edge === "right" || edge === "free" ? 1 : edge === "left" ? 0 : 0.5;
  const originY = edge === "top" ? 0 : 1;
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

  return <Rect {...popupReveal(originX, originY)} x={boxX} y={boxY} width={w} height={boxH}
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

function ActionChip({x, y, width, label, onPress}: {
  x: number; y: number; width: number; label: string; onPress: () => void;
}) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  return <Rect x={x} y={y} width={width} height={28} radius={tokens.radius.control}
    fill={held ? tokens.color.surfacePressed : hover ? tokens.color.surfaceHover : tokens.color.surface}
    border={tokens.hairline} cursor="pointer"
    transform={[scale(held && !theme.reduceMotion ? 0.97 : 1)]}
    transition={held ? instant : hoverMotion}
    onPointerEnter={() => setHover(true)}
    onPointerLeave={() => { setHover(false); setHeld(false); }}
    onPointerDown={e => { e.stopPropagation(); setHeld(true); onPress(); }}
    onPointerUp={() => setHeld(false)}>
    <Text x={6} y={6} width={width - 12} maxLines={1} align="center" {...tokens.type.caption}
      color={tokens.color.text} interactive={false}>{label}</Text>
  </Rect>;
}

function norm(value?: string): string {
  return (value ?? "").trim().toLowerCase().replace(/\.desktop$/, "");
}

function focusNoticeTarget(
  notice: Notice,
  windows: readonly WindowInfo[],
  apps: readonly ApplicationInfo[],
  activate: (id?: number) => void,
): boolean {
  const hints = [norm(notice.desktop), norm(notice.app)].filter(Boolean);
  if (!hints.length) return false;

  const matchedApp = apps.find(a => {
    const ids = [norm(a.id), norm(a.wmClass), norm(a.name)].filter(Boolean);
    return hints.some(h => ids.some(id => id === h || id.endsWith(`.${h}`) || h.endsWith(`.${id}`)));
  });
  const winTokens = new Set<string>(hints);
  if (matchedApp) {
    for (const v of [norm(matchedApp.id), norm(matchedApp.wmClass), norm(matchedApp.name)]) {
      if (v) winTokens.add(v);
    }
  }

  const matchedWin = windows.find(w => {
    const appId = norm(w.appId);
    const title = norm(w.title);
    for (const t of winTokens) {
      if (appId === t || appId.endsWith(`.${t}`) || t.endsWith(`.${appId}`)) return true;
      if (t.length >= 3 && (appId.includes(t) || title.includes(t))) return true;
    }
    return false;
  });
  if (matchedWin) {
    activate(matchedWin.id);
    return true;
  }
  if (matchedApp) {
    launchApplication(matchedApp.id);
    return true;
  }
  return false;
}

function NoticeCard({notice, x, y, width: w = 364, remove, onOpen, onAction, live, slideFrom = 0}: {
  notice: Notice; x: number; y: number; width?: number; remove: () => void;
  onOpen: () => void; onAction?: (key: string) => void; live?: number; slideFrom?: number;
}) {
  const [hover, setHover] = useState(false);
  const [closeHover, setCloseHover] = useState(false);
  const isToast = live !== undefined;
  const actions = isToast ? notice.actions?.slice(0, 2) ?? [] : [];
  const h = cardHeight(notice, isToast);
  const stamp = new Date(notice.at).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
  const hasBody = !!notice.body?.trim();
  const hasProgress = notice.progress !== undefined;
  const urgencyColor = notice.urgency === 2 ? tokens.color.danger
    : notice.urgency === 1 || hasProgress ? tokens.color.accent
    : undefined;
  const contentX = 56;
  const contentW = w - contentX - 36;
  const progressY = hasBody ? 74 : 52;
  const actionsY = h - 36;

  const anim = isToast && !theme.reduceMotion ? {
    initial: {opacity: 0, transform: [translate(slideFrom, slideFrom === 0 ? 8 : 0), scale(0.97)]},
    transition: tween(0.22, tokens.easing.snappy),
    exit: {opacity: 0, transform: [translate(slideFrom, 0), scale(0.97)], transition: tween(0.14, tokens.easing.exit)},
  } : {};

  return <Rect {...anim} x={x} y={y} width={w} height={h} radius={tokens.radius.container}
    fill={isToast ? tokens.glassFill : hover ? tokens.color.surfaceHover : tokens.color.surface}
    blur={isToast ? (tokens.blur || undefined) : undefined}
    border={isToast ? (notice.urgency === 2 ? {width: 1, color: tokens.color.danger} : tokens.border) : tokens.hairline}
    shadow={isToast ? tokens.elevation.popup : undefined}
    cursor="pointer" clip
    onPointerEnter={() => { setHover(true); if (isToast) hold(true); }}
    onPointerLeave={() => { setHover(false); setCloseHover(false); if (isToast) hold(false); }}
    onPointerDown={(e: StagePointerEvent) => e.button === 273 ? remove() : onOpen()}>

    {/* Left urgency accent bar */}
    {urgencyColor && <Rect x={0} y={10} width={3} height={h - 20} radius={2}
      fill={urgencyColor} interactive={false} />}

    {/* App icon / attached image / fallback symbolic bell */}
    {notice.image ? (
      <Image src={notice.image} x={14} y={14} width={34} height={34} radius={tokens.radius.control}
        fit="cover" interactive={false} />
    ) : notice.appIcon ? (
      <Image src={notice.appIcon} x={14} y={15} width={32} height={32} fit="contain" interactive={false} />
    ) : (
      <Rect x={14} y={14} width={32} height={32} radius={tokens.radius.control}
        fill={tokens.color.surfacePressed} border={tokens.hairline} interactive={false}>
        <Icon src={bellIcon} size={16} x={8} y={8}
          tint={notice.urgency === 2 ? tokens.color.danger : tokens.color.textSecondary} interactive={false} />
      </Rect>
    )}

    {/* App name + monospace timestamp */}
    <Text x={contentX} y={11} width={Math.max(60, contentW - 72)} maxLines={1}
      {...tokens.type.micro} weight={600} color={tokens.color.textSecondary} interactive={false}>
      {notice.app || "Smoothium"}
    </Text>
    <Text x={w - 104} y={11} width={68} align="end" maxLines={1}
      {...tokens.type.micro} font={tokens.type.mono} color={tokens.color.textMuted} interactive={false}>
      {stamp}
    </Text>

    {/* Summary + 2-line body */}
    <Text x={contentX} y={27} width={contentW} maxLines={1} {...tokens.type.label} weight={600}
      color={tokens.color.text} interactive={false}>
      {notice.title}
    </Text>
    {hasBody && <Text x={contentX} y={46} width={w - contentX - 16} maxLines={2} {...tokens.type.caption}
      color={tokens.color.textSecondary} interactive={false}>
      {notice.body}
    </Text>}

    {/* Optional sender progress bar */}
    {hasProgress && <>
      <Rect x={contentX} y={progressY} width={w - contentX - 16} height={4} radius={tokens.radius.pill}
        fill={tokens.color.surfaceHover} interactive={false} />
      <Rect x={contentX} y={progressY} width={Math.round((w - contentX - 16) * (notice.progress! / 100))}
        height={4} radius={tokens.radius.pill} fill={tokens.color.accent} interactive={false} />
    </>}

    {/* Close / dismiss button */}
    <Rect x={w - 30} y={8} width={22} height={22} radius={tokens.radius.micro}
      fill={closeHover ? tokens.color.surfacePressed : hover ? tokens.color.surface : "transparent"}
      cursor="pointer" transition={hoverMotion}
      onPointerEnter={() => setCloseHover(true)}
      onPointerLeave={() => setCloseHover(false)}
      onPointerDown={e => { e.stopPropagation(); remove(); }}>
      <Icon src={closeIcon} size={12} x={5} y={5}
        tint={closeHover ? tokens.color.text : tokens.color.textSecondary} interactive={false} />
    </Rect>

    {/* Notification action buttons */}
    {actions.length > 0 && actions.map((a, i) => {
      const gap = tokens.space.sm;
      const areaW = w - 28;
      const btnW = actions.length === 1 ? areaW : Math.floor((areaW - gap) / 2);
      return <ActionChip key={a.key} x={14 + i * (btnW + gap)} y={actionsY} width={btnW}
        label={a.label} onPress={() => onAction ? onAction(a.key) : invoke(live!, a.key)} />;
    })}
  </Rect>;
}

export function Services({output, popup, open, active, fullscreen, windows, activate}: Props) {
  const {width, height} = output;
  const apps = useApplications();
  const [quiet, changeQuiet] = usePersistentState("desktop.quiet", false);
  const notices = useNotices();
  const history = useHistory();
  useEffect(() => setQuiet(quiet), [quiet]);
  useEffect(() => setFullscreen(fullscreen), [fullscreen]);
  useEffect(() => {
    if (popup === "notices" && notices.length) absorb(notices.map(n => n.id));
  }, [popup, notices]);

  const toggle = (name: string) => { open(popup === name ? null : name); };
  const visible = active && !fullscreen;
  const pos: NoticePosition = session.notificationsPosition ||
    (session.notificationsRight ? "top-right" : "bottom-right");

  function openLiveNotice(notice: Notice) {
    if (notice.hasDefault) {
      invoke(notice.id, "default");
      focusNoticeTarget(notice, windows, apps, activate);
    } else if (notice.actions && notice.actions.length === 1) {
      invoke(notice.id, notice.actions[0]!.key);
      focusNoticeTarget(notice, windows, apps, activate);
    } else {
      focusNoticeTarget(notice, windows, apps, activate);
      dismiss(notice.id);
    }
  }

  function openHistoryNotice(notice: Notice) {
    open(null);
    focusNoticeTarget(notice, windows, apps, activate);
  }

  const toastW = Math.min(364, width - 32);
  const toastLayout = noticeAnchor(pos, width, toastW);
  const slideFrom = toastLayout.isRight ? 18 : toastLayout.isLeft ? -18 : 0;

  // Stack up to 3 live toasts cleanly from the configured corner/edge, plus a peeking
  // "+N more" stack deck when additional notifications arrive.
  const toastGap = 10;
  const maxVisibleToasts = 3;
  const placedToasts: {notice: Notice; y: number}[] = [];
  const overflowCount = popup !== "notices" ? Math.max(0, notices.length - maxVisibleToasts) : 0;
  let stackPillY = 0;
  if (popup !== "notices" && notices.length) {
    let cursorY = toastLayout.isBottom ? height - toastLayout.bottomPad : toastLayout.topPad;
    for (const n of notices.slice(0, maxVisibleToasts)) {
      const h = cardHeight(n, true);
      if (toastLayout.isBottom) {
        cursorY -= h;
        if (cursorY < 48) break;
        placedToasts.push({notice: n, y: cursorY});
        cursorY -= toastGap;
      } else {
        if (cursorY + h > height - 48) break;
        placedToasts.push({notice: n, y: cursorY});
        cursorY += h + toastGap;
      }
    }
    stackPillY = toastLayout.isBottom ? cursorY - 26 : cursorY;
  }

  // Notification Center anchored near the configured corner (default: bottom-right near the panel).
  const centerW = Math.min(392, width - 24);
  const centerH = Math.min(540, Math.max(260, height - 48));
  const centerAnchor = noticeAnchor(pos, width, centerW);
  const centerX = centerAnchor.x;
  const centerY = centerAnchor.isBottom
    ? Math.max(16, height - centerAnchor.bottomPad - centerH)
    : centerAnchor.topPad;

  const listW = centerW - 32;
  let historyCursor = 0;
  const placedHistory = history.map(n => {
    const y = historyCursor;
    const h = cardHeight(n, false);
    historyCursor += h + 8;
    return {notice: n, y};
  });
  const scrollViewport = centerH - 124;

  return <Screen output={output.name}>
    {visible && <>
      <Shortcut keys="Super+v" onPress={() => toggle("notices")} />
      <Shortcut keys="Super+m" onPress={() => toggle("notices")} />
      {!baseline && <Shortcut keys="Super+Shift+v" onPress={() => toggle("clipboard")} />}
      {popup === "clipboard" && <FocusScope trap onEscape={() => open(null)}>
        <Clipboard width={width} height={height} done={() => open(null)} />
      </FocusScope>}

      {/* Peeking stack deck when 4+ live notifications are queued */}
      {overflowCount > 0 && placedToasts.length > 0 && <>
        <Rect x={toastLayout.x + 12} y={toastLayout.isBottom ? stackPillY + 18 : stackPillY - 4}
          width={toastW - 24} height={14} radius={tokens.radius.control}
          fill={tokens.color.matte} border={tokens.hairline} opacity={0.72} interactive={false} />
        <Rect x={toastLayout.x + Math.round((toastW - 136) / 2)} y={stackPillY} width={136} height={26}
          radius={tokens.radius.pill} fill={tokens.glassFill} blur={tokens.blur || undefined}
          border={tokens.border} shadow={tokens.elevation.popup} cursor="pointer"
          onPointerDown={() => open("notices")}>
          <Text y={5} width={136} align="center" {...tokens.type.micro} font={tokens.type.mono}
            color={tokens.color.text} interactive={false}>
            +{overflowCount} more
          </Text>
        </Rect>
      </>}

      {/* Live stacked toast banners */}
      {placedToasts.map(({notice, y}) => (
        <NoticeCard key={notice.id} x={toastLayout.x} y={y} width={toastW}
          notice={notice} live={notice.id} slideFrom={slideFrom}
          onOpen={() => openLiveNotice(notice)}
          onAction={key => { invoke(notice.id, key); focusNoticeTarget(notice, windows, apps, activate); }}
          remove={() => dismiss(notice.id)} />
      ))}

      {/* Redesigned Notification Center */}
      {popup === "notices" && <FocusScope trap onEscape={() => open(null)}>
        <Rect {...popupReveal(centerAnchor.isRight ? 1 : centerAnchor.isLeft ? 0 : 0.5, centerAnchor.isBottom ? 1 : 0)}
          x={centerX} y={centerY} width={centerW} height={centerH}
          radius={tokens.radius.panel} fill={tokens.glassFill} blur={tokens.blur || undefined}
          border={tokens.border} shadow={tokens.elevation.popup} clip>

          {/* Header */}
          <Text x={20} y={18} {...tokens.type.header} color={tokens.color.text} interactive={false}>
            Notifications
          </Text>
          {history.length > 0 && (
            <Rect x={144} y={20} width={28} height={20} radius={tokens.radius.pill}
              fill={tokens.color.surfacePressed} border={tokens.hairline} interactive={false}>
              <Text y={2} width={28} align="center" {...tokens.type.micro} font={tokens.type.mono}
                color={tokens.color.textSecondary} interactive={false}>{history.length}</Text>
            </Rect>
          )}
          <Rect x={centerW - 128} y={14} width={74} height={30} radius={tokens.radius.control}
            fill={tokens.color.surface} border={tokens.hairline}
            opacity={history.length > 0 ? 1 : 0.4}
            cursor={history.length > 0 ? "pointer" : "default"}
            onPointerDown={() => { if (history.length) { dismissAll(); clearHistory(); } }}>
            <Text y={7} width={74} align="center" {...tokens.type.caption}
              color={tokens.color.textSecondary} interactive={false}>Clear all</Text>
          </Rect>
          <Rect x={centerW - 46} y={14} width={30} height={30} radius={tokens.radius.control}
            fill={tokens.color.surface} cursor="pointer" onPointerDown={() => open(null)}>
            <Icon src={closeIcon} size={14} x={8} y={8} tint={tokens.color.textSecondary} interactive={false} />
          </Rect>

          {/* Do Not Disturb row with proper 28px pill switch */}
          <Rect x={16} y={58} width={listW} height={42} radius={tokens.radius.container}
            fill={quiet ? (form ? tokens.color.accent + "3F" : tokens.color.surfacePressed) : tokens.color.surface}
            border={quiet ? {width: 1, color: tokens.color.accent} : tokens.hairline}
            cursor="pointer"
            onPointerDown={() => changeQuiet(!quiet)}>
            <Icon src={quiet ? bellMutedIcon : bellIcon} size={16} x={12} y={13}
              tint={quiet ? tokens.color.accent : tokens.color.textSecondary} interactive={false} />
            <Text x={38} y={13} width={listW - 104} {...tokens.type.label}
              color={tokens.color.text} interactive={false}>Do Not Disturb</Text>
            <Rect x={listW - 58} y={7} width={48} height={28} radius={tokens.radius.pill}
              fill={quiet && form ? tokens.color.accent + "3F" : tokens.color.surfacePressed}
              border={quiet ? {width: 1, color: tokens.color.accent} : tokens.hairline} interactive={false}>
              <Rect x={quiet ? 23 : 3} y={3} width={22} height={22} radius={tokens.radius.pill}
                fill={quiet ? tokens.color.accent : tokens.color.textSecondary}
                transition={hoverMotion} interactive={false} />
            </Rect>
          </Rect>

          {/* Scrollable notification history */}
          <Group x={16} y={110} width={listW + 8} height={scrollViewport}>
            {!history.length ? (
              <Group width={listW} height={scrollViewport}>
                <Rect x={Math.round(listW / 2 - 22)} y={Math.round(scrollViewport / 2 - 46)} width={44} height={44}
                  radius={tokens.radius.container} fill={tokens.color.surface} border={tokens.hairline} interactive={false}>
                  <Icon src={bellIcon} size={20} x={12} y={12} tint={tokens.color.textMuted} interactive={false} />
                </Rect>
                <Text y={Math.round(scrollViewport / 2 + 8)} width={listW} align="center" {...tokens.type.label}
                  color={tokens.color.textSecondary} interactive={false}>All caught up</Text>
                <Text y={Math.round(scrollViewport / 2 + 28)} width={listW} align="center" {...tokens.type.caption}
                  color={tokens.color.textMuted} interactive={false}>
                  {quiet ? "Do Not Disturb is active" : "New notifications will appear here"}
                </Text>
              </Group>
            ) : (
              <ScrollView width={listW + 8} height={scrollViewport} bounces={false}
                contentStyle={{height: Math.max(scrollViewport, historyCursor + 8)}}>
                <Group width={listW} height={Math.max(scrollViewport, historyCursor)}>
                  {placedHistory.map(({notice, y}) => (
                    <NoticeCard key={notice.id} notice={notice} x={0} y={y} width={listW}
                      onOpen={() => openHistoryNotice(notice)} remove={() => forget(notice.id)} />
                  ))}
                </Group>
              </ScrollView>
            )}
          </Group>
        </Rect>
      </FocusScope>}
    </>}
  </Screen>;
}
