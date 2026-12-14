import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Raw SDK runs and the headless suite can run without a captured GNOME profile.
const defaults = {
  dock: {visible:true, iconSize:32, opacity:93, appsAtTop:false, trash:true},
  theme: {compact:false, accent:"#89b4ff", background:"#101014", radius:12, slideMs:220,
    glass:true, uiFont:"Inter", monoFont:"JetBrains Mono", reduceMotion:false},
  panel: {activities:true, windowButtons:false, workspaceDots:true, opacity:100, opaqueMaximized:true, indicatorOpacity:255,
    batteryPercent:true, weekday:true, date:true, cpu:false, memory:false, refreshSeconds:5, bluetoothBattery:false},
  switcher: {trackUsage:true, previewMs:400, visitMs:2000},
  session: {stayAwake:false, notificationsRight:false, idleSeconds:undefined as number|undefined,
    lockOnSleep:undefined as boolean|undefined},
};

type Plain = Record<string, unknown>;

function plain(value: unknown): value is Plain {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * DEFAULTS with GIVEN over them, group by group: a profile written before a
 * setting existed keeps the default for it, while nested values it does set win.
 */
function merge<T>(defaults: T, given: unknown): T {
  if (!plain(defaults) || !plain(given)) return given === undefined ? defaults : given as T;
  const out: Plain = {...defaults};
  for (const key in given) {
    const value = given[key];
    if (value === undefined) continue;
    out[key] = key in out ? merge(out[key], value) : value;
  }
  return out as T;
}

// Separate policy from the captured profile. Re-evaluate on director restart,
// even when the compositor still has its original login environment.
export const baseline = process.env.DESKTOP_BASELINE !== undefined
  ? process.env.DESKTOP_BASELINE === "1"
  : !!process.env.DESKTOP_EDITOR && existsSync(join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "proscenium", "baseline"));
const profile = merge(defaults, JSON.parse(process.env.DESKTOP_OPTIONS || "{}"));
export const {dock,theme,panel,switcher,session} = baseline ? merge(profile, {
  dock: {visible:false},
  theme: {compact:false},
  panel: defaults.panel,
  switcher: {trackUsage:false},
  session: {stayAwake:false, notificationsRight:false},
}) : profile;
// The dock is a floating rail: the icon row, plus inset on either side.
export const dockWidth = dock.visible ? dock.iconSize+16 : 0;
export const dockInset = 16;
export const dockRailWidth = dock.iconSize+24;
export const dockReserve = dock.visible ? dockRailWidth+16 : 0;
export const bar = theme.compact ? 28 : 32;
export const barOffset = (bar-32)/2;
export const background = (percent:number) => theme.background + Math.round(255*percent/100).toString(16).padStart(2,"0");

