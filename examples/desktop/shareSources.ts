import type { OutputInfo, ShareInfo, ShareSource, WindowInfo } from "proscenium";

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
