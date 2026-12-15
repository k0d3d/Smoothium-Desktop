// Scene order is depth: there is no z-index. Overlay plugins are still sibling
// subtrees, so the host keeps their draw order here. Modal surfaces come first;
// the built-in capture layer sits above them so a selection is never hidden by
// an already-open switcher. Stable order within a layer follows enablement.
export const overlayLayers = ["modal", "capture"] as const;
export type OverlayLayer = (typeof overlayLayers)[number];

function rank(layer: string | undefined): number {
  const index = overlayLayers.indexOf((layer ?? "modal") as OverlayLayer);
  return index < 0 ? 0 : index;
}

export function overlayStack<T extends {overlayLayer?: string}>(plugins: readonly T[]): T[] {
  return plugins
    .map((plugin, index) => ({plugin, index, rank: rank(plugin.overlayLayer)}))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(item => item.plugin);
}

/**
 * Capture-layer overlays (such as Screenshot) remain available over Overview,
 * Altscape Overview, and Switchboard; only lock / share-picker prompts block them.
 */
export function isOverlayBlocked(layer: string | undefined, blocked: boolean, captureBlocked = false): boolean {
  return layer === "capture" ? captureBlocked : blocked;
}
