// Pure helpers for the native settings sheet. The profile schema and its
// validation still live in scripts/desktop-config; these only shape what the
// user edits before handing a complete profile back for validation.

export interface Field {
  group: string;
  name: string;
  label: string;
  type: "boolean" | "integer" | "number" | "string" | "color" | "choice" | "list";
  value: unknown;
  choices?: string[];
  min?: number;
  max?: number;
}

export interface Schema {
  groups: {name: string; label: string; fields: string[]}[];
  fields: Field[];
}

export type Geometry = {size: number; iconSize: number; paddingStart: number; paddingEnd: number};

/** Python's round(), so both editors make the same choice on a .5 boundary. */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction < 0.5) return floor;
  if (fraction > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Honor the control the user touched, then give unused room back to the panel. */
export function fitPanel(changed: string, size: number, icon: number, start: number, end: number):
    [number, number, number, number] {
  if (changed !== "size") return [Math.max(size, icon + start + end), icon, start, end];
  icon = Math.max(12, Math.min(icon, size - start - end));
  const room = size - icon;
  if (start + end > room) {
    start = roundHalfEven(room * start / (start + end));
    end = room - start;
  }
  return [size, icon, start, end];
}

/** Turn what a text row shows back into the value its schema declares. */
export function parseField(field: Pick<Field,"type">, text: string): unknown {
  if (field.type === "integer") {
    if (!/^-?\d+$/.test(text.trim())) throw Error("Enter a whole number");
    const value = Number(text);
    if (!Number.isSafeInteger(value)) throw Error("Number is too large");
    return value;
  }
  if (field.type === "number") {
    const value = Number(text);
    if (!text.trim() || !Number.isFinite(value)) throw Error("Enter a number");
    return value;
  }
  if (field.type === "boolean") {
    if (text !== "true" && text !== "false") throw Error("Expected true or false");
    return text === "true";
  }
  if (field.type === "list") {
    const value = JSON.parse(text);
    if (!Array.isArray(value) || value.some(item => typeof item !== "number"))
      throw Error("Enter a JSON list of numbers");
    return value;
  }
  return text;
}

/** The form keeps flat `group.name` keys; the profile writes nested groups. */
export function nest(values: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [key, value] of Object.entries(values)) {
    const dot = key.indexOf(".");
    if (dot < 1) continue;
    (out[key.slice(0, dot)] ??= {})[key.slice(dot + 1)] = value;
  }
  return out;
}

export function shown(field: Field, horizontal: boolean): string {
  if (field.name === "paddingStart")
    return `Inner ${horizontal ? "top" : "left"} spacing (px)`;
  if (field.name === "paddingEnd")
    return `Inner ${horizontal ? "bottom" : "right"} spacing (px)`;
  if (field.group === "panel" && field.name === "edge") return "Panel edge";
  return field.label;
}
