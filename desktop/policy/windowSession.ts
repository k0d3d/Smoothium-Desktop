import type { Rectangle } from "smoothium";
import type { ApplicationInfo } from "../system/applications.js";
import type { RestoreSpec, WindowSnapshot } from "../shell/Plugins.js";

export interface SavedDock {
  zoneId: string;
  layer: "desktop" | "ontop";
  opacity?: number;
}

export interface SavedGeometry {
  key: string;
  appId: string;
  desktopId?: string;
  name: string;
  output: string;
  workspaceIndex: number;
  box: Rectangle;
  tiled: boolean;
  pinned?: 0 | 1;
  maximized: boolean;
  fullscreen: boolean;
  dock?: SavedDock;
  updatedAt: number;
}

export interface SavedSessionWindow {
  key: string;
  appId: string;
  desktopId?: string;
  name: string;
  title: string;
  output: string;
  workspaceIndex: number;
  box: Rectangle;
  tiled: boolean;
  pinned?: 0 | 1;
  maximized: boolean;
  fullscreen: boolean;
  dock?: SavedDock;
  stackIndex: number;
}

export interface WindowSessionStore {
  version: 1;
  savedAt: number;
  geometries: Record<string, SavedGeometry>;
  snapshot: SavedSessionWindow[];
  excluded: string[];
}

export interface PendingRestore {
  entry: SavedSessionWindow;
  expiresAt: number;
}

export interface RelaunchPlan {
  launches: { key: string; desktopId: string; name: string; workspaceIndex: number }[];
  queue: SavedSessionWindow[];
}

export interface ResolvedApp {
  key: string;
  desktopId?: string;
  name: string;
  icon: string;
}

export const MAX_GEOMETRIES = 128;

export function emptyStore(): WindowSessionStore {
  return { version: 1, savedAt: 0, geometries: {}, snapshot: [], excluded: [] };
}

function normalizeId(value: string): string {
  return value.trim().toLowerCase().replace(/\.desktop$/, "");
}

/** Resolve a Wayland appId to an installed .desktop application and canonical key. */
export function resolveApp(appId: string, apps: readonly ApplicationInfo[]): ResolvedApp {
  const raw = appId.trim();
  const norm = normalizeId(raw);
  if (!norm) return { key: "", name: "", icon: "" };

  let match = apps.find(app => normalizeId(app.id) === norm);
  if (!match) {
    match = apps.find(app => app.wmClass && normalizeId(app.wmClass) === norm);
  }
  if (!match) {
    const tail = norm.split(".").pop() ?? norm;
    const candidates = apps.filter(app => {
      const idTail = normalizeId(app.id).split(".").pop();
      const wmTail = app.wmClass ? normalizeId(app.wmClass).split(".").pop() : "";
      return idTail === tail || (wmTail !== "" && wmTail === tail);
    });
    if (candidates.length === 1) match = candidates[0];
  }
  if (match) {
    return {
      key: normalizeId(match.id),
      desktopId: match.id,
      name: match.name,
      icon: match.icon,
    };
  }
  const fallbackName = raw.includes(".") ? (raw.split(".").pop() || raw) : raw;
  return { key: norm, name: fallbackName, icon: "" };
}

const IGNORED_APP_RE = /(?:xdg-desktop-portal|file[-_.]?chooser|polkit|pinentry|zenity|kdialog|ssh-askpass)/i;
const DIALOG_TITLE_RE = /\b(?:save\s+(?:file|as|changes)|open\s+file|choose\s+(?:file|folder|directory)|select\s+(?:file|folder|directory)|confirm(?:ation)?|unsaved\s+changes|exit\s+confirmation|quit\s+\w+\??|are\s+you\s+sure)\b/i;

function isAuxiliaryOrDialog(w: {
  width?: number;
  height?: number;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  appId?: string;
  title?: string;
}): boolean {
  const minW = w.minWidth || 0;
  const maxW = w.maxWidth || 0;
  const minH = w.minHeight || 0;
  const maxH = w.maxHeight || 0;
  const width = w.width || 0;
  const height = w.height || 0;
  if ((minW > 0 && maxW > 0 && minW === maxW) || (minH > 0 && maxH > 0 && minH === maxH)) return true;
  if ((maxW > 0 && maxW <= 760) || (maxH > 0 && maxH <= 560)) return true;
  if (w.appId && IGNORED_APP_RE.test(w.appId)) return true;
  if (width >= 320 && height > 0 && height <= 140 && width / height >= 2.8) return true;
  if (w.title && DIALOG_TITLE_RE.test(w.title)) return true;
  return false;
}

