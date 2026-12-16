/**
 * Pure policy engine for Keystroke — Smoothium's composable Raycast/Vicinae-style
 * command palette and application launcher.
 *
 * Zero Node/DOM/compositor dependencies so every parser, scorer, calculator,
 * unit converter, color inspector, and frecency ranker is deterministic and
 * directly unit-testable.
 */

export type KeystrokeMode = "root" | "emoji" | "clipboard" | "files" | "shell" | "snippets" | "guide";

export type QueryIntent = "default" | "launch" | "close";

export interface ParsedQuery {
  raw: string;
  mode: KeystrokeMode;
  /** The effective search term after stripping prefixes, leading verbs, and trailing punctuation. */
  term: string;
  /** The raw argument after an explicit prefix (e.g. `> ls -la` -> `ls -la`), preserving punctuation. */
  arg: string;
  intent: QueryIntent;
  /** Explicit web quicklink shortcut when matched (e.g. `gh `, `yt `, `g `, `? `). */
  webShortcut?: { id: string; label: string; url: string; query: string };
}

export interface SearchableEntry {
  id: string;
  title: string;
  subtitle?: string;
  category?: string;
  breadcrumb?: string;
  keywords?: readonly string[];
}

export interface UsageRecord {
  count: number;
  lastUsed: number;
}

export type UsageMap = Record<string, UsageRecord>;

export interface AnswerCard {
  kind: "math" | "unit" | "base" | "color";
  expression: string;
  result: string;
  copyValue: string;
  detail: string;
  /** Optional secondary copy formats (e.g. RGB / HSL for colors, Binary / Hex for bases). */
  alternates?: { label: string; value: string }[];
  /** Valid CSS/Smoothium `#RRGGBB` swatch colour when `kind === "color"`. */
  swatch?: string;
}

export interface EmojiEntry {
  char: string;
  name: string;
  category: string;
  keywords: readonly string[];
}

export interface SnippetEntry {
  id: string;
  name: string;
  keyword: string;
  content: string;
  description?: string;
}

export type SearchEngineId = "google" | "duckduckgo" | "kagi" | "perplexity" | "brave";

export const SEARCH_ENGINES: Record<SearchEngineId, { name: string; template: string }> = {
  google: { name: "Google", template: "https://www.google.com/search?q=%s" },
  duckduckgo: { name: "DuckDuckGo", template: "https://duckduckgo.com/?q=%s" },
  kagi: { name: "Kagi", template: "https://kagi.com/search?q=%s" },
  perplexity: { name: "Perplexity", template: "https://www.perplexity.ai/search?q=%s" },
  brave: { name: "Brave Search", template: "https://search.brave.com/search?q=%s" },
};

const WEB_SHORTCUTS: Record<string, { id: string; label: string; template: string }> = {
  g: { id: "google", label: "Google", template: "https://www.google.com/search?q=%s" },
  ddg: { id: "duckduckgo", label: "DuckDuckGo", template: "https://duckduckgo.com/?q=%s" },
  gh: { id: "github", label: "GitHub", template: "https://github.com/search?q=%s" },
  yt: { id: "youtube", label: "YouTube", template: "https://www.youtube.com/results?search_query=%s" },
  wiki: { id: "wikipedia", label: "Wikipedia", template: "https://en.wikipedia.org/w/index.php?search=%s" },
  npm: { id: "npm", label: "npm", template: "https://www.npmjs.com/search?q=%s" },
  mdn: { id: "mdn", label: "MDN Docs", template: "https://developer.mozilla.org/en-US/search?q=%s" },
  r: { id: "reddit", label: "Reddit", template: "https://www.reddit.com/search/?q=%s" },
};

export function buildWebSearchUrl(engine: string, query: string): { label: string; url: string } {
  const key = (Object.hasOwn(SEARCH_ENGINES, engine) ? engine : "google") as SearchEngineId;
  const spec = SEARCH_ENGINES[key];
  return {
    label: spec.name,
    url: spec.template.replace("%s", encodeURIComponent(query.trim())),
  };
}

const LAUNCH_VERBS = /^(?:open|launch|start|run|switch\s+to|focus|go\s+to|show)\s+/i;
const CLOSE_VERBS = /^(?:close|quit|kill|exit|terminate)\s+/i;

/** Strip natural launcher verbs and trailing punctuation from a root query. */
export function normalizeQueryTerm(input: string): { term: string; intent: QueryIntent } {
  const trimmed = input.trim();
  if (!trimmed) return { term: "", intent: "default" };
  let intent: QueryIntent = "default";
  let cleaned = trimmed;
  if (CLOSE_VERBS.test(cleaned)) {
    intent = "close";
    cleaned = cleaned.replace(CLOSE_VERBS, "");
  } else if (LAUNCH_VERBS.test(cleaned)) {
    intent = "launch";
    cleaned = cleaned.replace(LAUNCH_VERBS, "");
  }
  // Remove trailing filler punctuation unless the user is typing a path or math expression.
  if (!/[0-9)=%]$/.test(cleaned) && !cleaned.startsWith("/") && !cleaned.startsWith("~")) {
    cleaned = cleaned.replace(/[?!.,;:]+$/g, "");
  }
  return { term: cleaned.trim(), intent };
}

/** Parse the search bar input into an active mode, effective search term, and optional web shortcut. */
export function parseQuery(raw: string, lockedMode: KeystrokeMode = "root", defaultEngine = "google"): ParsedQuery {
  const trimmed = raw.trimStart();
  if (lockedMode !== "root") {
    return {
      raw,
      mode: lockedMode,
      term: raw.trim(),
      arg: raw.trim(),
      intent: "default",
    };
  }

  // Interactive guide shortcut (`learn`, `guide`, `?help`)
  if (/^(?:learn|guide|\?help)$/i.test(trimmed.trim())) {
    return { raw, mode: "guide", term: "", arg: "", intent: "default" };
  }

  // Emoji prefix: `:fire` or `:`
  if (trimmed.startsWith(":")) {
    const arg = trimmed.slice(1).trim();
    return { raw, mode: "emoji", term: arg, arg, intent: "default" };
  }

  // Shell command prefix: `> ls -la`
  if (trimmed.startsWith(">")) {
    const arg = trimmed.slice(1).trim();
    return { raw, mode: "shell", term: arg, arg, intent: "default" };
  }

  // File search prefix: `f notes`, `file report`, `~/Projects`, `/etc/hosts`
  if (/^(?:f|file)\s+/i.test(trimmed)) {
    const arg = trimmed.replace(/^(?:f|file)\s+/i, "").trim();
    return { raw, mode: "files", term: arg, arg, intent: "default" };
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("/")) {
    const arg = trimmed.trim();
    return { raw, mode: "files", term: arg, arg, intent: "default" };
  }

  // Clipboard prefix: `cb foo` or `clip foo`
  if (/^(?:cb|clip)\s+/i.test(trimmed)) {
    const arg = trimmed.replace(/^(?:cb|clip)\s+/i, "").trim();
    return { raw, mode: "clipboard", term: arg, arg, intent: "default" };
  }

  // Snippets prefix: `sn ` or `snip `
  if (/^(?:sn|snip)\s+/i.test(trimmed)) {
    const arg = trimmed.replace(/^(?:sn|snip)\s+/i, "").trim();
    return { raw, mode: "snippets", term: arg, arg, intent: "default" };
  }

  // Web quicklinks: `? query` or `gh query`, `yt query`, etc.
  if (trimmed.startsWith("? ")) {
    const q = trimmed.slice(2).trim();
    if (q) {
      const built = buildWebSearchUrl(defaultEngine, q);
      return {
        raw,
        mode: "root",
        term: q,
        arg: q,
        intent: "default",
        webShortcut: { id: defaultEngine, label: built.label, url: built.url, query: q },
      };
    }
  }
  const webMatch = trimmed.match(/^([a-z]{1,4})\s+(.+)$/i);
  if (webMatch) {
    const prefix = webMatch[1]!.toLowerCase();
    const spec = WEB_SHORTCUTS[prefix];
    const q = webMatch[2]!.trim();
    if (spec && q) {
      return {
        raw,
        mode: "root",
        term: q,
        arg: q,
        intent: "default",
        webShortcut: {
          id: spec.id,
          label: spec.label,
          url: spec.template.replace("%s", encodeURIComponent(q)),
          query: q,
        },
      };
    }
  }

  const { term, intent } = normalizeQueryTerm(raw);
  return { raw, mode: "root", term, arg: raw.trim(), intent };
}

