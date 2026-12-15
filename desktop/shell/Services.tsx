import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Group, Image, Rect, Screen, Shortcut, Text, instant, scale, translate, tween,
  useClipboard, useKeyboardGrab, usePersistentState,
  type OutputInfo, type StagePointerEvent, type WindowInfo,
} from "smoothium";
import { FocusScope, Icon, ScrollView } from "smoothium/ui";

import { monthDays } from "../policy/dockModel.js";
import { groupNotifications, isUnsavedCopyNotice } from "../policy/notificationGroups.js";
import { launchApplication, useApplications, type ApplicationInfo } from "../system/applications.js";
import { useTime } from "../system/clock.js";
import {
  absorb, clearHistory, dismiss, dismissAll, forget, hold, invoke, notify, setFullscreen,
  setQuiet, useHistory, useNotices, useNoticeTimings, type LiveTiming, type Notice,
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
const prevIcon = "/usr/share/icons/Adwaita/symbolic/actions/go-previous-symbolic.svg";
const nextIcon = "/usr/share/icons/Adwaita/symbolic/actions/go-next-symbolic.svg";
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

function NoticeCard({notice, x, y, width: w = 364, remove, onOpen, onAction, live, slideFrom = 0, stackCount = 1, timing}: {
  notice: Notice; x: number; y: number; width?: number; remove: () => void;
  onOpen: () => void; onAction?: (key: string) => void; live?: number; slideFrom?: number; stackCount?: number;
  timing?: LiveTiming;
}) {
  const [hover, setHover] = useState(false);
  const [closeHover, setCloseHover] = useState(false);
  const hoveredRef = useRef(false);
  const isToast = live !== undefined;
  useEffect(() => () => {
    if (hoveredRef.current && live !== undefined) {
      hoveredRef.current = false;
      hold(false, live);
    }
  }, [live]);
  const actions = isToast && stackCount <= 1 ? notice.actions?.slice(0, 2) ?? [] : [];
  const h = cardHeight(notice, isToast && stackCount <= 1);
  const stamp = new Date(notice.at).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
  const hasBody = !!notice.body?.trim();
  const hasProgress = notice.progress !== undefined;
  const urgencyColor = notice.urgency === 2 ? tokens.color.danger
    : notice.urgency === 1 || hasProgress ? tokens.color.accent
    : undefined;
  const barColor = urgencyColor ?? tokens.color.accent;
  const barH = Math.max(12, h - 20);
  const hasCountdown = isToast && !!timing && timing.duration > 0;
  const leftMs = hasCountdown
    ? Math.max(0, timing.since === null ? timing.remaining : timing.remaining - (Date.now() - timing.since))
    : 0;
  const frac = hasCountdown ? Math.max(0, Math.min(1, leftMs / timing.duration)) : 1;
  const remSec = Math.max(0.05, leftMs / 1000);
  const contentX = 56;
  const contentW = w - contentX - 36;
  const progressY = hasBody ? 74 : 52;
  const actionsY = h - 36;
  const stacked = stackCount > 1;
  const badgeW = stacked ? (stackCount > 9 ? 54 : 48) : 0;

  const anim = isToast && !theme.reduceMotion ? {
    initial: {opacity: 0, transform: [translate(slideFrom, slideFrom === 0 ? 8 : 0), scale(0.97)]},
    transition: tween(0.22, tokens.easing.snappy),
    exit: {opacity: 0, transform: [translate(slideFrom, 0), scale(0.97)], transition: tween(0.14, tokens.easing.exit)},
  } : {};

  return <Group {...anim} x={x} y={y} width={w} height={h + (stacked ? 10 : 0)}>
    {/* Stacked deck layers peeking beneath grouped cards */}
    {stacked && stackCount >= 3 && (
      <Rect x={14} y={h - 4} width={w - 28} height={14} radius={tokens.radius.container}
        fill={tokens.color.matte} border={tokens.hairline} opacity={0.55} interactive={false} />
    )}
    {stacked && (
      <Rect x={7} y={h - 8} width={w - 14} height={14} radius={tokens.radius.container}
        fill={isToast ? tokens.color.matte : tokens.color.surface} border={tokens.hairline}
        opacity={0.85} interactive={false} />
    )}
    <Rect width={w} height={h} radius={tokens.radius.container}
      fill={isToast ? tokens.glassFill : hover ? tokens.color.surfaceHover : tokens.color.surface}
      blur={isToast ? (tokens.blur || undefined) : undefined}
      border={isToast ? (notice.urgency === 2 ? {width: 1, color: tokens.color.danger} : tokens.border) : tokens.hairline}
      shadow={isToast ? tokens.elevation.popup : undefined}
      cursor="pointer" clip
      onPointerEnter={() => { setHover(true); hoveredRef.current = true; if (isToast) hold(true, live); }}
      onPointerLeave={() => { setHover(false); setCloseHover(false); hoveredRef.current = false; if (isToast) hold(false, live); }}
      onPointerDown={(e: StagePointerEvent) => e.button === 273 ? remove() : onOpen()}>

      {/* Left urgency / animated auto-clear countdown bar */}
      {hasCountdown ? (
        <>
          <Rect x={0} y={10} width={3} height={barH} radius={2}
            fill={tokens.color.surfaceHover} interactive={false} />
          {!theme.reduceMotion && !timing.held && timing.since !== null ? (
            <Rect key={`timer:${notice.id}:${timing.since}`} x={0} y={10} width={3} height={barH} radius={2}
              originX={0.5} originY={1} fill={barColor}
              initial={{transform: [scale(1, frac)]}}
              transform={[scale(1, 0)]}
              transition={tween(remSec, [0, 0, 1, 1])}
              interactive={false} />
          ) : (
            <Rect x={0} y={10} width={3} height={barH} radius={2}
              originX={0.5} originY={1} fill={barColor}
              transform={[scale(1, theme.reduceMotion ? 1 : frac)]}
              transition={instant}
              interactive={false} />
          )}
        </>
      ) : urgencyColor ? (
        <Rect x={0} y={10} width={3} height={barH} radius={2}
          fill={urgencyColor} interactive={false} />
      ) : null}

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

      {/* App name + optional stack badge + monospace timestamp */}
      <Text x={contentX} y={11} width={Math.max(48, contentW - 74 - (stacked ? badgeW + 6 : 0))} maxLines={1}
        {...tokens.type.micro} weight={600} color={tokens.color.textSecondary} interactive={false}>
        {notice.app || "Smoothium"}
      </Text>
      {stacked && (
        <Rect x={w - 104 - badgeW - 4} y={9} width={badgeW} height={18} radius={tokens.radius.pill}
          fill={tokens.color.accent + "28"} border={{width: 1, color: tokens.color.accent}} interactive={false}>
          <Text y={2} width={badgeW} align="center" {...tokens.type.micro} font={tokens.type.mono}
            color={tokens.color.accent} interactive={false}>
            +{stackCount - 1}
          </Text>
        </Rect>
      )}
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
    </Rect>
  </Group>;
}

function CalendarSection({x, y, width: w, now, clock24, onToggleClock}: {
  x: number; y: number; width: number; now: Date; clock24: boolean; onToggleClock: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const month = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const days = monthDays(month.getFullYear(), month.getMonth());
  const colW = Math.floor(w / 7);
  const padX = Math.floor((w - colW * 7) / 2);

  return <Group x={x} y={y} width={w}>
    <Rect y={0} width={w} height={1} fill={tokens.color.borderSubtle} interactive={false} />
    {/* Month navigation + 12h/24h toggle */}
    <Rect x={0} y={10} width={28} height={28} radius={tokens.radius.control}
      fill={tokens.color.surface} border={tokens.hairline} cursor="pointer"
      onPointerDown={() => setOffset(o => o - 1)}>
      <Icon src={prevIcon} size={14} x={7} y={7} tint={tokens.color.text} interactive={false} />
    </Rect>
    <Rect x={34} y={10} width={28} height={28} radius={tokens.radius.control}
      fill={tokens.color.surface} border={tokens.hairline} cursor="pointer"
      onPointerDown={() => setOffset(o => o + 1)}>
      <Icon src={nextIcon} size={14} x={7} y={7} tint={tokens.color.text} interactive={false} />
    </Rect>
    <Text x={72} y={15} width={w - 134} maxLines={1} {...tokens.type.title} color={tokens.color.text}
      cursor="pointer" onPointerDown={() => setOffset(0)}>
      {month.toLocaleDateString(undefined, {month: "long", year: "numeric"})}
    </Text>
    <Rect x={w - 56} y={11} width={56} height={26} radius={tokens.radius.control}
      fill={tokens.color.surface} border={tokens.hairline} cursor="pointer"
      onPointerDown={onToggleClock}>
      <Text y={5} width={56} align="center" {...tokens.type.micro} font={tokens.type.mono}
        color={tokens.color.textSecondary} interactive={false}>
        {clock24 ? "24h" : "12h"}
      </Text>
    </Rect>

    {/* Weekday row */}
    {Array.from("MTWTFSS", (day, i) => (
      <Text key={i} x={padX + i * colW} y={46} width={colW} align="center"
        {...tokens.type.micro} color={tokens.color.textMuted} interactive={false}>{day}</Text>
    ))}

    {/* Month day grid */}
    {days.map((day, i) => {
      if (!day) return null;
      const today = !offset && day === now.getDate();
      const cellW = 34;
      const cellH = 28;
      const cx = padX + (i % 7) * colW + Math.round((colW - cellW) / 2);
      const cy = 66 + Math.floor(i / 7) * 32;
      return <Rect key={day} x={cx} y={cy} width={cellW} height={cellH} radius={tokens.radius.control}
        fill={today ? (form ? tokens.color.accent + "3F" : tokens.color.surfaceHover) : undefined}
        border={today ? {width: 1, color: tokens.color.accent} : undefined} interactive={false}>
        <Text width={cellW} y={6} align="center" {...tokens.type.caption} font={tokens.type.mono}
          weight={today ? 700 : 500}
          color={today ? tokens.color.text : tokens.color.textSecondary} interactive={false}>
          {day}
        </Text>
      </Rect>;
    })}
  </Group>;
}

export function Services({output, popup, open, active, fullscreen, windows, activate}: Props) {
  const {width, height} = output;
  const apps = useApplications();
  const now = useTime();
  const [quiet, changeQuiet] = usePersistentState("desktop.quiet", false);
  const [clock24, setClock24] = usePersistentState("desktop.clock24", true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const notices = useNotices();
  const timings = useNoticeTimings();
  const rawHistory = useHistory();
  const history = useMemo(() => rawHistory.filter(n => !isUnsavedCopyNotice(n)), [rawHistory]);
  const drawerOpen = popup === "notices" || popup === "calendar";

  useEffect(() => setQuiet(quiet), [quiet]);
  useEffect(() => setFullscreen(fullscreen), [fullscreen]);
  useEffect(() => {
    if (drawerOpen && notices.length) absorb(notices.map(n => n.id));
  }, [drawerOpen, notices]);
  useEffect(() => {
    if (!drawerOpen) setExpanded({});
  }, [drawerOpen]);

  const toggle = (name: string) => {
    if (name === "notices" || name === "calendar") open(drawerOpen ? null : name);
    else open(popup === name ? null : name);
  };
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

  // Group live toasts by app / similar system topic, stacking up to 3 groups cleanly.
  const toastGroups = useMemo(() => groupNotifications(notices), [notices]);
  const toastGap = 10;
  const maxVisibleToasts = 3;
  const placedToasts: {group: (typeof toastGroups)[number]; y: number}[] = [];
  const overflowCount = !drawerOpen
    ? toastGroups.slice(maxVisibleToasts).reduce((sum, g) => sum + g.count, 0)
    : 0;
  let stackPillY = 0;
  if (!drawerOpen && toastGroups.length) {
    let cursorY = toastLayout.isBottom ? height - toastLayout.bottomPad : toastLayout.topPad;
    for (const group of toastGroups.slice(0, maxVisibleToasts)) {
      const h = cardHeight(group.latest, group.count <= 1) + (group.count > 1 ? 10 : 0);
      if (toastLayout.isBottom) {
        cursorY -= h;
        if (cursorY < 48) break;
        placedToasts.push({group, y: cursorY});
        cursorY -= toastGap;
      } else {
        if (cursorY + h > height - 48) break;
        placedToasts.push({group, y: cursorY});
        cursorY += h + toastGap;
      }
    }
    stackPillY = toastLayout.isBottom ? cursorY - 26 : cursorY;
  }

  // Unified Notifications (top) + Calendar (bottom) drawer anchored near the configured corner.
  const centerW = Math.min(392, width - 24);
  const listW = centerW - 32;
  const historyGroups = useMemo(() => groupNotifications(history), [history]);
  const monthWeeks = Math.ceil(monthDays(now.getFullYear(), now.getMonth()).length / 7);
  const calendarH = 66 + monthWeeks * 32 + 6;

  type PlacedBlock =
    | {kind: "single"; key: string; notice: Notice; y: number}
    | {kind: "collapsed"; key: string; group: (typeof historyGroups)[number]; y: number}
    | {kind: "expanded"; key: string; group: (typeof historyGroups)[number]; y: number; items: {notice: Notice; y: number}[]; height: number};

  let historyCursor = 0;
  const placedBlocks: PlacedBlock[] = [];
  for (const group of historyGroups) {
    if (group.count === 1) {
      const notice = group.latest;
      placedBlocks.push({kind: "single", key: `n:${notice.id}`, notice, y: historyCursor});
      historyCursor += cardHeight(notice, false) + 8;
    } else if (!expanded[group.key]) {
      const h = cardHeight(group.latest, false) + 12;
      placedBlocks.push({kind: "collapsed", key: `g:${group.key}`, group, y: historyCursor});
      historyCursor += h + 8;
    } else {
      const startY = historyCursor;
      const headerH = 28;
      let innerY = headerH + 4;
      const items = group.items.map(n => {
        const y = innerY;
        innerY += cardHeight(n, false) + 6;
        return {notice: n, y};
      });
      const blockH = innerY;
      placedBlocks.push({kind: "expanded", key: `ge:${group.key}`, group, y: startY, items, height: blockH});
      historyCursor += blockH + 8;
    }
  }

  const headerAndDndH = 104;
  const gapBeforeCal = 10;
  const bottomMargin = 12;
  const maxCenterH = Math.min(700, Math.max(400, height - 32));
  const maxNoticeViewport = Math.max(104, maxCenterH - headerAndDndH - gapBeforeCal - calendarH - bottomMargin);
  const emptyNoticeH = 54;
  const scrollViewport = historyGroups.length === 0
    ? emptyNoticeH
    : Math.min(maxNoticeViewport, Math.max(92, historyCursor + 4));
  const centerH = headerAndDndH + scrollViewport + gapBeforeCal + calendarH + bottomMargin;
  const calendarY = headerAndDndH + scrollViewport + gapBeforeCal;
  const centerAnchor = noticeAnchor(pos, width, centerW);
  const centerX = centerAnchor.x;
  const centerY = centerAnchor.isBottom
    ? Math.max(16, height - centerAnchor.bottomPad - centerH)
    : centerAnchor.topPad;

  return <Screen output={output.name}>
    {visible && <>
      <Shortcut keys="Super+v" onPress={() => toggle("notices")} />
      <Shortcut keys="Super+m" onPress={() => toggle("notices")} />
      {!baseline && <Shortcut keys="Super+Shift+v" onPress={() => toggle("clipboard")} />}
      {popup === "clipboard" && <FocusScope trap onEscape={() => open(null)}>
        <Clipboard width={width} height={height} done={() => open(null)} />
      </FocusScope>}

      {/* Peeking stack deck when additional live groups are queued */}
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

      {/* Live grouped toast banners */}
      {placedToasts.map(({group, y}) => (
        <NoticeCard key={group.key} x={toastLayout.x} y={y} width={toastW}
          notice={group.latest} live={group.latest.id} slideFrom={slideFrom} stackCount={group.count}
          timing={timings[group.latest.id]}
          onOpen={() => {
            if (group.count > 1) {
              setExpanded({[group.key]: true});
              open("notices");
            } else {
              openLiveNotice(group.latest);
            }
          }}
          onAction={key => { invoke(group.latest.id, key); focusNoticeTarget(group.latest, windows, apps, activate); }}
          remove={() => { for (const n of group.items) dismiss(n.id); }} />
      ))}

      {/* Unified Notifications (top) + Calendar (bottom) drawer */}
      {drawerOpen && <FocusScope trap onEscape={() => open(null)}>
        <Rect {...popupReveal(centerAnchor.isRight ? 1 : centerAnchor.isLeft ? 0 : 0.5, centerAnchor.isBottom ? 1 : 0)}
          x={centerX} y={centerY} width={centerW} height={centerH}
          radius={tokens.radius.panel} fill={tokens.glassFill} blur={tokens.blur || undefined}
          border={tokens.border} shadow={tokens.elevation.popup} clip>

          {/* Notifications Header */}
          <Text x={20} y={16} {...tokens.type.header} color={tokens.color.text} interactive={false}>
            Notifications
          </Text>
          {history.length > 0 && (
            <Rect x={144} y={18} width={28} height={20} radius={tokens.radius.pill}
              fill={tokens.color.surfacePressed} border={tokens.hairline} interactive={false}>
              <Text y={2} width={28} align="center" {...tokens.type.micro} font={tokens.type.mono}
                color={tokens.color.textSecondary} interactive={false}>{history.length}</Text>
            </Rect>
          )}
          <Rect x={centerW - 128} y={13} width={74} height={30} radius={tokens.radius.control}
            fill={tokens.color.surface} border={tokens.hairline}
            opacity={history.length > 0 ? 1 : 0.4}
            cursor={history.length > 0 ? "pointer" : "default"}
            onPointerDown={() => { if (history.length) { dismissAll(); clearHistory(); } }}>
            <Text y={7} width={74} align="center" {...tokens.type.caption}
              color={tokens.color.textSecondary} interactive={false}>Clear all</Text>
          </Rect>
          <Rect x={centerW - 46} y={13} width={30} height={30} radius={tokens.radius.control}
            fill={tokens.color.surface} cursor="pointer" onPointerDown={() => open(null)}>
            <Icon src={closeIcon} size={14} x={8} y={8} tint={tokens.color.textSecondary} interactive={false} />
          </Rect>

          {/* Do Not Disturb row */}
          <Rect x={16} y={54} width={listW} height={40} radius={tokens.radius.container}
            fill={quiet ? (form ? tokens.color.accent + "3F" : tokens.color.surfacePressed) : tokens.color.surface}
            border={quiet ? {width: 1, color: tokens.color.accent} : tokens.hairline}
            cursor="pointer"
            onPointerDown={() => changeQuiet(!quiet)}>
            <Icon src={quiet ? bellMutedIcon : bellIcon} size={16} x={12} y={12}
              tint={quiet ? tokens.color.accent : tokens.color.textSecondary} interactive={false} />
            <Text x={38} y={12} width={listW - 104} {...tokens.type.label}
              color={tokens.color.text} interactive={false}>Do Not Disturb</Text>
            <Rect x={listW - 58} y={6} width={48} height={28} radius={tokens.radius.pill}
              fill={quiet && form ? tokens.color.accent + "3F" : tokens.color.surfacePressed}
              border={quiet ? {width: 1, color: tokens.color.accent} : tokens.hairline} interactive={false}>
              <Rect x={quiet ? 23 : 3} y={3} width={22} height={22} radius={tokens.radius.pill}
                fill={quiet ? tokens.color.accent : tokens.color.textSecondary}
                transition={hoverMotion} interactive={false} />
            </Rect>
          </Rect>

          {/* Grouped notification list (above the calendar) */}
          <Group x={16} y={headerAndDndH} width={listW + 8} height={scrollViewport}>
            {!historyGroups.length ? (
              <Rect width={listW} height={emptyNoticeH} radius={tokens.radius.container}
                fill={tokens.color.surface} border={tokens.hairline} interactive={false}>
                <Icon src={bellIcon} size={16} x={14} y={19} tint={tokens.color.textMuted} interactive={false} />
                <Text x={40} y={10} width={listW - 54} {...tokens.type.label}
                  color={tokens.color.textSecondary} interactive={false}>All caught up</Text>
                <Text x={40} y={29} width={listW - 54} {...tokens.type.caption}
                  color={tokens.color.textMuted} interactive={false}>
                  {quiet ? "Do Not Disturb is active" : "New notifications will stack here"}
                </Text>
              </Rect>
            ) : (
              <ScrollView width={listW + 8} height={scrollViewport} bounces={false}
                contentStyle={{height: Math.max(scrollViewport, historyCursor + 6)}}>
                <Group width={listW} height={Math.max(scrollViewport, historyCursor)}>
                  {placedBlocks.map(block => {
                    if (block.kind === "single") {
                      return <NoticeCard key={block.key} notice={block.notice} x={0} y={block.y} width={listW}
                        onOpen={() => openHistoryNotice(block.notice)} remove={() => forget(block.notice.id)} />;
                    }
                    if (block.kind === "collapsed") {
                      const g = block.group;
                      return <NoticeCard key={block.key} notice={g.latest} x={0} y={block.y} width={listW}
                        stackCount={g.count}
                        onOpen={() => setExpanded(old => ({...old, [g.key]: true}))}
                        remove={() => { for (const n of g.items) forget(n.id); }} />;
                    }
                    const g = block.group;
                    return <Group key={block.key} x={0} y={block.y} width={listW} height={block.height}>
                      {/* Expanded stack header */}
                      <Text x={4} y={6} width={listW - 154} maxLines={1} {...tokens.type.caption} weight={600}
                        color={tokens.color.textSecondary} interactive={false}>
                        {g.label} · {g.count}
                      </Text>
                      <Rect x={listW - 134} y={2} width={72} height={24} radius={tokens.radius.control}
                        fill={tokens.color.surface} border={tokens.hairline} cursor="pointer"
                        onPointerDown={() => setExpanded(old => ({...old, [g.key]: false}))}>
                        <Text y={4} width={72} align="center" {...tokens.type.micro}
                          color={tokens.color.textSecondary} interactive={false}>Collapse</Text>
                      </Rect>
                      <Rect x={listW - 56} y={2} width={56} height={24} radius={tokens.radius.control}
                        fill={tokens.color.surface} border={tokens.hairline} cursor="pointer"
                        onPointerDown={() => { for (const n of g.items) forget(n.id); }}>
                        <Text y={4} width={56} align="center" {...tokens.type.micro}
                          color={tokens.color.textSecondary} interactive={false}>Clear</Text>
                      </Rect>
                      {/* Subtle left accent rail connecting stacked items */}
                      <Rect x={4} y={34} width={2} height={Math.max(12, block.height - 42)} radius={1}
                        fill={tokens.color.accent + "66"} interactive={false} />
                      {block.items.map(({notice, y}) => (
                        <NoticeCard key={notice.id} notice={notice} x={12} y={y} width={listW - 12}
                          onOpen={() => openHistoryNotice(notice)} remove={() => forget(notice.id)} />
                      ))}
                    </Group>;
                  })}
                </Group>
              </ScrollView>
            )}
          </Group>

          {/* Calendar section underneath Notifications */}
          <CalendarSection x={16} y={calendarY} width={listW} now={now} clock24={clock24}
            onToggleClock={() => setClock24(!clock24)} />
        </Rect>
      </FocusScope>}
    </>}
  </Screen>;
}
