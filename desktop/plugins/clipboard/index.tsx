import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  copyData,
  copyToClipboard,
  Group,
  Image,
  Rect,
  Screen,
  Text,
  useClipboard,
  useFocusedWindow,
  useKeyboardGrab,
  useWindows,
} from "smoothium";
import { FocusScope, Icon, ScrollView } from "smoothium/ui";
import { dockReserve, placement } from "../../settings.js";
import { triggerPaste } from "../../system/paste.js";
import { popupReveal } from "../../ui/motion.js";
import {
  addImageItem,
  addTextItem,
  clearUnpinned,
  filterItems,
  imageLabel,
  parseHistory,
  pngDimensions,
  removeItem,
  serializeHistory,
  togglePinItem,
  trimHistory,
  type ClipboardItem,
  type ClipboardTab,
} from "../../policy/clipboardHistory.js";
import type { DesktopPlugin, OverlayProps, ServiceProps } from "../../shell/Plugins.js";

type SurfaceProps = Pick<OverlayProps, "tokens" | "Action" | "notify" | "form" | "settings"> & {
  invoke: (key: string) => void | Promise<void>;
  size: number;
  close?: () => void;
  setHeight?: (height: number) => void;
};

const exec = promisify(execFile);
const cacheDir = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "smoothium", "clipboard");
const historyPath = join(cacheDir, "history.json");
const pasteIcon = "/usr/share/icons/Adwaita/symbolic/actions/edit-paste-symbolic.svg";
const pinIcon = "/usr/share/icons/Adwaita/symbolic/actions/view-pin-symbolic.svg";
const closeIcon = "/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg";
const searchIcon = "/usr/share/icons/Adwaita/symbolic/actions/system-search-symbolic.svg";
const imageMimes = [
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
] as const;

// Shared reactive clipboard store (text + images) between Service, Overlay, and Panel Sheet.
interface ClipboardStore {
  items: ClipboardItem[];
  lastFocused: { id: number; appId: string } | null;
  clearSdk?: () => void;
  copySdk?: (text: string) => void;
}

const listeners = new Set<() => void>();
const store: ClipboardStore = { items: [], lastFocused: null };
let persistEnabled = true;
let hydrated = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  for (const fn of listeners) fn();
}

function writeHistoryNow() {
  if (!persistEnabled) return;
  try {
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
    const tmp = `${historyPath}.${process.pid}.tmp`;
    writeFileSync(tmp, serializeHistory(store.items), { mode: 0o600 });
    renameSync(tmp, historyPath);
  } catch {
    // Best-effort persistence; never crash clipboard service on disk error.
  }
}

function scheduleSave(immediate = false) {
  if (!persistEnabled) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (immediate) {
    writeHistoryNow();
    return;
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeHistoryNow();
  }, 150);
}

function hydrateFromDisk(maxItems: number) {
  if (hydrated) return;
  hydrated = true;
  if (!existsSync(historyPath)) return;
  try {
    const raw = readFileSync(historyPath, "utf8");
    const parsed = parseHistory(raw, existsSync);
    const { items, evictedPaths } = trimHistory(parsed, maxItems);
    store.items = items;
    for (const p of evictedPaths) safeUnlink(p);
    emit();
  } catch {
    // Ignore unreadable or corrupt persisted history file.
  }
}

function useHistoryItems(): readonly ClipboardItem[] {
  return useSyncExternalStore(
    fn => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => store.items,
  );
}

function safeUnlink(path?: string) {
  if (!path) return;
  try {
    if (existsSync(path)) unlinkSync(path);
  } catch {
    // Ignore already-removed cache files.
  }
}

function pushText(text: string, maxItems: number) {
  const { items, evictedPaths } = addTextItem(store.items, text, maxItems);
  store.items = items;
  for (const p of evictedPaths) safeUnlink(p);
  emit();
  scheduleSave();
}