/* -------------------------------------------------------------------------- */
/* Fuzzy Matching & Frecency                                                  */
/* -------------------------------------------------------------------------- */

function initialsOf(text: string): string {
  return text
    .split(/[\s/_.:-]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toLowerCase())
    .join("");
}

function scoreField(term: string, text: string, weight: number): number {
  if (!text) return -1;
  const hay = text.toLowerCase();
  if (hay === term) return Math.round(240 * weight);
  if (hay.startsWith(term)) return Math.round(185 * weight);

  // Word-boundary or substring match
  const idx = hay.indexOf(term);
  if (idx >= 0) {
    const boundary = idx === 0 || /[\s/_.:-]/.test(hay[idx - 1]!);
    return Math.round((boundary ? 145 : 100) * weight - Math.min(idx, 30));
  }

  // Acronym match (e.g. "ds" -> "Desktop Settings", "vs" -> "Visual Studio Code")
  if (term.length >= 2 && term.length <= 8) {
    const acronym = initialsOf(text);
    if (acronym === term) return Math.round(160 * weight);
    if (acronym.startsWith(term)) return Math.round(130 * weight);
  }

  // Ordered subsequence match with gap penalty
  let qi = 0;
  let gaps = 0;
  let last = -1;
  let boundaryHits = 0;
  for (let i = 0; i < hay.length && qi < term.length; i++) {
    if (hay[i] === term[qi]) {
      if (i === 0 || /[\s/_.:-]/.test(hay[i - 1]!)) boundaryHits++;
      if (last >= 0 && i - last > 1) gaps += i - last - 1;
      last = i;
      qi++;
    }
  }
  if (qi < term.length) return -1;
  // Require reasonable compactness so random letters across long descriptions don't pollute hits
  if (term.length >= 3 && gaps > term.length * 4) return -1;
  return Math.max(12, Math.round((72 + boundaryHits * 8 - gaps * 2) * weight));
}

/**
 * Score an entry against a query string (supporting multi-word AND, acronyms,
 * breadcrumb paths, and fuzzy subsequences). Returns -1 when non-matching.
 */
export function fuzzyScore(query: string, entry: SearchableEntry): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;

  const terms = q.split(/\s+/).filter(Boolean);
  let total = 0;
  for (const term of terms) {
    let best = -1;
    best = Math.max(best, scoreField(term, entry.title, 4.0));
    if (entry.breadcrumb) best = Math.max(best, scoreField(term, entry.breadcrumb, 3.0));
    if (entry.category) best = Math.max(best, scoreField(term, entry.category, 2.2));
    if (entry.subtitle) best = Math.max(best, scoreField(term, entry.subtitle, 1.8));
    if (entry.keywords) {
      for (const kw of entry.keywords) {
        best = Math.max(best, scoreField(term, kw, 2.4));
      }
    }
    if (best < 0) return -1;
    total += best;
  }

  // Bonus if the full multi-word phrase appears directly in title/breadcrumb
  if (terms.length > 1) {
    const titleLow = entry.title.toLowerCase();
    if (titleLow === q) total += 300;
    else if (titleLow.startsWith(q)) total += 160;
    else if (titleLow.includes(q)) total += 80;
  }
  return total;
}

/** Compute a bounded frecency bonus (0..220) decaying gracefully over time. */
export function frecencyBoost(usage: UsageMap, id: string, now = Date.now()): number {
  const rec = usage[id];
  if (!rec || rec.count <= 0) return 0;
  const ageHours = Math.max(0, (now - rec.lastUsed) / 3_600_000);
  const recencyWeight = ageHours < 1 ? 1.5 : ageHours < 24 ? 1.2 : ageHours < 168 ? 0.9 : 0.5;
  return Math.min(220, Math.round(Math.log2(rec.count + 1) * 48 * recencyWeight));
}

export function recordUsage(usage: UsageMap, id: string, now = Date.now(), maxEntries = 200): UsageMap {
  const prev = usage[id];
  const next: UsageMap = {
    ...usage,
    [id]: { count: (prev?.count ?? 0) + 1, lastUsed: now },
  };
  const keys = Object.keys(next);
  if (keys.length <= maxEntries) return next;
  const sorted = keys.sort((a, b) => next[b]!.lastUsed - next[a]!.lastUsed).slice(0, maxEntries);
  return Object.fromEntries(sorted.map((k) => [k, next[k]!]));
}

/* -------------------------------------------------------------------------- */
/* Safe Math Expression Evaluator (Recursive Descent, Zero eval/Function)     */
/* -------------------------------------------------------------------------- */

type Token =
  | { kind: "num"; value: number }
  | { kind: "id"; value: string }
  | { kind: "op"; value: string }
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "comma" };

const MATH_CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
};

const MATH_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: (x) => Math.sqrt(x),
  abs: (x) => Math.abs(x),
  round: (x, d = 0) => {
    const f = 10 ** Math.max(0, Math.min(10, Math.trunc(d)));
    return Math.round(x * f) / f;
  },
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  log: (x) => Math.log10(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  ln: (x) => Math.log(x),
  exp: (x) => Math.exp(x),
  pow: (a, b) => a ** b,
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
};

