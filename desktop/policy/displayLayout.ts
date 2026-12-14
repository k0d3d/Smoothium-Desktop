import type { OutputConfig, OutputInfo } from "proscenium";

/** One output's saved layout: logical position, on/off, scale and mode. */
export interface SavedDisplay {
  x: number;
  y: number;
  enabled: boolean;
  scale: number;
  mode?: { width: number; height: number; refresh?: number };
}

export type SavedDisplays = Record<string, SavedDisplay>;
export type Placement = "left" | "right" | "above" | "below";

/** Where SIZE sits when placed at WHERE of ANCHOR, edges aligned. */
export function place(anchor: {x: number; y: number; width: number; height: number},
  size: {width: number; height: number}, where: Placement): {x: number; y: number} {
  switch (where) {
    case "left": return {x: anchor.x - size.width, y: anchor.y};
    case "right": return {x: anchor.x + anchor.width, y: anchor.y};
    case "above": return {x: anchor.x, y: anchor.y - size.height};
    case "below": return {x: anchor.x, y: anchor.y + anchor.height};
  }
}

/** The compositor's configuration for the outputs still connected. */
export function configsFor(outputs: readonly Pick<OutputInfo, "name">[], saved: SavedDisplays): OutputConfig[] {
  const known = new Set(outputs.map(o => o.name));
  return Object.entries(saved)
    .filter(([name]) => known.has(name))
    .map(([output, d]) => ({
      output, x: d.x, y: d.y, enabled: d.enabled, scale: d.scale,
      ...(d.mode ? {mode: d.mode} : {}),
    }));
}

/** Whether what the outputs report differs from what was saved. */
export function differs(outputs: readonly OutputInfo[], saved: SavedDisplays): boolean {
  for (const output of outputs) {
    const d = saved[output.name];
    if (!d) continue;
    if (d.enabled !== output.enabled) return true;
    if (!d.enabled) continue;
    if (d.x !== output.x || d.y !== output.y) return true;
    if (Math.abs(d.scale - output.scale) > 0.001) return true;
    if (d.mode && (d.mode.width !== output.currentMode.width ||
      d.mode.height !== output.currentMode.height ||
      (d.mode.refresh !== undefined && Math.abs(d.mode.refresh - output.currentMode.refresh) > 2000))) return true;
  }
  return false;
}

/** The next distinct size in MODES after CURRENT, wrapping; undefined without modes. */
export function nextMode(modes: readonly {width: number; height: number; refresh: number}[],
  current: {width: number; height: number}): {width: number; height: number; refresh: number} | undefined {
  const sizes: {width: number; height: number; refresh: number}[] = [];
  for (const mode of modes) {
    if (!sizes.some(size => size.width === mode.width && size.height === mode.height)) sizes.push(mode);
  }
  if (!sizes.length) return undefined;
  const at = sizes.findIndex(size => size.width === current.width && size.height === current.height);
  return sizes[(at + 1) % sizes.length];
}

/** HDMI-A-1 and HDMI-1 name the same connector; MST adds the letter. */
export function normalizeConnector(name: string): string {
  return name.replace(/-(A|B)(?=-|$)/, "");
}

/**
 * The GNOME layout saved in monitors.xml, for the outputs this compositor has.
 * The block covering the most outputs wins; its primary comes along.
 */
export function fromMonitorsXml(xml: string, names: readonly string[]):
  {displays: SavedDisplays; primary: string | null} {
  const byName = new Map(names.map(name => [normalizeConnector(name), name]));
  const blocks = [...xml.matchAll(/<configuration>([\s\S]*?)<\/configuration>/g)].map(match => match[1]);
  let best: {displays: SavedDisplays; primary: string | null; score: number} = {
    displays: {}, primary: null, score: 0,
  };
  for (const block of blocks) {
    const displays: SavedDisplays = {};
    let primary: string | null = null;
    let score = 0;
    for (const [, monitor] of block.matchAll(/<logicalmonitor>([\s\S]*?)<\/logicalmonitor>/g)) {
      const connector = monitor.match(/<connector>\s*([^<]+?)\s*<\/connector>/)?.[1];
      const output = connector ? byName.get(normalizeConnector(connector)) : undefined;
      if (!output) continue;
      const number = (tag: string) => {
        const value = Number(monitor.match(new RegExp(`<${tag}>\\s*(-?[0-9.]+)\\s*</${tag}>`))?.[1]);
        return Number.isFinite(value) ? value : undefined;
      };
      const mode = monitor.match(/<mode>([\s\S]*?)<\/mode>/)?.[1] ?? "";
      const width = Number(mode.match(/<width>\s*(\d+)\s*<\/width>/)?.[1]);
      const height = Number(mode.match(/<height>\s*(\d+)\s*<\/height>/)?.[1]);
      const rate = Number(mode.match(/<rate>\s*([0-9.]+)\s*<\/rate>/)?.[1]);
      displays[output] = {
        x: number("x") ?? 0,
        y: number("y") ?? 0,
        enabled: true,
        scale: number("scale") ?? 1,
        ...(width && height ? {mode: {
          width, height, ...(Number.isFinite(rate) && rate > 0 ? {refresh: Math.round(rate * 1000)} : {}),
        }} : {}),
      };
      score++;
      if (/<primary>\s*yes\s*<\/primary>/.test(monitor)) primary = output;
    }
    if (score > best.score) best = {displays, primary, score};
  }
  return {displays: best.displays, primary: best.primary};
}
