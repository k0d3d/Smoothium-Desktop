import type { Rectangle, WindowInfo } from "proscenium";
import type { ApplicationInfo } from "../lib/system/applications.js";

export type View = "desktop" | "windows" | "apps";
export function vertical(view: View, dy: number): View {
  if (Math.abs(dy) < 80) return view;
  if (dy < 0) return view === "desktop" ? "windows" : "apps";
  return view === "apps" ? "windows" : "desktop";
}

const panels = new Map([
  ["wifi","Wi-Fi"], ["network","Network"], ["bluetooth","Bluetooth"],
  ["sound","Sound"], ["printers","Printers"], ["online-accounts","Online Accounts"],
]);

export function settingsCommand(panel?: string) {
  if (panel && !panels.has(panel)) return null;
  return ["env", "XDG_CURRENT_DESKTOP=GNOME", "gnome-control-center", ...panel ? [panel] : []];
}

export interface Item {
  name: string;
  icon: string;
  app?: string;
  window?: number;
  panel?: string;
}

export function results(query: string, apps: readonly ApplicationInfo[], windows: readonly WindowInfo[]): Item[] {
  const q = query.toLowerCase().trim();
  const terms = q.split(/\s+/);
  const hits: Array<{item: Item; score: number}> = [];
  function add(item: Item, aliases: string) {
    const name = item.name.toLowerCase();
    const text = `${name} ${aliases.toLowerCase()}`;
    if (!terms.every(term => text.includes(term))) return;
    hits.push({ item, score: (name === q ? 6 : name.startsWith(q) ? 4 : 0) + (item.window ? 1 : 0) });
  }
  for (const w of windows) {
    const app = apps.find(a => a.id === w.appId || a.wmClass === w.appId);
    add({name:w.title || w.appId, icon:app?.icon ?? "", window:w.id}, `${w.appId} ${app?.name ?? ""}`);
  }
  for (const app of apps) {
    add({name:app.name, icon:app.icon, app:app.id}, `${app.id} ${app.keywords?.join(" ") ?? ""} ${app.detail}`);
    if (app.id === "org.gnome.Settings") {
      for (const [panel,name] of panels) add({name, icon:app.icon, app:app.id, panel}, `settings ${panel}`);
    }
  }
  return hits.sort((a,b) => b.score - a.score).map(hit => hit.item);
}

export function railBoxes(width: number, count: number): Rectangle[] {
  const stride = Math.min(144,(width-32)/count);
  return Array.from({length: count}, (_,i) => ({
    x: (width-stride*count)/2 + i*stride + 4, y: 76, width: Math.max(1,stride-8), height: 68,
  }));
}

export function dropIndex(rail: Rectangle[], x: number, y: number) {
  return rail.findIndex(r => x >= r.x && x < r.x+r.width && y >= r.y && y < r.y+r.height);
}

/**
 * The pointer where a native drag leaves a node, in the node's parent space.
 *
 * A screen restarts from its output's pixels, so a card inside a `Screen` (as in
 * the overview) is dragged in output-local coordinates, also when the output is
 * not at the layout's origin. Never subtract `output.x`/`output.y`: the
 * compositor has already taken the output offset out.
 */
export function dragPoint(event: { x: number; y: number; grabX?: number; grabY?: number }) {
  return { x: event.x + (event.grabX ?? 0), y: event.y + (event.grabY ?? 0) };
}

// Native manipulation stays relative to the source Screen throughout the grab.
// Use the pointer to choose a screen, then translate the node and pointer together.
export function dragTarget<T extends Rectangle>(outputs: readonly T[], source: T,
  event: {x:number; y:number; grabX?:number; grabY?:number}) {
  const point = dragPoint(event);
  const gx = source.x + point.x, gy = source.y + point.y;
  const output = outputs.find(o => gx >= o.x && gx < o.x+o.width && gy >= o.y && gy < o.y+o.height);
  if (!output) return null;
  return {output, x:event.x + source.x-output.x, y:event.y + source.y-output.y,
    pointerX:gx-output.x, pointerY:gy-output.y};
}

/** Whether a native drag carried its node past DISTANCE from (X, Y); a click otherwise. */
export function dragMoved(event: { x: number; y: number }, x: number, y: number, distance = 6) {
  return Math.hypot(event.x - x, event.y - y) >= distance;
}

export function gridSize(width: number, height: number) {
  return {cols: Math.max(1,Math.min(8,Math.floor((width-64)/138))),
    rows: Math.max(1,Math.min(5,Math.floor((height-240)/116)))};
}