function pushImage(data: Buffer, mime: string, ext: string, maxItems: number) {
  if (!data.length) return;
  const hash = createHash("sha256").update(data).digest("hex");
  mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
  const filePath = join(cacheDir, `${hash.slice(0, 24)}.${ext}`);
  if (!existsSync(filePath)) {
    writeFileSync(filePath, data, { mode: 0o600 });
  }
  const { width, height } = mime === "image/png" ? pngDimensions(data) : { width: 0, height: 0 };
  const { items, evictedPaths } = addImageItem(
    store.items,
    { mime, path: filePath, hash, width, height, bytes: data.length },
    maxItems,
  );
  store.items = items;
  for (const p of evictedPaths) safeUnlink(p);
  emit();
  scheduleSave();
}

function pinEntry(id: string) {
  store.items = togglePinItem(store.items, id);
  emit();
  scheduleSave(true);
}

function deleteEntry(id: string) {
  const { items, removedPath } = removeItem(store.items, id);
  store.items = items;
  safeUnlink(removedPath);
  emit();
  scheduleSave(true);
}

function clearAll() {
  const { items, removedPaths } = clearUnpinned(store.items);
  for (const p of removedPaths) safeUnlink(p);
  store.items = items;
  store.clearSdk?.();
  emit();
  scheduleSave(true);
}

async function copyEntry(item: ClipboardItem): Promise<void> {
  if (item.kind === "text") {
    if (store.copySdk) store.copySdk(item.text);
    else copyToClipboard(item.text);
    return;
  }
  if (!existsSync(item.path)) return;
  const data = readFileSync(item.path);
  await copyData(item.mime, data);
}

async function copyAndPasteEntry(
  item: ClipboardItem,
  autoPaste: boolean,
  dismiss?: () => void,
): Promise<void> {
  const target = store.lastFocused;
  await copyEntry(item);
  dismiss?.();
  if (autoPaste) triggerPaste(target);
}

