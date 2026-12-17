import { existsSync, readFileSync, watch } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

// Raw SDK runs and the headless suite can run without a captured GNOME profile.
const defaults = {
  tiling: {
    mode: "columns" as "floating" | "columns" | "sliding",
    auto: true,
    innerGap: 16,
    outerGap: 16,
    edge: 12,
    ratios: [0.33, 0.67, 0.20512820512820512],
    defaultWidth: "half" as "third" | "half" | "two-thirds" | "full",
    centerActive: false,
    dockZones: undefined as import("./policy/dockZones.js").DockZone[] | undefined,
  },
  dock: {visible:true, iconSize:32, opacity:93, appsAtTop:false, trash:true},
  theme: {language:"lens", compact:false, accent:"#89b4ff", background:"#101014", radius:12, slideMs:220,
    glass:true, uiFont:"Inter", monoFont:"JetBrains Mono", reduceMotion:false},
  panel: {edge:"right" as import("./policy/panelLayout.js").Placement["edge"], align:"center" as const,
    offset:0, x:16, y:16, horizontal:false, rtl:false,
    size:48, iconSize:32, paddingStart:4, paddingEnd:4, margin:4, windowGap:4,
    activities:true, windowButtons:false, workspaceDots:true, opacity:100, opaqueMaximized:true, indicatorOpacity:255,
    batteryPercent:true, weekday:true, date:true, cpu:false, memory:false, refreshSeconds:5, bluetoothBattery:false},
  switcher: {trackUsage:true, previewMs:400, visitMs:2000},
  session: {stayAwake:false, notificationsRight:false,
    notificationsPosition:"bottom-right" as "bottom-right"|"top-right"|"top-center"|"bottom-center"|"bottom-left"|"top-left",
    terminal:"zellij terminal",
    idleSeconds:undefined as number|undefined, lockOnSleep:undefined as boolean|undefined},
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
  : !!process.env.DESKTOP_EDITOR && existsSync(join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "smoothium", "baseline"));
const configPath = process.env.DESKTOP_CONFIG ||
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "smoothium", "desktop.json");
const hasProfileFile = existsSync(configPath);
function readProfile(): unknown {
  if (process.env.DESKTOP_OPTIONS !== undefined && !hasProfileFile) {
    try {
      return JSON.parse(process.env.DESKTOP_OPTIONS || "{}");
    } catch {
      return {};
    }
  }
  try {
    return JSON.parse(readFileSync(configPath, "utf8"));
  } catch {
    return {};
  }
}
const profile = merge(defaults, readProfile());
const resolved = baseline ? merge(profile, {
  tiling: {mode: "floating" as const, auto: false},
  theme: {compact:false},
  // Captured GNOME extras do not override the floating panel's geometry.
  panel: {
    activities: defaults.panel.activities, windowButtons: defaults.panel.windowButtons,
    workspaceDots: defaults.panel.workspaceDots, opacity: defaults.panel.opacity,
    opaqueMaximized: defaults.panel.opaqueMaximized, indicatorOpacity: defaults.panel.indicatorOpacity,
    batteryPercent: defaults.panel.batteryPercent, weekday: defaults.panel.weekday,
    date: defaults.panel.date, cpu: defaults.panel.cpu, memory: defaults.panel.memory,
    refreshSeconds: defaults.panel.refreshSeconds, bluetoothBattery: defaults.panel.bluetoothBattery,
  },
  switcher: {trackUsage:false},
  session: {stayAwake:false, notificationsRight:false},
}) : profile;
export const {tiling: tilingSettings,dock,theme,panel,switcher,session} = resolved;
// The app list is optional; navigation and system islands always occupy the rail.
export const placement: import("./policy/panelLayout.js").Placement = panel;
export const form = theme.language === "form";
export const dockWidth = Math.max(8, panel.size-panel.paddingStart-panel.paddingEnd);
export const dockIconSize = panel.iconSize;
export const dockInset = panel.margin;
export const dockRailWidth = panel.size;
export const dockReserve = dockRailWidth+dockInset+panel.windowGap;

// Saving the profile from Desktop Settings reloads the world in place. The
// runtime provides __smoothiumReload before the first build; raw unit tests and
// isolated DESKTOP_OPTIONS overrides do not install a watcher.
const host = globalThis as typeof globalThis & {__smoothiumReload?: () => void};
if ((hasProfileFile || process.env.DESKTOP_OPTIONS === undefined) && typeof host.__smoothiumReload === "function") {
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const watcher = watch(dirname(configPath), (_event, name) => {
      if (name && name !== basename(configPath)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        watcher.close();
        host.__smoothiumReload?.();
      }, 80);
    });
    watcher.on("error", () => watcher.close());
    watcher.unref();
  } catch {
    // The config directory may not exist yet; the next login still reads it.
  }
}