function tokenizeMath(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "comma" });
      i++;
      continue;
    }
    if ("+-*/%^".includes(ch)) {
      if (ch === "*" && input[i + 1] === "*") {
        tokens.push({ kind: "op", value: "^" });
        i += 2;
      } else {
        tokens.push({ kind: "op", value: ch });
        i++;
      }
      continue;
    }
    // Hex / binary / octal integer literals
    if (ch === "0" && (input[i + 1] === "x" || input[i + 1] === "X")) {
      let end = i + 2;
      while (end < input.length && /[0-9a-fA-F_]/.test(input[end]!)) end++;
      const digits = input.slice(i + 2, end).replace(/_/g, "");
      if (!digits) return null;
      tokens.push({ kind: "num", value: parseInt(digits, 16) });
      i = end;
      continue;
    }
    if (ch === "0" && (input[i + 1] === "b" || input[i + 1] === "B")) {
      let end = i + 2;
      while (end < input.length && /[01_]/.test(input[end]!)) end++;
      const digits = input.slice(i + 2, end).replace(/_/g, "");
      if (!digits) return null;
      tokens.push({ kind: "num", value: parseInt(digits, 2) });
      i = end;
      continue;
    }
    if (ch === "0" && (input[i + 1] === "o" || input[i + 1] === "O")) {
      let end = i + 2;
      while (end < input.length && /[0-7_]/.test(input[end]!)) end++;
      const digits = input.slice(i + 2, end).replace(/_/g, "");
      if (!digits) return null;
      tokens.push({ kind: "num", value: parseInt(digits, 8) });
      i = end;
      continue;
    }
    // Decimal numbers (with optional underscores or scientific notation)
    if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(input[i + 1] ?? ""))) {
      let end = i;
      let sawDot = false;
      while (end < input.length) {
        const c = input[end]!;
        if (/[0-9_]/.test(c)) {
          end++;
        } else if (c === "." && !sawDot) {
          sawDot = true;
          end++;
        } else {
          break;
        }
      }
      if ((input[end] === "e" || input[end] === "E") && /[+-0-9]/.test(input[end + 1] ?? "")) {
        end++;
        if (input[end] === "+" || input[end] === "-") end++;
        while (end < input.length && /[0-9]/.test(input[end]!)) end++;
      }
      const num = Number(input.slice(i, end).replace(/_/g, ""));
      if (!Number.isFinite(num)) return null;
      tokens.push({ kind: "num", value: num });
      i = end;
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let end = i;
      while (end < input.length && /[a-zA-Z0-9]/.test(input[end]!)) end++;
      tokens.push({ kind: "id", value: input.slice(i, end).toLowerCase() });
      i = end;
      continue;
    }
    return null;
  }
  return tokens;
}

export function formatNumber(n: number): { display: string; copy: string } {
  if (!Number.isFinite(n)) return { display: "", copy: "" };
  const cleaned = Math.abs(n) < 1e-12 ? 0 : Number(n.toPrecision(12));
  const copy = String(cleaned);
  if (Math.abs(cleaned) >= 1e12 || (Math.abs(cleaned) > 0 && Math.abs(cleaned) < 1e-6)) {
    return { display: cleaned.toExponential(6).replace(/\.?0+e/, "e"), copy };
  }
  const [intPart, fracPart] = copy.split(".");
  const withCommas = intPart!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return {
    display: fracPart ? `${withCommas}.${fracPart}` : withCommas,
    copy,
  };
}