export function isTrackableWindow(
  w: Pick<WindowSnapshot, "parent" | "appId" | "box"> &
    Partial<Pick<WindowSnapshot, "width" | "height" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight" | "title">>,
): boolean {
  if (w.parent !== null) return false;
  if (!w.appId || !w.appId.trim()) return false;
  if (!Number.isFinite(w.box.width) || !Number.isFinite(w.box.height)) return false;
  if (w.box.width < 32 || w.box.height < 32) return false;
  // Never persist or restore dialogs, file choosers, confirmation prompts, or floating HUD bars.
  if (
    isAuxiliaryOrDialog({
      width: w.width || w.box.width,
      height: w.height || w.box.height,
      minWidth: w.minWidth,
      minHeight: w.minHeight,
      maxWidth: w.maxWidth,
      maxHeight: w.maxHeight,
      appId: w.appId,
      title: w.title,
    })
  ) {
    return false;
  }
  return true;
}

function cleanBox(box: { x: number; y: number; width?: number; height?: number }, fallback: Rectangle): Rectangle {
  return {
    x: Math.round(Number.isFinite(box.x) ? box.x : fallback.x),
    y: Math.round(Number.isFinite(box.y) ? box.y : fallback.y),
    width: Math.max(64, Math.round(box.width && Number.isFinite(box.width) ? box.width : fallback.width)),
    height: Math.max(48, Math.round(box.height && Number.isFinite(box.height) ? box.height : fallback.height)),
  };
}

export function captureWindow(
  w: WindowSnapshot,
  apps: readonly ApplicationInfo[],
  stackIndex: number,
  previous?: SavedGeometry,
): SavedSessionWindow | null {
  if (!isTrackableWindow(w)) return null;
  const resolved = resolveApp(w.appId, apps);
  if (!resolved.key) return null;
  // When docked, tiled, maximized, fullscreen, or temporarily rescued onto another
  // monitor while its home output is disconnected, preserve the remembered home/floating
  // box and tiled state so monitor hotplugs never clobber saved geometry.
  const rescued = Boolean(w.home && w.monitor && w.home !== w.monitor);
  const sameHomePrev = rescued && previous && previous.output === w.home ? previous : undefined;
  const floatingSource = (rescued || w.dock || w.tiled || w.maximized || w.fullscreen)
    ? (w.restoreBox ?? previous?.box ?? w.box)
    : (w.restoreBox ?? w.box);
  const box = cleanBox(floatingSource, w.box);
  const desktopId = resolved.desktopId ?? previous?.desktopId;
  const tiled = sameHomePrev && !w.dock ? (w.tiled || sameHomePrev.tiled) : !!w.tiled;
  const pinned = w.pinned === 0 || w.pinned === 1
    ? w.pinned
    : (sameHomePrev && tiled ? sameHomePrev.pinned : undefined);
  return {
    key: resolved.key,
    appId: w.appId.trim(),
    ...(desktopId ? { desktopId } : {}),
    name: resolved.name || previous?.name || w.title || w.appId.trim(),
    title: w.title || "",
    output: w.home || w.monitor || "",
    workspaceIndex: Math.max(0, Math.floor(w.workspaceIndex)),
    box,
    tiled,
    ...(pinned === 0 || pinned === 1 ? { pinned } : {}),
    maximized: !!w.maximized,
    fullscreen: !!w.fullscreen,
    ...(w.dock ? {
      dock: {
        zoneId: w.dock.zoneId,
        layer: w.dock.layer,
        ...(typeof w.dock.opacity === "number" && w.dock.opacity < 1 ? { opacity: w.dock.opacity } : {}),
      },
    } : {}),
    stackIndex,
  };
}

