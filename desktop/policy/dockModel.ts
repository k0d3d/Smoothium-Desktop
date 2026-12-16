import type { WindowInfo } from "smoothium";
import type { ApplicationInfo } from "../system/applications.js";


/** gsettings prints a GVariant string array, not JSON. Remove only the final suffix. */
export function favorites(value: string) {
  return Array.from(value.matchAll(/(['"])((?:\\.|(?!\1).)*)\1/g), match =>
    match[2].replace(/\\(['"\\])/g, "$1").replace(/\.desktop$/, ""));
}

export interface Entry {
  key: string;
  name: string;
  app?: ApplicationInfo;
  ids: number[];
}

const genericLaunchers = new Set(["env", "sh", "bash", "flatpak", "snap", "gio", "python", "python3", "node"]);

function execBasename(exec?: string): string {
  if (!exec) return "";
  const first = exec.trim().replace(/^["']/, "").split(/[\s"']/)[0] ?? "";
  const base = first.split("/").pop()?.toLowerCase() ?? "";
  return base && !genericLaunchers.has(base) ? base : "";
}

function appAliases(app: ApplicationInfo): string[] {
  const out = new Set<string>();
  const id = app.id.toLowerCase();
  if (id.includes("_")) {
    const tail = id.slice(id.lastIndexOf("_") + 1);
    if (tail) out.add(tail);
  }
  if (id.includes(".")) {
    const tail = id.slice(id.lastIndexOf(".") + 1);
    if (tail) out.add(tail);
  }
  const bin = execBasename(app.exec);
  if (bin) out.add(bin);
  if (app.wmClass) {
    const wm = app.wmClass.toLowerCase();
    const dash = wm.indexOf("-");
    if (dash > 0) out.add(wm.slice(0, dash));
  }
  return [...out];
}

/** Build a case-insensitive lookup map from Wayland app_id / desktop id / alias -> ApplicationInfo. */
export function buildAppLookup(apps: readonly ApplicationInfo[]): Map<string, ApplicationInfo> {
  const lookup = new Map<string, ApplicationInfo>();
  const aliasCounts = new Map<string, number>();
  for (const app of apps) {
    for (const alias of appAliases(app)) aliasCounts.set(alias, (aliasCounts.get(alias) ?? 0) + 1);
  }
  for (const app of apps) {
    for (const alias of appAliases(app)) {
      if (aliasCounts.get(alias) === 1 && !lookup.has(alias)) lookup.set(alias, app);
    }
  }
  for (const app of apps) {
    if (app.wmClass) lookup.set(app.wmClass.toLowerCase(), app);
  }
  for (const app of apps) lookup.set(app.id.toLowerCase(), app);
  return lookup;
}

/** Match a single Wayland window app_id against installed desktop entries. */
export function matchApplication(apps: readonly ApplicationInfo[], appId: string): ApplicationInfo | undefined {
  if (!appId) return undefined;
  return buildAppLookup(apps).get(appId.toLowerCase());
}

export function entries(apps: readonly ApplicationInfo[], pins: readonly string[], windows: readonly WindowInfo[]) {
  const lookup = buildAppLookup(apps);
  const items = new Map<string,Entry>();
  for (const pin of pins) {
    const app = lookup.get(pin.toLowerCase());
    if (app) items.set(app.id, {key:app.id, name:app.name, app, ids:[]});
  }
  const byId = new Map(windows.map(w => [w.id,w]));
  for (const w of windows) {
    const id = (w.parent && byId.get(w.parent)?.appId) || w.appId;
    const app = lookup.get(id.toLowerCase());
    const key = app?.id ?? (id || `window:${w.id}`);
    const item = items.get(key) ?? {key, name:app?.name ?? (id || w.title), app, ids:[] as number[]};
    item.ids.push(w.id);
    items.set(key,item);
  }
  return [...items.values()];
}

export function cycle(ids: number[], focused: number | null) {
  return ids[(ids.indexOf(focused ?? -1)+1)%ids.length];
}

export function range(total: number, height: number, offset: number, size=24) {
  const step = Math.max(size-2,Math.min(size+10,Math.floor(height/Math.max(1,total))));
  const count = Math.min(total,Math.max(1,Math.floor(height/step)));
  return {step,count,start:Math.max(0,Math.min(offset,total-count))};
}

export function monthDays(year: number, month: number) {
  const lead = (new Date(year,month,1).getDay()+6)%7;
  const length = new Date(year,month+1,0).getDate();
  return Array.from({length:lead+length},(_,i) => i < lead ? null : i-lead+1);
}
