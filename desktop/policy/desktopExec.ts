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
