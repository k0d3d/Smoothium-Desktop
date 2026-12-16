const fieldCodes = new Set(["%f", "%F", "%u", "%U", "%d", "%D", "%n", "%N", "%i", "%c", "%k", "%v", "%m"]);

/**
 * Parse a Freedesktop Desktop Entry `Exec=` string into an argv array,
 * expanding quoted segments, unescaping `%%`, and dropping field codes.
 */
export function parseExec(exec: string): string[] {
  const raw: string[] = [];
  let current = "";
  let inToken = false;
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < exec.length; i++) {
    const ch = exec[i]!;
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < exec.length) {
        current += exec[++i]!;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
      continue;
    }
    if (ch === "\\" && i + 1 < exec.length) {
      current += exec[++i]!;
      inToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (inToken) {
        raw.push(current);
        current = "";
        inToken = false;
      }
      continue;
    }
    current += ch;
    inToken = true;
  }
  if (quote) return []; // Unterminated quote: fall back to gio launch.
  if (inToken) raw.push(current);

  const argv: string[] = [];
  for (const token of raw) {
    if (fieldCodes.has(token)) continue;
    const cleaned = token
      .replace(/%%|%[fFuUdDnNickvm]/g, m => (m === "%%" ? "%" : ""))
      .trim();
    if (cleaned) argv.push(cleaned);
  }
  return argv;
}

export interface DesktopActionInfo {
  id: string;
  name: string;
  exec: string;
  icon?: string;
}

/**
 * Parse `[Desktop Action <id>]` entries declared in a `.desktop` file's
 * `[Desktop Entry]` `Actions=` list, preserving declared order.
 */
export function parseDesktopActions(text: string): DesktopActionInfo[] {
  let declared: string[] = [];
  const groups = new Map<string, Map<string, string>>();
  let currentGroup = "";

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      currentGroup = line.slice(1, -1).trim();
      if (currentGroup.startsWith("Desktop Action ")) {
        const id = currentGroup.slice("Desktop Action ".length).trim();
        if (id && !groups.has(id)) groups.set(id, new Map());
      }
      continue;
    }
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (currentGroup === "Desktop Entry" && key === "Actions") {
      declared = value
        .split(";")
        .map(s => s.trim())
        .filter(Boolean);
    } else if (currentGroup.startsWith("Desktop Action ")) {
      const id = currentGroup.slice("Desktop Action ".length).trim();
      const map = groups.get(id);
      if (map && !map.has(key)) map.set(key, value);
    }
  }

  const result: DesktopActionInfo[] = [];
  const seen = new Set<string>();
  for (const id of declared) {
    if (seen.has(id)) continue;
    seen.add(id);
    const fields = groups.get(id);
    if (!fields) continue;
    const name = fields.get("Name");
    const exec = fields.get("Exec");
    if (!name || !exec) continue;
    const icon = fields.get("Icon") || undefined;
    result.push({ id, name, exec, ...(icon ? { icon } : {}) });
  }
  return result;
}