/** Merge live windows into remembered geometries and optionally update the session snapshot. */
export function updateSession(
  store: WindowSessionStore,
  clients: readonly WindowSnapshot[],
  stack: readonly number[],
  apps: readonly ApplicationInfo[],
  opts: { saveGeometry?: boolean; saveSnapshot?: boolean; now?: number } = {},
): WindowSessionStore {
  const now = opts.now ?? Date.now();
  const saveGeometry = opts.saveGeometry !== false;
  const saveSnapshot = opts.saveSnapshot !== false;
  const rank = new Map(stack.map((id, i) => [id, i]));
  const geometries: Record<string, SavedGeometry> = { ...store.geometries };
  const captured: SavedSessionWindow[] = [];

  for (const client of clients) {
    const prevKey = resolveApp(client.appId, apps).key;
    const item = captureWindow(client, apps, rank.get(client.id) ?? 0, prevKey ? geometries[prevKey] : undefined);
    if (!item) continue;
    captured.push(item);
    if (saveGeometry) {
      geometries[item.key] = {
        key: item.key,
        appId: item.appId,
        ...(item.desktopId ? { desktopId: item.desktopId } : {}),
        name: item.name,
        output: item.output,
        workspaceIndex: item.workspaceIndex,
        box: item.box,
        tiled: item.tiled,
        ...(item.pinned !== undefined ? { pinned: item.pinned } : {}),
        maximized: item.maximized,
        fullscreen: item.fullscreen,
        ...(item.dock ? { dock: item.dock } : {}),
        updatedAt: now,
      };
    }
  }

  // Bound geometry table size by most recently updated entries.
  const entries = Object.values(geometries);
  if (entries.length > MAX_GEOMETRIES) {
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    for (const stale of entries.slice(MAX_GEOMETRIES)) delete geometries[stale.key];
  }

  captured.sort((a, b) => a.workspaceIndex - b.workspaceIndex || a.stackIndex - b.stackIndex);
  // Never overwrite a non-empty snapshot with 0 windows during auto-save (protects logout shutdown).
  const nextSnapshot = saveSnapshot && captured.length > 0 ? captured : store.snapshot;
  const savedAt = (saveSnapshot && captured.length > 0) || (saveGeometry && captured.length > 0)
    ? now
    : store.savedAt;

  return {
    version: 1,
    savedAt,
    geometries,
    snapshot: nextSnapshot,
    excluded: [...store.excluded],
  };
}

export function toggleExcluded(store: WindowSessionStore, key: string): WindowSessionStore {
  const norm = normalizeId(key);
  if (!norm) return store;
  const set = new Set(store.excluded);
  if (set.has(norm)) set.delete(norm);
  else set.add(norm);
  return { ...store, excluded: [...set].sort() };
}

/** Build the deduplicated launch list and per-window restore queue for a session relaunch. */
export function planRelaunch(
  store: WindowSessionStore,
  runningClients: readonly WindowSnapshot[],
  apps: readonly ApplicationInfo[],
): RelaunchPlan {
  const excluded = new Set(store.excluded.map(normalizeId));
  const runningKeys = new Set<string>();
  for (const w of runningClients) {
    if (!isTrackableWindow(w)) continue;
    const key = resolveApp(w.appId, apps).key;
    if (key) runningKeys.add(key);
  }

  const appById = new Map(apps.map(a => [a.id, a]));
  const launchedDesktopIds = new Set<string>();
  const launches: RelaunchPlan["launches"] = [];
  const queue: SavedSessionWindow[] = [];

  const ordered = [...store.snapshot].sort(
    (a, b) => a.workspaceIndex - b.workspaceIndex || a.stackIndex - b.stackIndex,
  );

  for (const item of ordered) {
    if (excluded.has(normalizeId(item.key))) continue;
    if (runningKeys.has(item.key)) continue;

    let desktopId = item.desktopId && appById.has(item.desktopId) ? item.desktopId : undefined;
    if (!desktopId) {
      desktopId = resolveApp(item.appId, apps).desktopId;
    }
    if (!desktopId) continue;

    queue.push({ ...item, desktopId });
    if (!launchedDesktopIds.has(desktopId)) {
      launchedDesktopIds.add(desktopId);
      launches.push({
        key: item.key,
        desktopId,
        name: appById.get(desktopId)?.name ?? item.name,
        workspaceIndex: item.workspaceIndex,
      });
    }
  }

  return { launches, queue };
}

export function toRestoreSpec(
  saved: Pick<SavedGeometry, "output" | "workspaceIndex" | "box" | "tiled" | "pinned" | "maximized" | "fullscreen" | "dock">,
  opts: { includeMonitor: boolean; includeWorkspace: boolean },
): RestoreSpec {
  return {
    ...(opts.includeWorkspace ? { workspaceIndex: saved.workspaceIndex } : {}),
    ...(opts.includeMonitor && saved.output ? { output: saved.output } : {}),
    box: saved.box,
    tiled: saved.tiled,
    ...(saved.pinned !== undefined ? { pinned: saved.pinned } : {}),
    maximized: saved.maximized,
    fullscreen: saved.fullscreen,
    ...(saved.dock ? { dock: saved.dock } : {}),
  };
}