/** Evaluate a mathematical expression safely. Returns null for plain words or single bare numbers. */
export function evaluateMath(raw: string): AnswerCard | null {
  const trimmed = raw.trim().replace(/^=\s*/, "");
  if (!trimmed || trimmed.length > 160) return null;

  // Handle "X% of Y" syntax naturally (e.g. "15% of 240")
  const pctOf = trimmed.match(/^([+-]?\d+(?:\.\d+)?)\s*%\s+of\s+(.+)$/i);
  if (pctOf) {
    const base = evaluateMathNumber(pctOf[2]!);
    if (base !== null) {
      const val = (Number(pctOf[1]) / 100) * base;
      const fmt = formatNumber(val);
      return {
        kind: "math",
        expression: trimmed,
        result: fmt.display,
        copyValue: fmt.copy,
        detail: "Percentage",
      };
    }
  }

  // Handle "X + Y%" and "X - Y%" (e.g. "200 + 15%", "80 - 25%")
  const pctAdd = trimmed.match(/^(.+?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%$/);
  if (pctAdd) {
    const base = evaluateMathNumber(pctAdd[1]!);
    if (base !== null) {
      const factor = Number(pctAdd[3]) / 100;
      const val = pctAdd[2] === "+" ? base * (1 + factor) : base * (1 - factor);
      const fmt = formatNumber(val);
      return {
        kind: "math",
        expression: trimmed,
        result: fmt.display,
        copyValue: fmt.copy,
        detail: "Percentage adjustment",
      };
    }
  }

  // Don't hijack single bare decimal numbers (like "42") or plain app names ("e", "pi" alone unless explicit `=`)
  const explicit = raw.trim().startsWith("=");
  const hasOperatorOrFn = /[+\-*/%^()]/.test(trimmed);
  if (!explicit && !hasOperatorOrFn) return null;

  const value = evaluateMathNumber(trimmed);
  if (value === null || !Number.isFinite(value)) return null;

  const fmt = formatNumber(value);
  const alternates: { label: string; value: string }[] = [];
  if (Number.isInteger(value) && Math.abs(value) <= 0xffffffff) {
    alternates.push({ label: "Hex", value: `0x${(value >>> 0).toString(16).toUpperCase()}` });
    if (value >= 0 && value <= 65535) {
      alternates.push({ label: "Binary", value: `0b${value.toString(2)}` });
    }
  }

  return {
    kind: "math",
    expression: trimmed,
    result: fmt.display,
    copyValue: fmt.copy,
    detail: "Calculator",
    alternates: alternates.length ? alternates : undefined,
  };
}

export function evaluateMathNumber(expr: string): number | null {
  const tokens = tokenizeMath(expr);
  if (!tokens || !tokens.length) return null;
  let pos = 0;

  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  function parseAdd(): number {
    let left = parseMul();
    while (peek()?.kind === "op" && (peek()!.kind === "op" && ((peek() as { value: string }).value === "+" || (peek() as { value: string }).value === "-"))) {
      const op = (take() as { value: string }).value;
      const right = parseMul();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseMul(): number {
    let left = parsePow();
    while (true) {
      const t = peek();
      if (t?.kind === "op" && (t.value === "*" || t.value === "/" || t.value === "%")) {
        take();
        const right = parsePow();
        if (t.value === "*") left *= right;
        else if (t.value === "/") {
          if (right === 0) throw Error("div0");
          left /= right;
        } else {
          if (right === 0) throw Error("mod0");
          left %= right;
        }
      } else if (t?.kind === "lparen" || t?.kind === "id") {
        // Implicit multiplication: `2(3+4)` or `2pi`
        left *= parsePow();
      } else {
        break;
      }
    }
    return left;
  }

  function parsePow(): number {
    const base = parseUnary();
    const t = peek();
    if (t?.kind === "op" && t.value === "^") {
      take();
      const exp = parsePow();
      return base ** exp;
    }
    return base;
  }

  function parseUnary(): number {
    const t = peek();
    if (t?.kind === "op" && (t.value === "+" || t.value === "-")) {
      take();
      const val = parseUnary();
      return t.value === "-" ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const t = take();
    if (!t) throw Error("eof");
    if (t.kind === "num") return t.value;
    if (t.kind === "lparen") {
      const val = parseAdd();
      const close = take();
      if (close?.kind !== "rparen") throw Error("rparen");
      return val;
    }
    if (t.kind === "id") {
      if (peek()?.kind === "lparen") {
        const fn = MATH_FUNCTIONS[t.value];
        if (!fn) throw Error("fn");
        take(); // '('
        const args: number[] = [];
        if (peek()?.kind !== "rparen") {
          args.push(parseAdd());
          while (peek()?.kind === "comma") {
            take();
            args.push(parseAdd());
          }
        }
        const close = take();
        if (close?.kind !== "rparen" || args.length === 0) throw Error("args");
        return fn(...args);
      }
      if (Object.hasOwn(MATH_CONSTANTS, t.value)) return MATH_CONSTANTS[t.value]!;
      throw Error("id");
    }
    throw Error("token");
  }

  try {
    const result = parseAdd();
    if (pos !== tokens.length || !Number.isFinite(result)) return null;
    return result;
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* Unit & Number Base Converter                                               */
/* -------------------------------------------------------------------------- */

interface LinearUnit {
  group: "length" | "mass" | "data" | "time" | "speed";
  label: string;
  toBase: number;
}

const LINEAR_UNITS: Record<string, LinearUnit> = {
  // Length (base: meter)
  mm: { group: "length", label: "mm", toBase: 0.001 },
  cm: { group: "length", label: "cm", toBase: 0.01 },
  m: { group: "length", label: "m", toBase: 1 },
  meter: { group: "length", label: "m", toBase: 1 },
  meters: { group: "length", label: "m", toBase: 1 },
  km: { group: "length", label: "km", toBase: 1000 },
  in: { group: "length", label: "in", toBase: 0.0254 },
  inch: { group: "length", label: "in", toBase: 0.0254 },
  inches: { group: "length", label: "in", toBase: 0.0254 },
  ft: { group: "length", label: "ft", toBase: 0.3048 },
  foot: { group: "length", label: "ft", toBase: 0.3048 },
  feet: { group: "length", label: "ft", toBase: 0.3048 },
  yd: { group: "length", label: "yd", toBase: 0.9144 },
  yard: { group: "length", label: "yd", toBase: 0.9144 },
  yards: { group: "length", label: "yd", toBase: 0.9144 },
  mi: { group: "length", label: "mi", toBase: 1609.344 },
  mile: { group: "length", label: "mi", toBase: 1609.344 },
  miles: { group: "length", label: "mi", toBase: 1609.344 },

  // Mass (base: gram)
  mg: { group: "mass", label: "mg", toBase: 0.001 },
  g: { group: "mass", label: "g", toBase: 1 },
  gram: { group: "mass", label: "g", toBase: 1 },
  grams: { group: "mass", label: "g", toBase: 1 },
  kg: { group: "mass", label: "kg", toBase: 1000 },
  oz: { group: "mass", label: "oz", toBase: 28.349523125 },
  lb: { group: "mass", label: "lb", toBase: 453.59237 },
  lbs: { group: "mass", label: "lb", toBase: 453.59237 },
  pound: { group: "mass", label: "lb", toBase: 453.59237 },
  pounds: { group: "mass", label: "lb", toBase: 453.59237 },

  // Data (base: byte)
  b: { group: "data", label: "B", toBase: 1 },
  byte: { group: "data", label: "B", toBase: 1 },
  bytes: { group: "data", label: "B", toBase: 1 },
  kb: { group: "data", label: "KB", toBase: 1000 },
  mb: { group: "data", label: "MB", toBase: 1e6 },
  gb: { group: "data", label: "GB", toBase: 1e9 },
  tb: { group: "data", label: "TB", toBase: 1e12 },
  kib: { group: "data", label: "KiB", toBase: 1024 },
  mib: { group: "data", label: "MiB", toBase: 1024 ** 2 },
  gib: { group: "data", label: "GiB", toBase: 1024 ** 3 },
  tib: { group: "data", label: "TiB", toBase: 1024 ** 4 },

  // Time (base: second)
  ms: { group: "time", label: "ms", toBase: 0.001 },
  s: { group: "time", label: "s", toBase: 1 },
  sec: { group: "time", label: "s", toBase: 1 },
  secs: { group: "time", label: "s", toBase: 1 },
  min: { group: "time", label: "min", toBase: 60 },
  mins: { group: "time", label: "min", toBase: 60 },
  h: { group: "time", label: "h", toBase: 3600 },
  hr: { group: "time", label: "h", toBase: 3600 },
  hrs: { group: "time", label: "h", toBase: 3600 },
  hour: { group: "time", label: "h", toBase: 3600 },
  hours: { group: "time", label: "h", toBase: 3600 },
  d: { group: "time", label: "d", toBase: 86400 },
  day: { group: "time", label: "d", toBase: 86400 },
  days: { group: "time", label: "d", toBase: 86400 },
  wk: { group: "time", label: "wk", toBase: 604800 },
  week: { group: "time", label: "wk", toBase: 604800 },
  weeks: { group: "time", label: "wk", toBase: 604800 },

  // Speed (base: m/s)
  "m/s": { group: "speed", label: "m/s", toBase: 1 },
  "km/h": { group: "speed", label: "km/h", toBase: 1 / 3.6 },
  kph: { group: "speed", label: "km/h", toBase: 1 / 3.6 },
  mph: { group: "speed", label: "mph", toBase: 0.44704 },
  kn: { group: "speed", label: "kn", toBase: 0.514444 },
  knots: { group: "speed", label: "kn", toBase: 0.514444 },
};

const TEMP_ALIAS: Record<string, "c" | "f" | "k"> = {
  c: "c",
  celsius: "c",
  "°c": "c",
  f: "f",
  fahrenheit: "f",
  "°f": "f",
  k: "k",
  kelvin: "k",
};

function convertTemp(val: number, from: "c" | "f" | "k", to: "c" | "f" | "k"): number {
  const c = from === "c" ? val : from === "f" ? ((val - 32) * 5) / 9 : val - 273.15;
  return to === "c" ? c : to === "f" ? (c * 9) / 5 + 32 : c + 273.15;
}

export function evaluateConversion(raw: string): AnswerCard | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Bare prefixed number base literal: `0xff`, `0b101010`, `0o755`
  if (/^0x[0-9a-f]+$/i.test(trimmed)) {
    const val = parseInt(trimmed.slice(2), 16);
    if (Number.isSafeInteger(val)) {
      return {
        kind: "base",
        expression: `${trimmed} → decimal`,
        result: String(val),
        copyValue: String(val),
        detail: "Hexadecimal to Decimal",
        alternates: [
          { label: "Binary", value: `0b${val.toString(2)}` },
          { label: "Octal", value: `0o${val.toString(8)}` },
        ],
      };
    }
  }
  if (/^0b[01]+$/i.test(trimmed)) {
    const val = parseInt(trimmed.slice(2), 2);
    if (Number.isSafeInteger(val)) {
      return {
        kind: "base",
        expression: `${trimmed} → decimal`,
        result: String(val),
        copyValue: String(val),
        detail: "Binary to Decimal",
        alternates: [{ label: "Hex", value: `0x${val.toString(16).toUpperCase()}` }],
      };
    }
  }

  // Explicit number base conversion: `255 to hex`, `0xff in bin`, `42 to bin`
  const baseMatch = trimmed.match(/^(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)\s+(?:to|in)\s+(hex|dec|bin|oct)$/i);
  if (baseMatch) {
    const src = baseMatch[1]!.toLowerCase();
    const target = baseMatch[2]!.toLowerCase();
    const val = src.startsWith("0x")
      ? parseInt(src.slice(2), 16)
      : src.startsWith("0b")
        ? parseInt(src.slice(2), 2)
        : src.startsWith("0o")
          ? parseInt(src.slice(2), 8)
          : parseInt(src, 10);
    if (Number.isSafeInteger(val)) {
      const out =
        target === "hex"
          ? `0x${val.toString(16).toUpperCase()}`
          : target === "bin"
            ? `0b${val.toString(2)}`
            : target === "oct"
              ? `0o${val.toString(8)}`
              : String(val);
      return {
        kind: "base",
        expression: `${baseMatch[1]} → ${target.toUpperCase()}`,
        result: out,
        copyValue: out,
        detail: "Number Base Converter",
        alternates: [
          { label: "Dec", value: String(val) },
          { label: "Hex", value: `0x${val.toString(16).toUpperCase()}` },
          { label: "Bin", value: `0b${val.toString(2)}` },
        ].filter((a) => a.value !== out),
      };
    }
  }

  // Unit conversion: `100 km to mi`, `72 f in c`, `2.5 gb to mb`
  const unitMatch = trimmed.match(/^([+-]?\d+(?:\.\d+)?)\s*([a-z°/]+)\s+(?:to|in|->|=>)\s+([a-z°/]+)$/i);
  if (!unitMatch) return null;
  const amount = Number(unitMatch[1]);
  const fromRaw = unitMatch[2]!.toLowerCase();
  const toRaw = unitMatch[3]!.toLowerCase();
  if (!Number.isFinite(amount)) return null;

  // Temperature
  const tFrom = TEMP_ALIAS[fromRaw];
  const tTo = TEMP_ALIAS[toRaw];
  if (tFrom && tTo) {
    const out = convertTemp(amount, tFrom, tTo);
    const fmt = formatNumber(Number(out.toFixed(4)));
    const labelOf = (u: "c" | "f" | "k") => (u === "k" ? "K" : `°${u.toUpperCase()}`);
    return {
      kind: "unit",
      expression: `${amount} ${labelOf(tFrom)} → ${labelOf(tTo)}`,
      result: `${fmt.display} ${labelOf(tTo)}`,
      copyValue: `${fmt.copy} ${labelOf(tTo)}`,
      detail: "Temperature",
      alternates: [{ label: "Number only", value: fmt.copy }],
    };
  }

  // Linear units
  const uFrom = LINEAR_UNITS[fromRaw];
  const uTo = LINEAR_UNITS[toRaw];
  if (uFrom && uTo && uFrom.group === uTo.group) {
    const out = (amount * uFrom.toBase) / uTo.toBase;
    const fmt = formatNumber(Number(out.toPrecision(8)));
    return {
      kind: "unit",
      expression: `${amount} ${uFrom.label} → ${uTo.label}`,
      result: `${fmt.display} ${uTo.label}`,
      copyValue: `${fmt.copy} ${uTo.label}`,
      detail: `${uFrom.group[0]!.toUpperCase()}${uFrom.group.slice(1)} conversion`,
      alternates: [{ label: "Number only", value: fmt.copy }],
    };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Color Code Inspector & Converter (#HEX, rgb(), hsl())                      */
/* -------------------------------------------------------------------------- */

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => clampByte(v).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;
  if (sn === 0) {
    const v = clampByte(ln * 255);
    return { r: v, g: v, b: v };
  }
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return {
    r: clampByte(hue(hn + 1 / 3) * 255),
    g: clampByte(hue(hn) * 255),
    b: clampByte(hue(hn - 1 / 3) * 255),
  };
}

export function evaluateColor(raw: string): AnswerCard | null {
  const trimmed = raw.trim();
  let r: number | null = null;
  let g: number | null = null;
  let b: number | null = null;

  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    const hex = hexMatch[1]!;
    if (hex.length === 3) {
      r = parseInt(hex[0]! + hex[0]!, 16);
      g = parseInt(hex[1]! + hex[1]!, 16);
      b = parseInt(hex[2]! + hex[2]!, 16);
    } else {
      r = parseInt(hex.slice(0, 2), 16);
      g = parseInt(hex.slice(2, 4), 16);
      b = parseInt(hex.slice(4, 6), 16);
    }
  } else {
    const rgbMatch = trimmed.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
    if (rgbMatch) {
      const rr = Number(rgbMatch[1]);
      const gg = Number(rgbMatch[2]);
      const bb = Number(rgbMatch[3]);
      if (rr <= 255 && gg <= 255 && bb <= 255) {
        r = rr;
        g = gg;
        b = bb;
      }
    } else {
      const hslMatch = trimmed.match(/^hsl\(\s*(\d{1,3})\s*,\s*(\d{1,3})%?\s*,\s*(\d{1,3})%?\s*\)$/i);
      if (hslMatch) {
        const rgb = hslToRgb(Number(hslMatch[1]), Number(hslMatch[2]), Number(hslMatch[3]));
        r = rgb.r;
        g = rgb.g;
        b = rgb.b;
      }
    }
  }

  if (r === null || g === null || b === null) return null;
  const hex = rgbToHex(r, g, b);
  const rgbStr = `rgb(${r}, ${g}, ${b})`;
  const hsl = rgbToHsl(r, g, b);
  const hslStr = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;
  return {
    kind: "color",
    expression: trimmed,
    result: hex,
    copyValue: hex,
    detail: `${rgbStr}  ·  ${hslStr}`,
    swatch: hex,
    alternates: [
      { label: "Copy HEX", value: hex },
      { label: "Copy RGB", value: rgbStr },
      { label: "Copy HSL", value: hslStr },
    ],
  };
}

/** Resolve any inline answer (color, unit/base conversion, or math) for a root query. */
export function evaluateAnswer(raw: string): AnswerCard | null {
  return evaluateColor(raw) ?? evaluateConversion(raw) ?? evaluateMath(raw);
}

/* -------------------------------------------------------------------------- */
/* Dynamic Snippet Expansion                                                  */
/* -------------------------------------------------------------------------- */

export function expandSnippet(content: string, now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const iso = now.toISOString();
  return content
    .replaceAll("{date}", date)
    .replaceAll("{time}", time)
    .replaceAll("{datetime}", `${date} ${time}`)
    .replaceAll("{iso}", iso)
    .replaceAll("{uuid}", () => {
      const hex = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, "0");
      return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-${((8 + Math.floor(Math.random() * 4)).toString(16))}${hex().slice(1)}-${hex()}${hex()}${hex()}`;
    });
}

export const DEFAULT_SNIPPETS: readonly SnippetEntry[] = [
  { id: "date", name: "Current Date", keyword: "!date", content: "{date}", description: "YYYY-MM-DD" },
  { id: "time", name: "Current Time", keyword: "!time", content: "{time}", description: "HH:MM" },
  { id: "iso", name: "ISO Timestamp", keyword: "!iso", content: "{iso}", description: "UTC ISO-8601 timestamp" },
  { id: "uuid", name: "Random UUID v4", keyword: "!uuid", content: "{uuid}", description: "Generate a random UUID" },
  { id: "shrug", name: "Shrug Kaomoji", keyword: "!shrug", content: "¯\\_(ツ)_/¯", description: "Classic shrug" },
  { id: "lgtm", name: "LGTM Review", keyword: "!lgtm", content: "LGTM! Ship it.", description: "Quick PR approval" },
];

/* -------------------------------------------------------------------------- */
/* Curated Emoji Catalog                                                      */
/* -------------------------------------------------------------------------- */

export const EMOJIS: readonly EmojiEntry[] = [
  // Smileys & Emotion
  { char: "😀", name: "Grinning Face", category: "Smileys", keywords: ["smile", "happy", "joy", "grin"] },
  { char: "😂", name: "Face with Tears of Joy", category: "Smileys", keywords: ["laugh", "lol", "funny", "haha"] },
  { char: "🥹", name: "Face Holding Back Tears", category: "Smileys", keywords: ["aww", "touched", "emotional"] },
  { char: "😊", name: "Smiling Face with Smiling Eyes", category: "Smileys", keywords: ["blush", "happy", "warm"] },
  { char: "😍", name: "Heart Eyes", category: "Smileys", keywords: ["love", "crush", "adore"] },
  { char: "🤩", name: "Star-Struck", category: "Smileys", keywords: ["wow", "amazing", "excited"] },
  { char: "😎", name: "Smiling Face with Sunglasses", category: "Smileys", keywords: ["cool", "chill", "shades"] },
  { char: "🤔", name: "Thinking Face", category: "Smileys", keywords: ["think", "hmm", "wonder", "question"] },
  { char: "🫡", name: "Saluting Face", category: "Smileys", keywords: ["salute", "yes", "sir", "respect"] },
  { char: "🫠", name: "Melting Face", category: "Smileys", keywords: ["melt", "hot", "embarrassed"] },
  { char: "😮", name: "Face with Open Mouth", category: "Smileys", keywords: ["surprised", "wow", "whoa"] },
  { char: "🤯", name: "Exploding Head", category: "Smileys", keywords: ["mindblown", "shocked", "crazy"] },
  { char: "😅", name: "Grinning Face with Sweat", category: "Smileys", keywords: ["phew", "nervous", "relief"] },
  { char: "🙃", name: "Upside-Down Face", category: "Smileys", keywords: ["sarcasm", "silly", "irony"] },
  { char: "😉", name: "Winking Face", category: "Smileys", keywords: ["wink", "flirt", "joke"] },
  { char: "😌", name: "Relieved Face", category: "Smileys", keywords: ["calm", "peace", "zen"] },
  { char: "😴", name: "Sleeping Face", category: "Smileys", keywords: ["sleep", "tired", "zzz"] },
  { char: "😭", name: "Loudly Crying Face", category: "Smileys", keywords: ["cry", "sad", "sobbing"] },
  { char: "😤", name: "Face with Steam from Nose", category: "Smileys", keywords: ["angry", "frustrated", "triumph"] },
  { char: "🥳", name: "Partying Face", category: "Smileys", keywords: ["party", "celebrate", "birthday"] },
  { char: "🤓", name: "Nerd Face", category: "Smileys", keywords: ["nerd", "geek", "glasses", "smart"] },
  { char: "💀", name: "Skull", category: "Smileys", keywords: ["dead", "lol", "skeleton"] },
  { char: "👻", name: "Ghost", category: "Smileys", keywords: ["spooky", "halloween", "boo"] },
  { char: "🤖", name: "Robot", category: "Smileys", keywords: ["bot", "ai", "automation"] },
  { char: "👾", name: "Alien Monster", category: "Smileys", keywords: ["game", "retro", "arcade"] },

  // Gestures & People
  { char: "👍", name: "Thumbs Up", category: "Gestures", keywords: ["yes", "ok", "good", "approve", "like", "+1"] },
  { char: "👎", name: "Thumbs Down", category: "Gestures", keywords: ["no", "bad", "dislike", "-1"] },
  { char: "👏", name: "Clapping Hands", category: "Gestures", keywords: ["clap", "bravo", "applause"] },
  { char: "🙌", name: "Raising Hands", category: "Gestures", keywords: ["hooray", "celebrate", "praise"] },
  { char: "🙏", name: "Folded Hands", category: "Gestures", keywords: ["please", "thanks", "pray", "grateful"] },
  { char: "🤝", name: "Handshake", category: "Gestures", keywords: ["deal", "agree", "partner"] },
  { char: "👋", name: "Waving Hand", category: "Gestures", keywords: ["hello", "hi", "bye", "wave"] },
  { char: "✌️", name: "Victory Hand", category: "Gestures", keywords: ["peace", "v", "win"] },
  { char: "🤞", name: "Crossed Fingers", category: "Gestures", keywords: ["luck", "hope", "wish"] },
  { char: "👌", name: "OK Hand", category: "Gestures", keywords: ["ok", "perfect", "nice"] },
  { char: "💪", name: "Flexed Biceps", category: "Gestures", keywords: ["strong", "power", "muscle"] },
  { char: "👀", name: "Eyes", category: "Gestures", keywords: ["look", "watch", "review", "see"] },
  { char: "🧠", name: "Brain", category: "Gestures", keywords: ["smart", "think", "idea", "ai"] },
  { char: "🫶", name: "Heart Hands", category: "Gestures", keywords: ["love", "care", "support"] },

  // Symbols & Status
  { char: "🔥", name: "Fire", category: "Symbols", keywords: ["hot", "lit", "flame", "trending"] },
  { char: "✨", name: "Sparkles", category: "Symbols", keywords: ["magic", "shiny", "clean", "new", "ai"] },
  { char: "⚡", name: "High Voltage", category: "Symbols", keywords: ["fast", "lightning", "zap", "power", "bolt"] },
  { char: "🚀", name: "Rocket", category: "Symbols", keywords: ["launch", "ship", "deploy", "fast", "space"] },
  { char: "🎉", name: "Party Popper", category: "Symbols", keywords: ["tada", "celebrate", "congrats", "release"] },
  { char: "💯", name: "Hundred Points", category: "Symbols", keywords: ["100", "perfect", "agree"] },
  { char: "❤️", name: "Red Heart", category: "Symbols", keywords: ["love", "like", "heart"] },
  { char: "🧡", name: "Orange Heart", category: "Symbols", keywords: ["love", "heart", "orange"] },
  { char: "💛", name: "Yellow Heart", category: "Symbols", keywords: ["love", "heart", "gold"] },
  { char: "💚", name: "Green Heart", category: "Symbols", keywords: ["love", "heart", "green"] },
  { char: "💙", name: "Blue Heart", category: "Symbols", keywords: ["love", "heart", "blue"] },
  { char: "💜", name: "Purple Heart", category: "Symbols", keywords: ["love", "heart", "purple"] },
  { char: "✅", name: "Check Mark Button", category: "Symbols", keywords: ["done", "yes", "complete", "pass", "ok"] },
  { char: "❌", name: "Cross Mark", category: "Symbols", keywords: ["no", "fail", "error", "wrong", "close"] },
  { char: "⚠️", name: "Warning", category: "Symbols", keywords: ["alert", "caution", "danger", "warn"] },
  { char: "🚧", name: "Construction", category: "Symbols", keywords: ["wip", "work", "building"] },
  { char: "💡", name: "Light Bulb", category: "Symbols", keywords: ["idea", "tip", "bright", "hint"] },
  { char: "🎯", name: "Bullseye", category: "Symbols", keywords: ["target", "goal", "focus", "hit"] },
  { char: "🏆", name: "Trophy", category: "Symbols", keywords: ["win", "award", "champion", "first"] },
  { char: "⭐", name: "Star", category: "Symbols", keywords: ["favorite", "rating", "highlight"] },
  { char: "🌟", name: "Glowing Star", category: "Symbols", keywords: ["shine", "featured", "star"] },
  { char: "🔔", name: "Bell", category: "Symbols", keywords: ["notify", "alert", "notification"] },
  { char: "🔕", name: "Bell with Slash", category: "Symbols", keywords: ["mute", "dnd", "quiet"] },
  { char: "📌", name: "Pushpin", category: "Symbols", keywords: ["pin", "sticky", "bookmark"] },
  { char: "🏷️", name: "Label", category: "Symbols", keywords: ["tag", "version", "release"] },
  { char: "🔗", name: "Link", category: "Symbols", keywords: ["url", "chain", "connect"] },
  { char: "🔒", name: "Locked", category: "Symbols", keywords: ["security", "private", "lock"] },
  { char: "🔓", name: "Unlocked", category: "Symbols", keywords: ["open", "unlock"] },
  { char: "🔑", name: "Key", category: "Symbols", keywords: ["password", "auth", "secret", "token"] },
  { char: "♾️", name: "Infinity", category: "Symbols", keywords: ["loop", "forever", "endless"] },

  // Dev & Tech
  { char: "💻", name: "Laptop", category: "Tech", keywords: ["code", "computer", "dev", "work"] },
  { char: "🖥️", name: "Desktop Computer", category: "Tech", keywords: ["monitor", "screen", "pc"] },
  { char: "⌨️", name: "Keyboard", category: "Tech", keywords: ["type", "shortcut", "keystroke"] },
  { char: "🖱️", name: "Computer Mouse", category: "Tech", keywords: ["click", "pointer"] },
  { char: "📱", name: "Mobile Phone", category: "Tech", keywords: ["phone", "mobile", "app"] },
  { char: "🐛", name: "Bug", category: "Tech", keywords: ["issue", "debug", "fix", "error"] },
  { char: "🧪", name: "Test Tube", category: "Tech", keywords: ["test", "experiment", "lab", "qa"] },
  { char: "🔧", name: "Wrench", category: "Tech", keywords: ["fix", "tool", "config", "repair"] },
  { char: "⚙️", name: "Gear", category: "Tech", keywords: ["settings", "config", "preferences", "system"] },
  { char: "📦", name: "Package", category: "Tech", keywords: ["build", "bundle", "npm", "release", "box"] },
  { char: "📁", name: "File Folder", category: "Tech", keywords: ["dir", "directory", "files"] },
  { char: "📄", name: "Page Facing Up", category: "Tech", keywords: ["file", "doc", "document"] },
  { char: "📝", name: "Memo", category: "Tech", keywords: ["note", "write", "docs", "edit"] },
  { char: "📋", name: "Clipboard", category: "Tech", keywords: ["copy", "paste", "history"] },
  { char: "🔍", name: "Magnifying Glass", category: "Tech", keywords: ["search", "find", "lookup"] },
  { char: "📊", name: "Bar Chart", category: "Tech", keywords: ["stats", "metrics", "analytics", "data"] },
  { char: "📈", name: "Chart Increasing", category: "Tech", keywords: ["growth", "up", "stonks", "perf"] },
  { char: "📉", name: "Chart Decreasing", category: "Tech", keywords: ["down", "drop", "regression"] },
  { char: "🎨", name: "Artist Palette", category: "Tech", keywords: ["design", "ui", "color", "art", "style"] },
  { char: "📷", name: "Camera", category: "Tech", keywords: ["photo", "screenshot", "capture"] },
  { char: "🎥", name: "Movie Camera", category: "Tech", keywords: ["video", "record", "screencast"] },
  { char: "🎵", name: "Musical Note", category: "Tech", keywords: ["music", "audio", "song", "media"] },
  { char: "🔊", name: "Speaker High Volume", category: "Tech", keywords: ["volume", "sound", "loud"] },
  { char: "🔇", name: "Muted Speaker", category: "Tech", keywords: ["mute", "silent", "quiet"] },
  { char: "🌐", name: "Globe with Meridians", category: "Tech", keywords: ["web", "internet", "browser", "world"] },
  { char: "☁️", name: "Cloud", category: "Tech", keywords: ["cloud", "weather", "server", "sync"] },
  { char: "⏱️", name: "Stopwatch", category: "Tech", keywords: ["timer", "speed", "benchmark", "time"] },
  { char: "📅", name: "Calendar", category: "Tech", keywords: ["date", "schedule", "event"] },
  { char: "🗑️", name: "Wastebasket", category: "Tech", keywords: ["trash", "delete", "remove", "clean"] },

  // Arrows & Math
  { char: "→", name: "Rightwards Arrow", category: "Arrows", keywords: ["arrow", "right", "next", "to"] },
  { char: "←", name: "Leftwards Arrow", category: "Arrows", keywords: ["arrow", "left", "back", "prev"] },
  { char: "↑", name: "Upwards Arrow", category: "Arrows", keywords: ["arrow", "up"] },
  { char: "↓", name: "Downwards Arrow", category: "Arrows", keywords: ["arrow", "down"] },
  { char: "↔", name: "Left Right Arrow", category: "Arrows", keywords: ["arrow", "both", "swap"] },
  { char: "⌘", name: "Command Symbol", category: "Arrows", keywords: ["cmd", "super", "meta", "key"] },
  { char: "⌥", name: "Option Symbol", category: "Arrows", keywords: ["alt", "option", "key"] },
  { char: "⇧", name: "Shift Symbol", category: "Arrows", keywords: ["shift", "key"] },
  { char: "↵", name: "Return Symbol", category: "Arrows", keywords: ["enter", "return", "key"] },

  // Food & Nature
  { char: "☕", name: "Hot Beverage", category: "Food", keywords: ["coffee", "tea", "cafe", "break"] },
  { char: "🍕", name: "Pizza", category: "Food", keywords: ["food", "lunch", "dinner"] },
  { char: "🍔", name: "Hamburger", category: "Food", keywords: ["burger", "food"] },
  { char: "🌮", name: "Taco", category: "Food", keywords: ["food", "taco"] },
  { char: "🍰", name: "Shortcake", category: "Food", keywords: ["cake", "dessert", "birthday"] },
  { char: "🍻", name: "Clinking Beer Mugs", category: "Food", keywords: ["cheers", "drink", "beer"] },
  { char: "☀️", name: "Sun", category: "Nature", keywords: ["sunny", "bright", "day", "light"] },
  { char: "🌙", name: "Crescent Moon", category: "Nature", keywords: ["night", "dark", "sleep", "moon"] },
  { char: "🌈", name: "Rainbow", category: "Nature", keywords: ["color", "pride", "sky"] },
  { char: "🌱", name: "Seedling", category: "Nature", keywords: ["grow", "plant", "new", "fresh"] },
  { char: "🌿", name: "Herb", category: "Nature", keywords: ["leaf", "green", "nature"] },
  { char: "🌊", name: "Water Wave", category: "Nature", keywords: ["ocean", "sea", "wave", "flow"] },
];

export function searchEmojis(query: string, limit = 60): EmojiEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return EMOJIS.slice(0, limit);
  const scored: { emoji: EmojiEntry; score: number }[] = [];
  for (const emoji of EMOJIS) {
    const s = fuzzyScore(q, {
      id: emoji.char,
      title: emoji.name,
      category: emoji.category,
      keywords: emoji.keywords,
    });
    if (s >= 0) scored.push({ emoji, score: s });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((hit) => hit.emoji);
}

/* -------------------------------------------------------------------------- */
/* Guide Entries ("Learn Keystroke")                                          */
/* -------------------------------------------------------------------------- */

export interface GuideItem {
  id: string;
  section: string;
  title: string;
  shortcut: string;
  detail: string;
  /** Optional sample query the user can click/Enter to try immediately! */
  tryQuery?: string;
}

export const GUIDE_ITEMS: readonly GuideItem[] = [
  {
    id: "g-apps",
    section: "Navigation",
    title: "Search Apps, Windows & Commands",
    shortcut: "Super+Space",
    detail: "Fuzzy search with acronym support (e.g. 'ds' for Desktop Settings) and verb stripping ('launch brave', 'close slack').",
  },
  {
    id: "g-actions",
    section: "Navigation",
    title: "Open Context Action Panel",
    shortcut: "Ctrl+K",
    detail: "Inspect extra actions for the selected item: new window, copy path, close window, copy RGB/HSL, or open folder.",
  },
  {
    id: "g-paste",
    section: "Navigation",
    title: "Copy vs. Direct Paste",
    shortcut: "Ctrl+Enter",
    detail: "Enter copies answers, emojis, snippets, or clipboard entries. Ctrl+Enter copies, closes, and pastes directly into your app.",
  },
  {
    id: "g-calc",
    section: "Inline Tools",
    title: "Calculator & Percentages",
    shortcut: "15% of 240",
    detail: "Safe math parser supporting +, -, *, /, ^, %, sqrt(), sin(), pi, hex/binary literals, and percentage adjustments.",
    tryQuery: "15% of 240",
  },
  {
    id: "g-units",
    section: "Inline Tools",
    title: "Unit & Base Converter",
    shortcut: "100 km to mi",
    detail: "Convert length, mass, temperature, data sizes, time, speed, and number bases (255 to hex, 72 f to c, 2.5 gb to mb).",
    tryQuery: "100 km to mi",
  },
  {
    id: "g-color",
    section: "Inline Tools",
    title: "Color Inspector & Swatch",
    shortcut: "#E5A50A",
    detail: "Type #HEX, rgb(r,g,b), or hsl(h,s%,l%) for a live swatch and instant HEX/RGB/HSL copying.",
    tryQuery: "#E5A50A",
  },
  {
    id: "g-emoji",
    section: "Prefixes",
    title: "Emoji & Symbol Picker",
    shortcut: ":fire",
    detail: "Prefix with ':' to search emojis and keyboard symbols. Enter copies; Ctrl+Enter pastes right into your active window.",
    tryQuery: ":rocket",
  },
  {
    id: "g-files",
    section: "Prefixes",
    title: "Fast File Search",
    shortcut: "f <name>",
    detail: "Prefix with 'f ', '~/' or '/' to search files under your home directory. Enter opens; Ctrl+Enter copies the path.",
    tryQuery: "f ",
  },
  {
    id: "g-clip",
    section: "Prefixes",
    title: "Clipboard History Search",
    shortcut: "cb <text>",
    detail: "Prefix with 'cb ' or select Clipboard History to filter recent text & image copies.",
    tryQuery: "cb ",
  },
  {
    id: "g-snippets",
    section: "Prefixes",
    title: "Text Snippets & Templates",
    shortcut: "sn <name>",
    detail: "Expand dynamic {date}, {time}, {iso}, {uuid}, or custom templates from ~/.config/smoothium/keystroke-snippets.json.",
    tryQuery: "sn ",
  },
  {
    id: "g-shell",
    section: "Prefixes",
    title: "Run Shell Command",
    shortcut: "> <cmd>",
    detail: "Prefix with '>' to run a shell command directly (Enter runs & notifies output; Ctrl+K to run in terminal).",
    tryQuery: "> uptime",
  },
  {
    id: "g-web",
    section: "Prefixes",
    title: "Web Quicklinks",
    shortcut: "gh / yt / ? ",
    detail: "Jump straight to GitHub (gh ), YouTube (yt ), Google (g ), DuckDuckGo (ddg ), Wikipedia (wiki ), npm (npm ), or default search (? ).",
    tryQuery: "gh smoothium",
  },
];