function formatClock(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Background service: tracks SDK text history and watches Wayland clipboard for copied images. */
export function ClipboardService({ settings }: ServiceProps) {
  const { history, copy, clear } = useClipboard();
  const focusedId = useFocusedWindow();
  const windows = useWindows();
  const maxItems = Math.max(10, Math.min(200, Number(settings["max-items"] ?? 50)));
  const persistHistory = settings["persist-history"] !== false;
  const captureImages = settings["capture-images"] !== false;
  const maxImageBytes = Math.max(1, Math.min(50, Number(settings["max-image-mb"] ?? 10))) * 1024 * 1024;
  const seenText = useRef<string | undefined>(undefined);
  const maxItemsRef = useRef(maxItems);
  maxItemsRef.current = maxItems;

  // Hydrate persisted history on startup and react to persist-history setting changes.
  useEffect(() => {
    persistEnabled = persistHistory;
    if (!persistHistory) {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      safeUnlink(historyPath);
      return;
    }
    if (!hydrated) {
      hydrateFromDisk(maxItemsRef.current);
    } else if (store.items.length) {
      scheduleSave(true);
    }
  }, [persistHistory]);

  useEffect(() => {
    if (focusedId === null) return;
    const win = windows.find(w => w.id === focusedId);
    if (win) store.lastFocused = { id: win.id, appId: win.appId };
  }, [focusedId, windows]);

  useEffect(() => {
    store.clearSdk = clear;
    store.copySdk = copy;
    return () => {
      if (store.clearSdk === clear) store.clearSdk = undefined;
      if (store.copySdk === copy) store.copySdk = undefined;
    };
  }, [clear, copy]);

  // Keep list trimmed if user lowers max-items in Settings.
  useEffect(() => {
    const { items, evictedPaths } = trimHistory(store.items, maxItems);
    if (items.length !== store.items.length) {
      store.items = items;
      for (const p of evictedPaths) safeUnlink(p);
      emit();
      scheduleSave(true);
    }
  }, [maxItems]);

  // Sync text entries arriving from Smoothium's compositor clipboard stream.
  useEffect(() => {
    if (persistHistory && !hydrated) hydrateFromDisk(maxItemsRef.current);
    if (!history.length) {
      seenText.current = undefined;
      return;
    }
    if (seenText.current === undefined) {
      // Seed initial session text entries oldest-first without clobbering persisted entries.
      for (const text of [...history].reverse()) {
        if (!store.items.some(i => i.kind === "text" && i.text === text)) {
          pushText(text, maxItemsRef.current);
        }
      }
      seenText.current = history[0];
      return;
    }
    const newest = history[0];
    if (newest !== seenText.current) {
      seenText.current = newest;
      pushText(newest, maxItemsRef.current);
    }
  }, [history, persistHistory]);

  // Event-driven Wayland image watcher via wl-paste --watch (0% CPU when idle).
  useEffect(() => {
    if (!captureImages || !process.env.WAYLAND_DISPLAY) return;
    let stopped = false;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    let reading = false;

    async function inspectClipboard() {
      if (stopped || reading) return;
      reading = true;
      try {
        const { stdout } = await exec("/usr/bin/wl-paste", ["--list-types"], { timeout: 1500 });
        if (stopped) return;
        const offered = new Set(stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean));
        const match = imageMimes.find(([mime]) => offered.has(mime));
        if (!match) return;
        const [mime, ext] = match;
        const res = await exec("/usr/bin/wl-paste", ["--no-newline", "--type", mime], {
          encoding: "buffer",
          maxBuffer: maxImageBytes,
          timeout: 3000,
        });
        if (stopped) return;
        const data = res.stdout as unknown as Buffer;
        if (data.length > 0 && data.length <= maxImageBytes) {
          pushImage(data, mime, ext, maxItemsRef.current);
        }
      } catch {
        // Ignore oversized images, transient selections, or missing wl-paste.
      } finally {
        reading = false;
      }
    }

    const child = spawn("/usr/bin/wl-paste", ["--watch", "/usr/bin/printf", "changed\n"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    child.on("error", () => {});
    const lines = createInterface({ input: child.stdout });
    lines.on("line", () => {
      if (stopped) return;
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void inspectClipboard(), 90);
    });

    return () => {
      stopped = true;
      if (debounce) clearTimeout(debounce);
      lines.close();
      child.kill();
    };
  }, [captureImages, maxImageBytes]);

  return null;
}

/** Keyboard-driven Clipboard History overlay (Super+Shift+V), anchored beside the panel. */
export function ClipboardOverlay({ target, blocked, tokens, form, settings, subscribe }: OverlayProps) {
  const { blur, border, color, elevation, glassFill, hairline, radius, type } = tokens;
  const allItems = useHistoryItems();
  const autoPaste = settings["auto-paste"] !== false;
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ClipboardTab>("all");
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (blocked) setOpen(false);
  }, [blocked]);

  useEffect(() => subscribe(key => {
    if (key === "toggle") {
      setOpen(prev => {
        if (!prev) {
          setQuery("");
          setIndex(0);
          setTab("all");
        }
        return !prev;
      });
    }
  }), [subscribe]);

  const list = useMemo(() => filterItems(allItems, query, tab), [allItems, query, tab]);
  const selected = Math.max(0, Math.min(index, list.length - 1));

  function choose(item?: ClipboardItem, copyOnly = false) {
    if (!item) return;
    void copyAndPasteEntry(item, autoPaste && !copyOnly, () => setOpen(false));
  }

  useKeyboardGrab(!open || blocked ? null : ({ key, text, pressed, modifiers }) => {
    if (!pressed) return;
    if (key === "Escape") {
      if (query) {
        setQuery("");
        setIndex(0);
      } else {
        setOpen(false);
      }
      return;
    }
    if (key === "Return" || key === "KP_Enter") return choose(list[selected], modifiers.includes("shift"));
    if (key === "Tab") {
      const order: ClipboardTab[] = ["all", "pinned", "text", "images"];
      setTab(t => order[(order.indexOf(t) + 1) % order.length]!);
      setIndex(0);
      return;
    }
    if ((key === "p" || key === "P") && modifiers.includes("control") && list[selected]) {
      pinEntry(list[selected]!.id);
      return;
    }
    if (key === "Up" || key === "Down") {
      setIndex(Math.max(0, Math.min(list.length - 1, selected + (key === "Up" ? -1 : 1))));
      return;
    }
    if (key === "Delete" && list[selected]) {
      deleteEntry(list[selected]!.id);
      return;
    }
    if (key === "BackSpace") {
      setQuery(Array.from(query).slice(0, -1).join(""));
      setIndex(0);
      return;
    }
    if (text && text >= " " && !modifiers.some(m => m !== "shift")) {
      setQuery(query + text);
      setIndex(0);
    }
  });

  if (!open || blocked || !target) return null;

  const { width, height } = target;
  const w = Math.min(width - 40, 440);
  const innerW = w - 24;
  const headerH = 136; // title + tabs + search bar
  const maxListH = Math.max(140, Math.min(420, height - headerH - 72));

  let cursorY = 0;
  const placed = list.map(item => {
    const rowH = item.kind === "image" ? 68 : 44;
    const y = cursorY;
    cursorY += rowH + 6;
    return { item, y, rowH };
  });
  const contentH = list.length ? Math.max(64, cursorY - 6) : 84;
  const viewportH = Math.min(maxListH, contentH);
  const boxH = headerH + viewportH + 16;

  const edge = placement.edge ?? "right";
  const boxX = edge === "right"
    ? Math.max(12, width - dockReserve - 12 - w)
    : edge === "left"
      ? dockReserve + 12
      : edge === "free"
        ? Math.max(12, width - 16 - w)
        : Math.round((width - w) / 2);
  const boxY = edge === "top"
    ? dockReserve + 12
    : edge === "bottom"
      ? Math.max(16, height - dockReserve - 12 - boxH)
      : Math.max(16, height - boxH - 16);
  const originX = edge === "right" || edge === "free" ? 1 : edge === "left" ? 0 : 0.5;
  const originY = edge === "top" ? 0 : 1;
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;

  const pinnedCount = allItems.filter(i => i.pinned).length;
  const unpinnedCount = allItems.length - pinnedCount;
  const textCount = allItems.filter(i => i.kind === "text").length;
  const imageCount = allItems.filter(i => i.kind === "image").length;
  const tabs: { id: ClipboardTab; label: string }[] = [
    { id: "all", label: `All (${allItems.length})` },
    { id: "pinned", label: `Pinned (${pinnedCount})` },
    { id: "text", label: `Text (${textCount})` },
    { id: "images", label: `Images (${imageCount})` },
  ];
  const tabW = Math.floor((innerW - 18) / 4);

  return (
    <Screen output={target.name}>
      {/* Click outside to dismiss */}
      <Rect width={width} height={height} fill="transparent" onPointerDown={() => setOpen(false)} />
      <FocusScope trap onEscape={() => setOpen(false)}>
        <Rect
          {...popupReveal(originX, originY)}
          x={boxX}
          y={boxY}
          width={w}
          height={boxH}
          radius={radius.panel}
          fill={glassFill}
          blur={blur || undefined}
          border={border}
          shadow={elevation.popup}
          clip
        >
          {/* Header */}
          <Text x={16} y={14} {...type.title} color={color.text} interactive={false}>
            Clipboard History
          </Text>
          <Rect
            x={w - 114}
            y={11}
            width={68}
            height={28}
            radius={radius.control}
            fill={color.surface}
            border={hairline}
            opacity={unpinnedCount ? 1 : 0.4}
            cursor={unpinnedCount ? "pointer" : "default"}
            onPointerDown={() => {
              if (!unpinnedCount) return;
              clearAll();
              setIndex(0);
            }}
          >
            <Text y={6} width={68} align="center" {...type.caption} color={color.textSecondary} interactive={false}>
              Clear
            </Text>
          </Rect>
          <Rect
            x={w - 40}
            y={11}
            width={28}
            height={28}
            radius={radius.control}
            fill={color.surface}
            cursor="pointer"
            onPointerDown={() => setOpen(false)}
          >
            <Icon src={closeIcon} size={13} x={7} y={7} tint={color.textSecondary} interactive={false} />
          </Rect>

          {/* Filter tabs */}
          {tabs.map((t, i) => {
            const active = tab === t.id;
            return (
              <Rect
                key={t.id}
                x={12 + i * (tabW + 6)}
                y={48}
                width={tabW}
                height={28}
                radius={radius.pill}
                fill={active ? color.surfaceHover : color.surface}
                border={active ? { width: 1, color: color.accent } : hairline}
                cursor="pointer"
                onPointerDown={() => {
                  setTab(t.id);
                  setIndex(0);
                }}
              >
                <Text
                  y={6}
                  width={tabW}
                  align="center"
                  {...type.caption}
                  color={active ? color.text : color.textSecondary}
                  interactive={false}
                >
                  {t.label}
                </Text>
              </Rect>
            );
          })}

          {/* Search box */}
          <Rect
            x={12}
            y={86}
            width={innerW}
            height={36}
            radius={radius.control}
            fill={color.surface}
            border={query ? { width: 1, color: color.accent } : hairline}
          >
            <Icon src={searchIcon} size={14} x={12} y={11} tint={query ? color.accent : color.textSecondary} interactive={false} />
            <Text
              x={34}
              y={9}
              width={innerW - 46}
              maxLines={1}
              {...type.body}
              color={query ? color.text : color.textSecondary}
              interactive={false}
            >
              {query || (autoPaste ? "Type to filter · Enter or click to paste" : "Type to filter · Enter to copy")}
            </Text>
          </Rect>

          {/* Scrollable items */}
          <Group x={12} y={headerH} width={innerW} height={viewportH}>
            {!list.length ? (
              <Rect width={innerW} height={80} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
                <Text y={20} width={innerW} align="center" {...type.label} color={color.textSecondary} interactive={false}>
                  {query
                    ? "No matching items"
                    : tab === "pinned"
                      ? "No pinned items"
                      : tab === "images"
                        ? "No copied images yet"
                        : "Clipboard is empty"}
                </Text>
                <Text y={42} width={innerW} align="center" {...type.caption} color={color.textMuted} interactive={false}>
                  {tab === "pinned"
                    ? "Click the pin icon or press Ctrl+P to keep an item"
                    : tab === "images"
                      ? "Copy a screenshot or image to see it here"
                      : "Copied text and images appear here"}
                </Text>
              </Rect>
            ) : (
              <ScrollView width={innerW} height={viewportH} bounces={false} contentStyle={{ height: contentH + 4 }}>
                <Group width={innerW} height={contentH}>
                  {placed.map(({ item, y, rowH }, i) => {
                    const isSelected = i === selected;
                    return (
                      <Rect
                        key={item.id}
                        y={y}
                        width={innerW}
                        height={rowH}
                        radius={radius.control}
                        fill={isSelected ? activeFill : color.surface}
                        border={isSelected ? { width: 1, color: color.accent } : hairline}
                        cursor="pointer"
                        clip
                        onPointerEnter={() => setIndex(i)}
                        onPointerDown={() => choose(item)}
                      >
                        {item.pinned && (
                          <Rect x={0} y={6} width={2} height={rowH - 12} radius={1} fill={color.accent} interactive={false} />
                        )}
                        {item.kind === "image" ? (
                          <>
                            <Rect
                              x={8}
                              y={8}
                              width={76}
                              height={52}
                              radius={radius.micro}
                              fill={color.base}
                              border={hairline}
                              clip
                              interactive={false}
                            >
                              <Image src={item.path} width={76} height={52} fit="cover" interactive={false} />
                            </Rect>
                            <Text x={96} y={14} width={innerW - 166} maxLines={1} {...type.label} color={color.text} interactive={false}>
                              {item.mime.split("/")[1]?.toUpperCase() || "Image"} image
                            </Text>
                            <Text
                              x={96}
                              y={35}
                              width={innerW - 166}
                              maxLines={1}
                              {...type.caption}
                              font={type.mono}
                              color={color.textSecondary}
                              interactive={false}
                            >
                              {imageLabel(item)} · {formatClock(item.at)}
                            </Text>
                          </>
                        ) : (
                          <>
                            <Text x={12} y={13} width={innerW - 114} maxLines={1} {...type.body} color={color.text} interactive={false}>
                              {item.preview}
                            </Text>
                            <Text
                              x={innerW - 102}
                              y={14}
                              width={40}
                              align="end"
                              {...type.micro}
                              font={type.mono}
                              color={color.textMuted}
                              interactive={false}
                            >
                              {formatClock(item.at)}
                            </Text>
                          </>
                        )}
                        <Rect
                          x={innerW - 56}
                          y={Math.round((rowH - 22) / 2)}
                          width={22}
                          height={22}
                          radius={radius.micro}
                          fill={item.pinned ? color.accent + "33" : color.surfaceHover}
                          border={item.pinned ? { width: 1, color: color.accent } : undefined}
                          cursor="pointer"
                          onPointerDown={e => {
                            e.stopPropagation();
                            pinEntry(item.id);
                          }}
                        >
                          <Icon
                            src={pinIcon}
                            size={11}
                            x={5}
                            y={5}
                            tint={item.pinned ? color.accent : color.textSecondary}
                            interactive={false}
                          />
                        </Rect>
                        <Rect
                          x={innerW - 30}
                          y={Math.round((rowH - 22) / 2)}
                          width={22}
                          height={22}
                          radius={radius.micro}
                          fill={color.surfaceHover}
                          cursor="pointer"
                          onPointerDown={e => {
                            e.stopPropagation();
                            deleteEntry(item.id);
                          }}
                        >
                          <Icon src={closeIcon} size={11} x={5} y={5} tint={color.textSecondary} interactive={false} />
                        </Rect>
                      </Rect>
                    );
                  })}
                </Group>
              </ScrollView>
            )}
          </Group>
        </Rect>
      </FocusScope>
    </Screen>
  );
}