/** Match a newly opened top-level window against the pending relaunch queue or remembered geometries. */
export function matchRestore(
  w: WindowSnapshot,
  apps: readonly ApplicationInfo[],
  queue: readonly PendingRestore[],
  geometries: Readonly<Record<string, SavedGeometry>>,
  opts: {
    now?: number;
    rememberGeometry: boolean;
    rememberMonitor: boolean;
    rememberWorkspace: boolean;
    existingClients?: readonly WindowSnapshot[];
  },
): { spec: RestoreSpec; consumedIndex?: number; source: "session" | "geometry" } | null {
  if (!isTrackableWindow(w)) return null;
  const now = opts.now ?? Date.now();
  const key = resolveApp(w.appId, apps).key;
  if (!key) return null;

  // Prefer an exact-title pending session slot, then FIFO for the same app key.
  let slotIdx = -1;
  if (w.title) {
    slotIdx = queue.findIndex(p => p.expiresAt > now && p.entry.key === key && p.entry.title === w.title);
  }
  if (slotIdx < 0) {
    slotIdx = queue.findIndex(p => p.expiresAt > now && p.entry.key === key);
  }
  if (slotIdx >= 0) {
    const entry = queue[slotIdx].entry;
    return {
      spec: toRestoreSpec(entry, { includeMonitor: true, includeWorkspace: true }),
      consumedIndex: slotIdx,
      source: "session",
    };
  }

  if (!opts.rememberGeometry) return null;
  const remembered = geometries[key];
  if (!remembered) return null;

  // If the app already has another open top-level window, a newly spawned window
  // with noticeably smaller natural dimensions is usually a dialog, confirmation
  // prompt, or auxiliary tool window — do not blow it up to the main window's
  // maximized/fullscreen size.
  const hasSibling = (opts.existingClients ?? []).some(
    other => other.id !== w.id && other.parent === null && resolveApp(other.appId, apps).key === key,
  );
  if (hasSibling && w.width > 0 && w.height > 0) {
    const savedW = remembered.box.width;
    const savedH = remembered.box.height;
    if (w.width < savedW * 0.72 || w.height < savedH * 0.72) {
      return null;
    }
  }

  // Never maximize or stretch a compact prompt/HUD or a window past its own max bounds.
  if (
    (remembered.maximized || remembered.fullscreen) &&
    w.width > 0 &&
    w.height > 0 &&
    w.width <= 560 &&
    w.height <= 360
  ) {
    return null;
  }
  const bounded =
    (w.maxWidth > 0 && w.maxWidth < remembered.box.width) ||
    (w.maxHeight > 0 && w.maxHeight < remembered.box.height);
  if (bounded) return null;

  return {
    spec: toRestoreSpec(remembered, {
      includeMonitor: opts.rememberMonitor,
      includeWorkspace: opts.rememberWorkspace,
    }),
    source: "geometry",
  };
}

function validBox(raw: unknown): Rectangle | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.x !== "number" || typeof b.y !== "number" || typeof b.width !== "number" || typeof b.height !== "number") {
    return null;
  }
  if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.width) || !Number.isFinite(b.height)) {
    return null;
  }
  if (b.width < 32 || b.height < 32) return null;
  return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
}

function validDock(raw: unknown): SavedDock | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const d = raw as Record<string, unknown>;
  const zoneId = typeof d.zoneId === "string" ? d.zoneId.trim() : "";
  const layer = d.layer === "desktop" || d.layer === "ontop" ? d.layer : null;
  if (!zoneId || !layer) return undefined;
  const opacity = typeof d.opacity === "number" && Number.isFinite(d.opacity) && d.opacity < 1
    ? Math.round(Math.max(0.25, Math.min(1, d.opacity)) * 100) / 100
    : undefined;
  return { zoneId, layer, ...(opacity !== undefined ? { opacity } : {}) };
}

