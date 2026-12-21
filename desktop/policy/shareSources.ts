import type { OutputInfo, ShareInfo, ShareSource, WindowInfo } from "smoothium";

export function sources(types: ShareInfo["types"], outputs: readonly OutputInfo[], windows: readonly WindowInfo[]) {
  const choices: {key:string; label:string; source:ShareSource}[] = [];
  if (types.includes("screen")) {
    for (const o of outputs) {
      if (o.enabled) choices.push({key:`output:${o.name}`,label:`Screen · ${o.name}`,source:{output:o.name}});
    }
  }
  if (types.includes("window")) {
    for (const w of windows) {
      choices.push({key:`window:${w.id}`,label:`Window · ${w.title || w.appId}`,source:{window:w.id}});
    }
  }
  return choices;
}

/** The stable value to remember for a choice: outputs keep their name;
 * windows are remembered by app, since window ids do not survive a session. */
export function memoryValue(key: string, windows: readonly WindowInfo[]): string {
  if (!key.startsWith("window:")) return key;
  const win = windows.find(w => w.id === Number(key.slice(7)));
  return win ? `window-app:${win.appId}` : key;
}

/** The remembered choice still on offer, or "" when there is none. */
export function rememberedChoice(
  choices: readonly {key:string}[], windows: readonly WindowInfo[], remembered: string,
): string {
  if (!remembered) return "";
  if (choices.some(c => c.key === remembered)) return remembered;
  if (remembered.startsWith("window-app:")) {
    const appId = remembered.slice("window-app:".length);
    const win = windows.find(w => w.appId === appId);
    if (win && choices.some(c => c.key === `window:${win.id}`)) return `window:${win.id}`;
  }
  return "";
}

/** Memories are kept per requesting app, so each app re-offers its own last source. */
export function memoryKey(app: string | undefined): string {
  return (app ?? "").trim().toLowerCase() || "application";
}
