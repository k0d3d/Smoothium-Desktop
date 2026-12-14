import type { WindowInfo } from "proscenium";
import type { ApplicationInfo } from "../lib/system/applications.js";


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

export function entries(apps: readonly ApplicationInfo[], pins: readonly string[], windows: readonly WindowInfo[]) {
  const lookup = new Map<string,ApplicationInfo>();
  for (const app of apps) {
    if (app.wmClass) lookup.set(app.wmClass.toLowerCase(), app);
  }
  for (const app of apps) lookup.set(app.id.toLowerCase(),app);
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