/** Parse and sanitize persisted store JSON safely. */
export function parseStore(text: string): WindowSessionStore {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return emptyStore();
    const geometries: Record<string, SavedGeometry> = {};
    if (parsed.geometries && typeof parsed.geometries === "object") {
      for (const [k, v] of Object.entries(parsed.geometries as Record<string, unknown>)) {
        if (!v || typeof v !== "object") continue;
        const g = v as Record<string, unknown>;
        const box = validBox(g.box);
        if (!box || typeof g.appId !== "string" || !g.appId) continue;
        const key = normalizeId(typeof g.key === "string" && g.key ? g.key : k);
        if (!key || IGNORED_APP_RE.test(key) || IGNORED_APP_RE.test(g.appId)) continue;
        geometries[key] = {
          key,
          appId: g.appId,
          ...(typeof g.desktopId === "string" && g.desktopId ? { desktopId: g.desktopId } : {}),
          name: typeof g.name === "string" && g.name ? g.name : g.appId,
          output: typeof g.output === "string" ? g.output : "",
          workspaceIndex: typeof g.workspaceIndex === "number" && Number.isFinite(g.workspaceIndex)
            ? Math.max(0, Math.floor(g.workspaceIndex)) : 0,
          box,
          tiled: !!g.tiled,
          ...(g.pinned === 0 || g.pinned === 1 ? { pinned: g.pinned } : {}),
          maximized: !!g.maximized,
          fullscreen: !!g.fullscreen,
          ...(validDock(g.dock) ? { dock: validDock(g.dock) } : {}),
          updatedAt: typeof g.updatedAt === "number" && Number.isFinite(g.updatedAt) ? g.updatedAt : 0,
        };
      }
    }
    const snapshot: SavedSessionWindow[] = [];
    if (Array.isArray(parsed.snapshot)) {
      for (const item of parsed.snapshot) {
        if (!item || typeof item !== "object") continue;
        const s = item as Record<string, unknown>;
        const box = validBox(s.box);
        if (!box || typeof s.appId !== "string" || !s.appId) continue;
        const key = normalizeId(typeof s.key === "string" && s.key ? s.key : s.appId);
        if (!key) continue;
        snapshot.push({
          key,
          appId: s.appId,
          ...(typeof s.desktopId === "string" && s.desktopId ? { desktopId: s.desktopId } : {}),
          name: typeof s.name === "string" && s.name ? s.name : s.appId,
          title: typeof s.title === "string" ? s.title : "",
          output: typeof s.output === "string" ? s.output : "",
          workspaceIndex: typeof s.workspaceIndex === "number" && Number.isFinite(s.workspaceIndex)
            ? Math.max(0, Math.floor(s.workspaceIndex)) : 0,
          box,
          tiled: !!s.tiled,
          ...(s.pinned === 0 || s.pinned === 1 ? { pinned: s.pinned } : {}),
          maximized: !!s.maximized,
          fullscreen: !!s.fullscreen,
          ...(validDock(s.dock) ? { dock: validDock(s.dock) } : {}),
          stackIndex: typeof s.stackIndex === "number" && Number.isFinite(s.stackIndex) ? s.stackIndex : 0,
        });
      }
    }
    const excluded = Array.isArray(parsed.excluded)
      ? [...new Set(parsed.excluded.filter((v): v is string => typeof v === "string").map(normalizeId).filter(Boolean))]
      : [];
    return {
      version: 1,
      savedAt: typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt) ? parsed.savedAt : 0,
      geometries,
      snapshot,
      excluded,
    };
  } catch {
    return emptyStore();
  }
}

/** Compact mono metadata label for a saved window row. */
export function describePlacement(item: Pick<SavedSessionWindow, "workspaceIndex" | "output" | "box" | "tiled" | "pinned" | "maximized" | "fullscreen" | "dock">): string {
  const parts = item.dock
    ? [item.dock.layer === "desktop" ? "Desktop Dock" : "On-Top Dock"]
    : [`WS ${item.workspaceIndex + 1}`];
  if (item.output) parts.push(item.output);
  if (item.dock) parts.push(item.dock.zoneId);
  else if (item.fullscreen) parts.push("Full");
  else if (item.maximized) parts.push("Max");
  else if (item.pinned === 0) parts.push("Left");
  else if (item.pinned === 1) parts.push("Right");
  else if (item.tiled) parts.push("Tiled");
  else parts.push(`${item.box.width}×${item.box.height}`);
  return parts.join(" · ");
}

/** Group snapshot entries by app key for a clean summary list in the sheet. */
export function summarizeSnapshot(snapshot: readonly SavedSessionWindow[]): {
  key: string;
  name: string;
  desktopId?: string;
  appId: string;
  count: number;
  primary: SavedSessionWindow;
}[] {
  const map = new Map<string, {
    key: string;
    name: string;
    desktopId?: string;
    appId: string;
    count: number;
    primary: SavedSessionWindow;
  }>();
  for (const item of snapshot) {
    const existing = map.get(item.key);
    if (existing) {
      existing.count++;
    } else {
      map.set(item.key, {
        key: item.key,
        name: item.name,
        desktopId: item.desktopId,
        appId: item.appId,
        count: 1,
        primary: item,
      });
    }
  }
  return [...map.values()];
}