/** Panel face: symbolic clipboard icon. */
export function Face({ size, tokens }: SurfaceProps) {
  const glyph = Math.min(tokens.icons.control, Math.max(14, size - 14));
  const at = Math.round((size - glyph) / 2);
  return <Icon src={pasteIcon} size={glyph} x={at} y={at} tint={tokens.color.text} interactive={false} />;
}

/** Compact panel sheet showing recent text & image items + shortcut to full searchable overlay. */
export function ClipboardSheet({ tokens, Action, invoke, settings, close, setHeight }: SurfaceProps) {
  const { color, hairline, radius, space, type } = tokens;
  const items = useHistoryItems();
  const pinnedCount = items.filter(i => i.pinned).length;
  const unpinnedCount = items.length - pinnedCount;
  const autoPaste = settings["auto-paste"] !== false;
  const width = 344;
  const topBtnH = 40;
  const listY = topBtnH + space.sm;

  let cursorY = 0;
  const placed = items.map(item => {
    const rowH = item.kind === "image" ? 64 : 44;
    const y = cursorY;
    cursorY += rowH + 6;
    return { item, y, rowH };
  });
  const listContentH = items.length ? cursorY - 6 : 64;
  const listViewportH = Math.min(280, listContentH);
  const footerY = listY + listViewportH + space.sm;
  const totalHeight = footerY + 34;

  useEffect(() => {
    setHeight?.(totalHeight);
  }, [setHeight, totalHeight]);

  return (
    <Group width={width} height={totalHeight}>
      <Action width={width} height={topBtnH} press={() => { close?.(); void invoke("toggle"); }}>
        <Text x={14} y={11} width={190} {...type.label} color={color.text} interactive={false}>
          Search clipboard…
        </Text>
        <Rect x={width - 118} y={8} width={108} height={24} radius={radius.micro} fill={color.surfacePressed} border={hairline} interactive={false}>
          <Text y={4} width={108} align="center" {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
            Super+Shift+V
          </Text>
        </Rect>
      </Action>

      <Group y={listY} width={width} height={listViewportH}>
        {!items.length ? (
          <Rect width={width} height={64} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
            <Text x={space.md} y={13} width={width - space.lg} {...type.label} color={color.text} interactive={false}>
              Clipboard is empty
            </Text>
            <Text x={space.md} y={34} width={width - space.lg} {...type.caption} color={color.textSecondary} interactive={false}>
              Copied text and images appear here.
            </Text>
          </Rect>
        ) : (
          <ScrollView width={width} height={listViewportH} bounces={false} contentStyle={{ height: listContentH + 4 }}>
            <Group width={width} height={listContentH}>
              {placed.map(({ item, y, rowH }) => (
                <Action key={item.id} y={y} width={width} height={rowH}
                  press={() => void copyAndPasteEntry(item, autoPaste, close)}>
                  {item.pinned && (
                    <Rect x={0} y={6} width={2} height={rowH - 12} radius={1} fill={color.accent} interactive={false} />
                  )}
                  {item.kind === "image" ? (
                    <>
                      <Rect x={8} y={6} width={72} height={52} radius={radius.micro} fill={color.base} border={hairline} clip interactive={false}>
                        <Image src={item.path} width={72} height={52} fit="cover" interactive={false} />
                      </Rect>
                      <Text x={90} y={13} width={width - 130} maxLines={1} {...type.label} color={color.text} interactive={false}>
                        {item.mime.split("/")[1]?.toUpperCase() || "Image"} image
                      </Text>
                      <Text x={90} y={33} width={width - 130} maxLines={1} {...type.caption} font={type.mono} color={color.textSecondary} interactive={false}>
                        {imageLabel(item)}
                      </Text>
                    </>
                  ) : (
                    <Text x={12} y={13} width={width - 52} maxLines={1} {...type.body} color={color.text} interactive={false}>
                      {item.preview}
                    </Text>
                  )}
                  <Rect
                    x={width - 32}
                    y={Math.round((rowH - 24) / 2)}
                    width={24}
                    height={24}
                    radius={radius.micro}
                    fill={item.pinned ? color.accent + "33" : color.surfaceHover}
                    border={item.pinned ? { width: 1, color: color.accent } : undefined}
                    cursor="pointer"
                    onPointerDown={e => {
                      e.stopPropagation();
                      pinEntry(item.id);
                    }}
                  >
                    <Icon
                      src={pinIcon}
                      size={12}
                      x={6}
                      y={6}
                      tint={item.pinned ? color.accent : color.textSecondary}
                      interactive={false}
                    />
                  </Rect>
                </Action>
              ))}
            </Group>
          </ScrollView>
        )}
      </Group>

      <Text x={4} y={footerY + 8} width={220} {...type.caption} font={type.mono} color={color.textSecondary} interactive={false}>
        {items.length} {items.length === 1 ? "item" : "items"}{pinnedCount ? ` · ${pinnedCount} pinned` : ""}
      </Text>
      <Action x={width - 108} y={footerY} width={108} height={34} disabled={!unpinnedCount} press={clearAll}>
        <Text y={8} width={108} align="center" {...type.caption} color={color.textSecondary} interactive={false}>
          {pinnedCount ? "Clear unpinned" : "Clear all"}
        </Text>
      </Action>
    </Group>
  );
}

const plugin: DesktopPlugin = {
  api: 1,
  nativeShortcuts: true,
  service: { render: ClipboardService },
  render: ClipboardOverlay,
  face: { render: Face },
  sheet: { render: ClipboardSheet, height: 220 },
};

export default plugin;
