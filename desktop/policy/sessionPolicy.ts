import type { StageKeyEvent } from "proscenium";

export function idleSeconds(override: string | undefined, idle: number, delay: number, enabled: boolean) {
  if (override && /^\d+$/.test(override) && Number(override) <= 86400) return Number(override);
  return enabled && idle > 0 ? idle + Math.max(0, delay) : 0;
}

export function canUnlock(code: number | null, attempt: number, generation: number) {
  return code === 0 && attempt === generation;
}

export function stroke({pressed, key, modifiers, repeat, text}: StageKeyEvent) {
  if (!pressed) return null;
  if (key === "Escape") return "clear";
  if (key === "BackSpace") return "erase";
  if (repeat || modifiers.some(m => m !== "shift")) return null;
  if (key === "Return" || key === "KP_Enter") return "submit";
  return text && !/[\x00-\x1f\x7f]/.test(text) ? text : null;
}
