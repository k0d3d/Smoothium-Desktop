export type ClipboardTab = "all" | "pinned" | "text" | "images";

export interface TextClipboardItem {
  id: string;
  kind: "text";
  text: string;
  preview: string;
  at: number;
  pinned?: boolean;
}

export interface ImageClipboardItem {
  id: string;
  kind: "image";
  mime: string;
  path: string;
  hash: string;
  width: number;
  height: number;
  bytes: number;
  at: number;
  pinned?: boolean;
}

export type ClipboardItem = TextClipboardItem | ImageClipboardItem;

/** Sort pinned items first, then newest first within each group. */
export function sortClipboardItems(items: readonly ClipboardItem[]): ClipboardItem[] {
  return [...items].sort((a, b) => {
    const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;
    return b.at - a.at;
  });
}

/** Collapse newlines and excessive whitespace for a crisp single-line preview. */
export function textPreview(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 240);
}

/** Read width and height from a PNG IHDR header (returns 0x0 if not a PNG). */
export function pngDimensions(data: Uint8Array): { width: number; height: number } {
  if (data.length < 24) return { width: 0, height: 0 };
  if (
    data[0] !== 0x89 ||
    data[1] !== 0x50 ||
    data[2] !== 0x4e ||
    data[3] !== 0x47 ||
    data[4] !== 0x0d ||
    data[5] !== 0x0a ||
    data[6] !== 0x1a ||
    data[7] !== 0x0a
  ) {
    return { width: 0, height: 0 };
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  return width > 0 && height > 0 && width <= 32768 && height <= 32768
    ? { width, height }
    : { width: 0, height: 0 };
}

function uniqueTextId(items: readonly ClipboardItem[], now: number): string {
  let id = `t:${now}:${items.length}`;
  if (!items.some(i => i.id === id)) return id;
  let seq = 1;
  while (items.some(i => i.id === `${id}:${seq}`)) seq++;
  return `${id}:${seq}`;
}

/** Add or promote a text entry, keeping the list bounded and returning any evicted image paths. */
export function addTextItem(
  items: readonly ClipboardItem[],
  text: string,
  maxItems: number,
  now = Date.now(),
): { items: ClipboardItem[]; evictedPaths: string[] } {
  const preview = textPreview(text);
  if (!preview) return { items: [...items], evictedPaths: [] };
  const existing = items.find((i): i is TextClipboardItem => i.kind === "text" && i.text === text);
  const entry: TextClipboardItem = existing
    ? { ...existing, at: now }
    : { id: uniqueTextId(items, now), kind: "text", text, preview, at: now };
  const merged = [entry, ...items.filter(i => i !== existing)];
  return trimHistory(merged, maxItems);
}

/** Add or promote an image entry by content hash, returning evicted image paths for cleanup. */
export function addImageItem(
  items: readonly ClipboardItem[],
  image: Omit<ImageClipboardItem, "id" | "kind" | "at" | "pinned">,
  maxItems: number,
  now = Date.now(),
): { items: ClipboardItem[]; evictedPaths: string[] } {
  const existing = items.find((i): i is ImageClipboardItem => i.kind === "image" && i.hash === image.hash);
  const entry: ImageClipboardItem = existing
    ? { ...existing, ...image, at: now }
    : { id: `i:${image.hash.slice(0, 12)}`, kind: "image", ...image, at: now };
  const merged = [entry, ...items.filter(i => i !== existing)];
  return trimHistory(merged, maxItems);
}

/**
 * Bound history length while keeping pinned items at the top and never evicting pinned items.
 * Only unpinned items are trimmed to fill the remaining budget up to `maxItems`.
 */
export function trimHistory(
  items: readonly ClipboardItem[],
  maxItems: number,
): { items: ClipboardItem[]; evictedPaths: string[] } {
  const limit = Math.max(1, Math.floor(maxItems));
  const sorted = sortClipboardItems(items);
  const pinned = sorted.filter(i => i.pinned);
  const unpinned = sorted.filter(i => !i.pinned);
  const unpinnedLimit = Math.max(0, limit - pinned.length);
  if (unpinned.length <= unpinnedLimit) return { items: sorted, evictedPaths: [] };
  const kept = [...pinned, ...unpinned.slice(0, unpinnedLimit)];
  const evicted = unpinned.slice(unpinnedLimit);
  const keptPaths = new Set(kept.filter((i): i is ImageClipboardItem => i.kind === "image").map(i => i.path));
  const evictedPaths = evicted
    .filter((i): i is ImageClipboardItem => i.kind === "image" && !keptPaths.has(i.path))
    .map(i => i.path);
  return { items: kept, evictedPaths };
}

/** Toggle pinned state on an entry and re-sort so pinned entries stay at the top. */
export function togglePinItem(items: readonly ClipboardItem[], id: string): ClipboardItem[] {
  const next = items.map(item => {
    if (item.id !== id) return item;
    if (item.pinned) {
      const { pinned: _removed, ...rest } = item;
      return rest as ClipboardItem;
    }
    return { ...item, pinned: true };
  });
  return sortClipboardItems(next);
}

/** Remove all unpinned entries while keeping pinned entries and their cached images intact. */
export function clearUnpinned(
  items: readonly ClipboardItem[],
): { items: ClipboardItem[]; removedPaths: string[] } {
  const kept = items.filter(i => i.pinned);
  const removed = items.filter(i => !i.pinned);
  const keptPaths = new Set(kept.filter((i): i is ImageClipboardItem => i.kind === "image").map(i => i.path));
  const removedPaths = removed
    .filter((i): i is ImageClipboardItem => i.kind === "image" && !keptPaths.has(i.path))
    .map(i => i.path);
  return { items: sortClipboardItems(kept), removedPaths };
}

export function removeItem(
  items: readonly ClipboardItem[],
  id: string,
): { items: ClipboardItem[]; removedPath?: string } {
  const target = items.find(i => i.id === id);
  const next = items.filter(i => i.id !== id);
  const removedPath =
    target?.kind === "image" && !next.some(i => i.kind === "image" && i.path === target.path)
      ? target.path
      : undefined;
  return { items: next, removedPath };
}

export function filterItems(
  items: readonly ClipboardItem[],
  query: string,
  tab: ClipboardTab = "all",
): ClipboardItem[] {
  const q = query.trim().toLowerCase();
  return items.filter(item => {
    if (tab === "pinned" && !item.pinned) return false;
    if (tab === "text" && item.kind !== "text") return false;
    if (tab === "images" && item.kind !== "image") return false;
    if (!q) return true;
    if (item.kind === "text") return item.text.toLowerCase().includes(q);
    const meta = `image ${item.mime} ${item.width}x${item.height} ${item.width}×${item.height}`.toLowerCase();
    return meta.includes(q);
  });
}

/** Serialize clipboard history for on-disk persistence. */
export function serializeHistory(items: readonly ClipboardItem[]): string {
  return JSON.stringify({ version: 1, items }, null, 2);
}

/** Parse persisted clipboard history JSON, validating fields and dropping missing cached images. */
export function parseHistory(
  raw: string,
  fileExists?: (path: string) => boolean,
): ClipboardItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  const list = (parsed as { items?: unknown }).items;
  if (!Array.isArray(list)) return [];

  const valid: ClipboardItem[] = [];
  const seenIds = new Set<string>();
  const seenTexts = new Set<string>();
  const seenHashes = new Set<string>();

  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.id !== "string" || !rec.id || seenIds.has(rec.id)) continue;
    if (typeof rec.at !== "number" || !Number.isFinite(rec.at)) continue;
    const pinned = rec.pinned === true;

    if (rec.kind === "text") {
      if (typeof rec.text !== "string") continue;
      const preview = textPreview(rec.text);
      if (!preview || seenTexts.has(rec.text)) continue;
      seenIds.add(rec.id);
      seenTexts.add(rec.text);
      valid.push(
        pinned
          ? { id: rec.id, kind: "text", text: rec.text, preview, at: rec.at, pinned: true }
          : { id: rec.id, kind: "text", text: rec.text, preview, at: rec.at },
      );
    } else if (rec.kind === "image") {
      if (
        typeof rec.mime !== "string" || !rec.mime ||
        typeof rec.path !== "string" || !rec.path ||
        typeof rec.hash !== "string" || !rec.hash ||
        typeof rec.width !== "number" || !Number.isFinite(rec.width) ||
        typeof rec.height !== "number" || !Number.isFinite(rec.height) ||
        typeof rec.bytes !== "number" || !Number.isFinite(rec.bytes)
      ) {
        continue;
      }
      if (seenHashes.has(rec.hash)) continue;
      if (fileExists && !fileExists(rec.path)) continue;
      seenIds.add(rec.id);
      seenHashes.add(rec.hash);
      valid.push(
        pinned
          ? {
              id: rec.id,
              kind: "image",
              mime: rec.mime,
              path: rec.path,
              hash: rec.hash,
              width: rec.width,
              height: rec.height,
              bytes: rec.bytes,
              at: rec.at,
              pinned: true,
            }
          : {
              id: rec.id,
              kind: "image",
              mime: rec.mime,
              path: rec.path,
              hash: rec.hash,
              width: rec.width,
              height: rec.height,
              bytes: rec.bytes,
              at: rec.at,
            },
      );
    }
  }

  return sortClipboardItems(valid);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function imageLabel(item: Pick<ImageClipboardItem, "mime" | "width" | "height" | "bytes">): string {
  const fmt = item.mime.split("/")[1]?.toUpperCase() || "IMAGE";
  const dims = item.width > 0 && item.height > 0 ? `${item.width}×${item.height}` : fmt;
  return `${dims} · ${formatBytes(item.bytes)}`;
}

const TERMINAL_APP_RE = /(?:^|[._-])(?:foot|kitty|alacritty|ghostty|wezterm|konsole|gnome[.-]terminal|terminal|kgx|console|terminator|tilix|xterm|urxvt|st|zellij|rio|contour|hyper)(?:$|[._-])/i;

/** Whether APP_ID belongs to a terminal emulator that expects Ctrl+Shift+V for paste. */
export function isTerminalApp(appId?: string): boolean {
  return !!appId && TERMINAL_APP_RE.test(appId.trim());
}

/**
 * Evdev key sequence for Smoothium's `ydotool` input helper:
 * - Standard GUI apps: Ctrl+V (`KEY_LEFTCTRL=29`, `KEY_V=47`)
 * - Terminal emulators: Ctrl+Shift+V (`KEY_LEFTSHIFT=42`)
 */
export function pasteKeyArgs(appId?: string): string[] {
  return isTerminalApp(appId)
    ? ["key", "29:1", "42:1", "47:1", "47:0", "42:0", "29:0"]
    : ["key", "29:1", "47:1", "47:0", "29:0"];
}
