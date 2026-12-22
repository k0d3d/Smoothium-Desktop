import { Fragment, useMemo, useRef, useState } from "react";
import {
  Group,
  Image,
  Mirror,
  Rect,
  Text,
  close as closeWindow,
  instant,
  scale,
  tween,
  useModifiers,
  type OutputInfo,
  type StageDragEvent,
  type StagePointerEvent,
  type StageWheelEvent,
} from "smoothium";
import { Icon } from "smoothium/ui";
import type { OverlayProps } from "../../shell/Plugins.js";
import {
  cells,
  dropMonitor,
  dropWorkspace,
  hoverSelects,
  panels,
  previewWindowsForWorkspace,
  project,
  resolveAltscapeScroll,
  slice,
  workspacePreviewFrame,
  type DropTarget,
  type Layout,
  type MonitorScope,
  type Rect as BoxRect,
  type Scope,
  type ScrollMode,
  type WindowItem,
} from "../../policy/altscape.js";
import { dragMoved } from "../../policy/activities.js";
import { wheelDirections, wheelState } from "../../policy/wheel.js";
import {
  iconFile,
  largeIconFile,
  useApplications,
  type ApplicationInfo,
} from "../../system/applications.js";
import {
  buildMotions,
  cardTransform,
  effectOf,
  entranceOf,
  label,
  selectionStyle,
  stagePose,
  stageRest,
} from "./motion.js";

const fallbackWindowIcon =
  "/usr/share/icons/Adwaita/symbolic/apps/preferences-system-windows-symbolic.svg";
const closeWindowIcon = "/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg";
const appsGridIcon = "/usr/share/icons/Adwaita/symbolic/actions/view-app-grid-symbolic.svg";
const dockOntopIcon = "/usr/share/icons/Adwaita/symbolic/actions/view-pin-symbolic.svg";
const dockDesktopIcon = "/usr/share/icons/Adwaita/symbolic/devices/video-display-symbolic.svg";

function ChromePill({
  x,
  y,
  width,
  height = 34,
  tokens,
  reduceMotion,
  active = false,
  press,
  children,
}: {
  x: number;
  y: number;
  width: number;
  height?: number;
  tokens: OverlayProps["tokens"];
  reduceMotion: boolean;
  active?: boolean;
  press: (e?: StagePointerEvent) => void;
  children: React.ReactNode;
}) {
  const { color, easing, hairline, radius } = tokens;
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const fill = held
    ? color.surfacePressed
    : hover
      ? color.surfaceHover
      : active
        ? color.surfaceHover
        : color.surface;
  return (
    <Rect
      x={x}
      y={y}
      width={width}
      height={height}
      originX={0.5}
      originY={0.5}
      radius={radius.pill}
      fill={fill}
      border={active ? { width: 1, color: color.accent } : hairline}
      cursor="pointer"
      transform={[scale(held && !reduceMotion ? 0.97 : 1)]}
      transition={held || reduceMotion ? instant : tween(0.11, easing.snappy)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        setHeld(false);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        setHeld(true);
        press(e);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        setHeld(false);
      }}
    >
      {children}
    </Rect>
  );
}

function CloseBadge({
  x,
  y,
  size = 24,
  tokens,
  reduceMotion,
  onClose,
}: {
  x: number;
  y: number;
  size?: number;
  tokens: OverlayProps["tokens"];
  reduceMotion: boolean;
  onClose: () => void;
}) {
  const { color, easing, elevation, radius } = tokens;
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const glyph = Math.max(10, Math.round(size * 0.5));
  const at = Math.round((size - glyph) / 2);
  return (
    <Rect
      x={x}
      y={y}
      width={size}
      height={size}
      originX={0.5}
      originY={0.5}
      radius={radius.pill}
      fill={hover || held ? color.danger : color.matte}
      border={{ width: 1, color: hover || held ? color.danger : color.border }}
      shadow={elevation.window}
      cursor="pointer"
      transform={[scale(held && !reduceMotion ? 0.92 : 1)]}
      transition={held || reduceMotion ? instant : tween(0.1, easing.snappy)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        setHeld(false);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        setHeld(true);
        onClose();
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        setHeld(false);
      }}
    >
      <Icon
        src={closeWindowIcon}
        x={at}
        y={at}
        size={glyph}
        tint={hover || held ? color.onAccent : color.text}
        interactive={false}
      />
    </Rect>
  );
}

/** Extract the executable basename from a .desktop Exec= line. */
function execName(exec?: string): string {
  if (!exec) return "";
  const tokens = exec
    .replace(/"[^"]*"/g, (m) => m.slice(1, -1))
    .split(/\s+/)
    .filter(Boolean);
  for (const tok of tokens) {
    if (tok === "env" || tok.includes("=") || tok.startsWith("%")) continue;
    return tok.split("/").at(-1)?.toLowerCase() ?? "";
  }
  return "";
}

/** Build a comprehensive case-insensitive appId -> icon file lookup map. */
function buildIconLookup(apps: readonly ApplicationInfo[]): Map<string, string> {
  const byKey = new Map<string, string>();
  const register = (key: string | undefined, file: string, overwrite = false) => {
    const k = key?.trim().toLowerCase();
    if (!k) return;
    if (overwrite || !byKey.has(k)) byKey.set(k, file);
  };
  for (const app of apps) {
    if (!app.icon) continue;
    const file = largeIconFile(app.icon) ?? iconFile(app.icon);
    if (!file) continue;
    register(app.id, file, true);
    register(app.wmClass, file, true);
    register(app.name, file);
    const shortId = app.id.split(".").at(-1);
    register(shortId, file);
    const bin = execName(app.exec);
    register(bin, file);
    if (bin.includes("-")) register(bin.split("-")[0], file);
    if (shortId?.includes("-")) register(shortId.split("-")[0], file);
  }
  return byKey;
}

/** Resolve the best unmasked full-color icon path for an open window. */
function resolveWindowIcon(lookup: Map<string, string>, appId: string): string | null {
  const raw = appId.trim();
  if (!raw) return null;
  const low = raw.toLowerCase();
  const candidates = [
    low,
    low.replace(/\.desktop$/, ""),
    low.split(".").at(-1) ?? "",
    low.split("-")[0] ?? "",
  ].filter(Boolean);
  for (const c of candidates) {
    const hit = lookup.get(c);
    if (hit) return hit;
  }
  // Fallback: direct icon theme lookup by appId or suffix.
  for (const c of [raw, ...candidates]) {
    const direct = largeIconFile(c) ?? iconFile(c);
    if (direct) return direct;
  }
  return null;
}

export interface StageProps {
  mode: "switcher" | "overview";
  width: number;
  height: number;
  windows: readonly WindowItem[];
  shown: readonly WindowItem[];
  aspect: number;
  workspaces: OverlayProps["workspaces"];
  layout: Layout;
  scope: Scope;
  monitorScope?: MonitorScope;
  monitorName?: string;
  output?: OutputInfo;
  outputs?: readonly OutputInfo[];
  onDropMonitorChange?: (target: OutputInfo | null) => void;
  query: string;
  selected: number;
  turn: number;
  settings: OverlayProps["settings"];
  tokens: OverlayProps["tokens"];
  Action: OverlayProps["Action"];
  form: boolean;
  reduceMotion: boolean;
  onSelect: (index: number) => void;
  onStep: (delta: number) => void;
  onActivate: (id?: number) => void;
  onClose: () => void;
  onBackdropClick?: () => void;
  onCycleLayout: (delta: number) => void;
  onClearQuery?: () => void;
  onSelectWorkspace: (id: number, isEmptyLast: boolean, edge?: "first" | "last") => void;
  onToggleApps?: () => void;
}

export function AltscapeStage(props: StageProps) {
  const {
    mode,
    width: W,
    height: H,
    windows,
    shown,
    aspect,
    workspaces: ws,
    layout,
    scope,
    monitorScope,
    monitorName,
    output,
    outputs,
    onDropMonitorChange,
    query,
    selected,
    turn,
    settings,
    tokens,
    form,
    reduceMotion,
    onSelect,
    onStep,
    onActivate,
    onClose,
    onBackdropClick,
    onCycleLayout,
    onClearQuery,
    onSelectWorkspace,
    onToggleApps,
  } = props;

  const { blur, border, color, elevation, glassFill, hairline, radius, space, type } = tokens;
  const apps = useApplications();
  const [hovered, setHovered] = useState<number | null>(null);
  const [dragging, setDragging] = useState<{
    id: number;
    source: "card" | "strip";
    grabX: number;
    grabY: number;
  } | null>(null);
  const [draggingWs, setDraggingWs] = useState<{
    id: number;
    fromIndex: number;
    targetIndex: number;
  } | null>(null);
  const [dropTargetWs, setDropTargetWs] = useState<number | null>(null);
  const [dropTargetMonitor, setDropTargetMonitor] = useState<OutputInfo | null>(null);
  // Toggling a subpixel offset after a cancelled drag forces the compositor
  // to spring the card cleanly back from its dropped drag position.
  const [snapFlip, setSnapFlip] = useState<Record<string, number>>({});
  const lastPointer = useRef<{ x: number; y: number } | null>(null);
  const wheel = useRef(wheelState());
  const wsSwitchCooldownUntil = useRef(0);
  const activeModifiers = useModifiers();
  const scrollMode: ScrollMode =
    settings["scroll-mode"] === "ctrl-windows" ? "ctrl-windows" : "edge-switch";

  function handleStageWheel(e: StageWheelEvent) {
    const now = performance.now();
    const ctrl =
      (Array.isArray(e.modifiers) && e.modifiers.includes("control")) ||
      activeModifiers.includes("control");
    for (const direction of wheelDirections(wheel.current, e, now)) {
      const action = resolveAltscapeScroll({
        mode,
        layout,
        scrollMode,
        scope,
        direction,
        ctrl,
        selected,
        count: n,
        wsOrder: ws.order,
        activeWs: ws.active,
      });
      if (action.kind === "select") {
        onSelect(action.index);
      } else if (action.kind === "step") {
        onStep(action.delta);
      } else if (action.kind === "workspace") {
        if (now < wsSwitchCooldownUntil.current) continue;
        wsSwitchCooldownUntil.current = now + 180;
        onSelectWorkspace(action.workspaceId, false, action.edge);
      }
    }
  }
  const draggingId = dragging?.id ?? null;

  const dockById = useMemo(() => {
    const map = new Map<number, NonNullable<WindowItem["dock"]>>();
    for (const w of windows) {
      if (w.dock) map.set(w.id, w.dock);
    }
    return map;
  }, [windows]);

  const iconLookup = useMemo(() => buildIconLookup(apps), [apps]);
  const iconCache = useRef(new Map<string, string | null>());
  useMemo(() => iconCache.current.clear(), [iconLookup]);

  const iconFor = (appId: string): string | null => {
    if (!appId) return null;
    const cached = iconCache.current.get(appId);
    if (cached !== undefined) return cached;
    const found = resolveWindowIcon(iconLookup, appId);
    iconCache.current.set(appId, found);
    return found;
  };

  const motionEffect = effectOf(settings.motion);
  const opening = entranceOf(settings.opening);
  const closing = entranceOf(settings.closing);
  const speedMs = Number(settings.speed) || 180;
  const motions = useMemo(
    () => buildMotions(speedMs, motionEffect, reduceMotion, tokens.easing),
    [speedMs, motionEffect, reduceMotion, tokens.easing],
  );

  const n = shown.length;
  const current = shown[selected];
  const gap = Math.max(4, Number(settings.gap) || space.md);
  const preview = Math.max(120, Number(settings.preview) || 240);
  const showTitles = Boolean(settings.titles);
  const canDrag = typeof ws.move === "function";
  const lastWsId = ws.order.at(-1);
  const trailingPlus =
    lastWsId !== undefined &&
    ws.order.length > 1 &&
    !windows.some((w) => w.workspace === lastWsId) &&
    lastWsId !== ws.active;
  const reorderableCount = trailingPlus ? ws.order.length - 1 : ws.order.length;
  const canReorderWs = typeof ws.reorder === "function" && reorderableCount > 1;

  const headerW = Math.min(W - space.xxl, 540);
  const footerW = Math.min(W - space.xxl, 640);
  const headerH = 46;
  const small = H < 560;
  const tileH = small ? 48 : 68;
  const tileAspect =
    monitorScope === "current" && H > 0
      ? Math.max(0.75, Math.min(2.4, W / H))
      : Math.max(1.2, Math.min(2.4, aspect || 1.72));
  const tileW = Math.min(tileH * tileAspect, (W - space.xxl) / Math.max(1, ws.order.length) - space.sm);
  const topY = 16 + headerH + 12 + tileH;
  const footerH = 44;
  const room = {
    x: Math.max(space.xl, W * 0.05),
    y: topY + space.lg,
    width: Math.max(120, W - Math.max(space.xl, W * 0.05) * 2),
    height: Math.max(80, H - topY - space.lg - footerH - space.xl),
  };

  const spaces = ws.order.filter((id) => shown.some((w) => w.workspace === id));
  const grouped = layout === "overview" || layout === "columns";
  const groupPanels = grouped ? panels(room, spaces, layout === "columns", gap, aspect) : [];

  const maxVisible =
    layout === "list"
      ? Math.max(1, Math.floor(room.height / 54))
      : layout === "strip" || layout === "dock"
        ? Math.max(4, Math.floor(W / 108))
        : n;
  const range = slice(n, selected, maxVisible);
  const visibleItems = shown.slice(range.start, range.end);
  const localSelected = selected - range.start;

  const cards = cells(
    visibleItems,
    room,
    layout,
    gap,
    preview,
    localSelected,
    spaces,
    showTitles,
    aspect,
    layout === "ring" ? turn : undefined,
  ).sort((a, b) => {
    const aDrag = dragging?.source === "card" && a.id === dragging.id;
    const bDrag = dragging?.source === "card" && b.id === dragging.id;
    if (aDrag) return 1;
    if (bDrag) return -1;
    return a.z - b.z;
  });

  const detail = cards.find((c) => c.detail)?.detail;
  const compactBounds =
    layout === "compact" && cards.length
      ? {
          left: Math.min(...cards.map((c) => c.box.x)),
          top: Math.min(...cards.map((c) => c.box.y)),
          right: Math.max(...cards.map((c) => c.box.x + c.box.width)),
          bottom: Math.max(...cards.map((c) => c.box.y + c.box.height)),
        }
      : undefined;
  const listBounds =
    layout === "list" && cards.length
      ? {
          left: Math.min(...cards.map((c) => c.box.x)),
          top: Math.min(...cards.map((c) => c.box.y)),
          right: Math.max(...cards.map((c) => c.box.x + c.box.width)),
          bottom: Math.max(...cards.map((c) => c.box.y + c.box.height)),
        }
      : undefined;

  // Compute exact workspace tile geometry so rendering and drag-drop hit-testing stay identical.
  const stripTiles = ws.order.map((id, i) => ({
    id,
    index: i,
    box: {
      x: W / 2 + (i - ws.order.length / 2) * (tileW + space.sm) + space.xs,
      y: 76,
      width: tileW,
      height: tileH,
    } satisfies BoxRect,
  }));

  const dropTargets: DropTarget[] = [
    ...stripTiles.map((t) => ({ id: t.id, box: t.box, margin: 8 })),
    ...groupPanels.map((p) => ({ id: p.id, box: p.content, margin: 4 })),
  ];

  // One backdrop blur per stack (§5.15, §5.18): Overview uses crisp base scrim
  // with glass floating chrome; Switcher respects `settings.backdrop` without
  // double-blurring nested surfaces.
  const fullBlur = mode === "switcher" && Boolean(settings.backdrop) && blur > 0 ? 16 : 0;
  const nestedBlur = fullBlur > 0 ? undefined : blur || undefined;
  const scrimFill =
    mode === "overview" ? `${color.base}E6` : fullBlur > 0 ? `${color.base}BF` : `${color.base}DB`;
  const chromeFill = fullBlur > 0 ? color.matte : glassFill;
  const cardCorner = layout === "compact" || layout === "list" ? radius.control : radius.container;


  function handleCardPointerMove(id: number, e: StagePointerEvent) {
    if (draggingId !== null) return;
    if (hovered !== id) setHovered(id);
    if (!hoverSelects(layout)) return;
    const prev = lastPointer.current;
    const x = e.x;
    const y = e.y;
    lastPointer.current = { x, y };
    if (!prev) return;
    if (Math.hypot(x - prev.x, y - prev.y) < 4) return;
    if (id !== current?.id) {
      const idx = shown.findIndex((w) => w.id === id);
      if (idx >= 0) onSelect(idx);
    }
  }

  function handleDrag(
    id: number,
    source: "card" | "strip",
    base: BoxRect,
    e: StageDragEvent,
  ) {
    if (dragging?.id !== id || dragging.source !== source) {
      setDragging({
        id,
        source,
        grabX: e.grabX ?? base.width / 2,
        grabY: e.grabY ?? base.height / 2,
      });
    }
    const px = e.x + (e.grabX ?? base.width / 2);
    const py = e.y + (e.grabY ?? base.height / 2);
    const hitMonitor = dropMonitor(outputs, output, px, py);
    if (hitMonitor?.name !== dropTargetMonitor?.name) {
      setDropTargetMonitor(hitMonitor);
      onDropMonitorChange?.(hitMonitor);
    }
    const hit = hitMonitor ? null : dropWorkspace(dropTargets, px, py);
    if (hit !== dropTargetWs) setDropTargetWs(hit);
  }

  function handleDragEnd(
    id: number,
    source: "card" | "strip",
    workspaceId: number,
    base: BoxRect,
    e: StageDragEvent,
    onClick: () => void,
  ) {
    setDragging(null);
    setDropTargetWs(null);
    setDropTargetMonitor(null);
    onDropMonitorChange?.(null);
    if (!dragMoved(e, base.x, base.y)) {
      onClick();
      return;
    }
    const px = e.x + (e.grabX ?? base.width / 2);
    const py = e.y + (e.grabY ?? base.height / 2);
    const hitMonitor = dropMonitor(outputs, output, px, py);
    if (hitMonitor && ws.move) {
      ws.move(id, ws.active, hitMonitor.name);
    } else {
      const hit = dropWorkspace(dropTargets, px, py);
      if (hit !== null && hit !== workspaceId && ws.move) {
        ws.move(id, hit);
      }
    }
    // Nudge the node's React x/y prop by 0.001px so Smoothium springs it cleanly
    // from its released drag position into its target slot without remounting.
    const key = `${source}:${id}`;
    setSnapFlip((prev) => ({ ...prev, [key]: ((prev[key] ?? 0) + 1) % 2 }));
  }

  const stageInitial =
    !reduceMotion && opening !== "none"
      ? { opacity: 0, transform: stagePose(opening, 38) }
      : undefined;
  const stageExit =
    !reduceMotion && closing !== "none"
      ? { opacity: 0, transform: stagePose(closing, 30), transition: motions.exit }
      : !reduceMotion
        ? { opacity: 0, transition: motions.scrimOut }
        : undefined;

  const activeIcon = current ? iconFor(current.appId) : null;
  const dropWsIndex = dropTargetWs !== null ? ws.order.indexOf(dropTargetWs) : -1;
  const dropHint = draggingWs
    ? draggingWs.targetIndex !== draggingWs.fromIndex
      ? `Release to move Workspace ${draggingWs.fromIndex + 1} → position ${draggingWs.targetIndex + 1}`
      : `Drag Workspace ${draggingWs.fromIndex + 1} left or right to reorder`
    : draggingId !== null
      ? dropTargetMonitor
        ? `Release to move to ${dropTargetMonitor.name}`
        : dropWsIndex >= 0
          ? dropWsIndex === ws.order.length - 1 && !windows.some((w) => w.workspace === dropTargetWs)
            ? "Release to move to new workspace"
            : `Release to move to Workspace ${dropWsIndex + 1}`
          : outputs && outputs.length > 1
            ? "Drag onto a workspace or another monitor to move"
            : "Drag onto any workspace to move"
      : null;

  function resolveWsDropIndex(pointerX: number): number {
    const maxIdx = Math.max(0, reorderableCount - 1);
    for (let j = 0; j <= maxIdx; j++) {
      const tile = stripTiles[j];
      if (!tile) break;
      if (pointerX < tile.box.x + tile.box.width / 2) return j;
    }
    return maxIdx;
  }

  return (
    <>
      <Rect
        width={W}
        height={H}
        fill={scrimFill}
        blur={fullBlur || undefined}
        onPointerDown={onBackdropClick ?? onClose}
        onWheel={handleStageWheel}
        initial={reduceMotion ? undefined : { opacity: 0 }}
        opacity={1}
        transition={motions.scrimIn}
        exit={reduceMotion ? undefined : { opacity: 0, transition: motions.scrimOut }}
      />
      <Group
        width={W}
        height={H}
        originX={0.5}
        originY={0.5}
        initial={stageInitial}
        transform={stageRest}
        opacity={1}
        transition={{ default: motions.enter, opacity: motions.scrimIn }}
        exit={stageExit}
      >
        {/* Top floating Spotlight-style search capsule */}
        {(() => {
          const countText = query ? `${n} / ${windows.length}` : `${n} ${n === 1 ? "window" : "windows"}`;
          const countW = Math.max(76, countText.length * 7 + 22);
          const clearW = query && onClearQuery ? 28 : 0;
          const queryW = Math.max(60, headerW - 44 - countW - clearW - 22);
          return (
            <Rect
              x={Math.round((W - headerW) / 2)}
              y={space.lg}
              width={headerW}
              height={headerH}
              radius={radius.pill}
              fill={chromeFill}
              blur={nestedBlur}
              border={dropHint || query ? { width: 1, color: color.accent } : border}
              shadow={elevation.popup}
              transition={motions.paint}
            >
              <Icon
                src="/usr/share/icons/Adwaita/symbolic/actions/system-search-symbolic.svg"
                x={18}
                y={15}
                size={16}
                tint={query || dropHint ? color.accent : color.textSecondary}
                interactive={false}
              />
              <Text
                x={44}
                y={14}
                width={queryW}
                maxLines={1}
                {...type.label}
                color={dropHint || query ? color.text : color.textSecondary}
                interactive={false}
              >
                {dropHint || query || "Search windows…"}
              </Text>
              {query && onClearQuery && (
                <ChromePill
                  x={headerW - countW - 38}
                  y={11}
                  width={24}
                  height={24}
                  tokens={tokens}
                  reduceMotion={reduceMotion}
                  press={onClearQuery}
                >
                  <Icon
                    src={closeWindowIcon}
                    x={6}
                    y={6}
                    size={12}
                    tint={color.textSecondary}
                    interactive={false}
                  />
                </ChromePill>
              )}
              <Rect
                x={headerW - countW - 9}
                y={9}
                width={countW}
                height={28}
                radius={radius.pill}
                fill={color.surface}
                border={hairline}
                interactive={false}
              >
                <Text
                  y={6}
                  width={countW}
                  align="center"
                  font={type.mono}
                  size={11}
                  weight={500}
                  lineHeight={1.2}
                  color={query ? color.text : color.textSecondary}
                  interactive={false}
                >
                  {countText}
                </Text>
              </Rect>
            </Rect>
          );
        })()}

        {/* Live workspace strip frames (magnetic drop targets + drag-to-reorder workspaces) */}
        {stripTiles.map(({ id, index: i, box }) => {
          const occupiedAny = windows.some((w) => w.workspace === id);
          const plus = !occupiedAny && i === ws.order.length - 1;
          const lit =
            mode === "switcher"
              ? scope === id || (typeof scope !== "number" && id === ws.active)
              : id === ws.active;
          const isDrop = draggingId !== null && dropTargetWs === id;
          const isDraggingTile = draggingWs?.id === id;
          const tileDraggable = canReorderWs && !plus && i < reorderableCount;
          const nudge = (snapFlip[`ws:${id}`] ?? 0) * 0.001;
          return (
            <Rect
              key={id}
              x={box.x + nudge}
              y={box.y}
              width={box.width}
              height={box.height}
              originX={0.5}
              originY={0.5}
              radius={radius.container}
              fill={
                isDrop || isDraggingTile
                  ? form
                    ? `${color.accent}3F`
                    : color.surfacePressed
                  : lit
                    ? form
                      ? `${color.accent}38`
                      : color.surfacePressed
                    : chromeFill
              }
              blur={nestedBlur}
              border={
                isDrop || isDraggingTile
                  ? { width: 2, color: color.accent }
                  : lit
                    ? { width: 1.5, color: color.accent }
                    : draggingId !== null
                      ? { width: 1, color: color.textMuted }
                      : border
              }
              shadow={isDrop || isDraggingTile ? elevation.popup : elevation.window}
              transform={[scale((isDrop || isDraggingTile) && !reduceMotion ? 1.06 : 1)]}
              opacity={isDraggingTile ? 0.92 : 1}
              cursor={isDraggingTile ? "grabbing" : tileDraggable ? "grab" : "pointer"}
              clip
              draggable={tileDraggable}
              transition={
                isDraggingTile
                  ? { default: motions.paint, x: instant, y: instant }
                  : { default: motions.paint, transform: motions.card, x: motions.card, y: motions.card }
              }
              onWheel={handleStageWheel}
              onPointerDown={!tileDraggable ? () => onSelectWorkspace(id, plus) : undefined}
              onDragStart={
                tileDraggable
                  ? () => setDraggingWs({ id, fromIndex: i, targetIndex: i })
                  : undefined
              }
              onDrag={
                tileDraggable
                  ? (e) => {
                      const px = e.x + (e.grabX ?? box.width / 2);
                      const nextIdx = resolveWsDropIndex(px);
                      setDraggingWs((prev) =>
                        prev && prev.id === id && prev.targetIndex !== nextIdx
                          ? { ...prev, targetIndex: nextIdx }
                          : prev,
                      );
                    }
                  : undefined
              }
              onDragEnd={
                tileDraggable
                  ? (e) => {
                      const moved = dragMoved(e, box.x, box.y);
                      const px = e.x + (e.grabX ?? box.width / 2);
                      const targetIndex = resolveWsDropIndex(px);
                      setDraggingWs(null);
                      setSnapFlip((prev) => ({ ...prev, [`ws:${id}`]: ((prev[`ws:${id}`] ?? 0) + 1) % 2 }));
                      if (!moved) {
                        onSelectWorkspace(id, plus);
                      } else if (targetIndex !== i) {
                        ws.reorder?.(id, targetIndex);
                      }
                    }
                  : undefined
              }
            >
              {plus && (
                <Text
                  width={box.width}
                  align="center"
                  y={box.height / 2 - 14}
                  size={22}
                  weight={500}
                  interactive={false}
                  color={isDrop ? color.text : color.textSecondary}
                >
                  +
                </Text>
              )}
            </Rect>
          );
        })}

        {/* Vertical accent insertion indicator while dragging a workspace tile */}
        {draggingWs && draggingWs.targetIndex !== draggingWs.fromIndex && (() => {
          const targetTile = stripTiles[draggingWs.targetIndex];
          if (!targetTile) return null;
          const after = draggingWs.targetIndex > draggingWs.fromIndex;
          const barX = after
            ? targetTile.box.x + targetTile.box.width + Math.round(space.sm / 2) - 1
            : targetTile.box.x - Math.round(space.sm / 2) - 2;
          return (
            <Rect
              x={barX}
              y={targetTile.box.y + 4}
              width={3}
              height={targetTile.box.height - 8}
              radius={radius.pill}
              fill={color.accent}
              shadow={elevation.popup}
              interactive={false}
            />
          );
        })()}

        {/* Workspace desktop / column backdrop panels (also drop targets when dragging) */}
        {grouped &&
          groupPanels.map((p) => {
            const isActiveWs = p.id === ws.active;
            const isDrop = draggingId !== null && dropTargetWs === p.id;
            return (
              <Group key={p.id}>
                <Text
                  x={p.box.x}
                  y={p.box.y + 2}
                  width={p.box.width}
                  align="center"
                  {...type.caption}
                  weight={isDrop || isActiveWs ? 600 : 500}
                  color={isDrop || isActiveWs ? color.text : color.textSecondary}
                  interactive={false}
                >
                  Workspace {ws.order.indexOf(p.id) + 1}
                </Text>
                <Rect
                  {...p.content}
                  radius={radius.container}
                  fill={isDrop ? color.surfaceHover : color.surface}
                  border={
                    isDrop
                      ? { width: 2, color: color.accent }
                      : isActiveWs
                        ? { width: 1, color: `${color.accent}88` }
                        : hairline
                  }
                  cursor="pointer"
                  transition={motions.cardTransition}
                  onWheel={handleStageWheel}
                  onPointerDown={() => onSelectWorkspace(p.id, false)}
                />
              </Group>
            );
          })}

        {/* Draggable miniature windows inside the top workspace previews (unclipped so they can drag between previews & panels) */}
        {stripTiles
          .flatMap(({ id: wsId, box }) => {
            const members = previewWindowsForWorkspace(
              windows,
              ws.stack,
              wsId,
              monitorScope ?? "all",
              monitorName ?? "",
            );
            return members.map((w) => {
              const proj = project(
                { x: box.x + 4, y: box.y + 4, width: box.width - 8, height: box.height - 8 },
                workspacePreviewFrame(w, monitorScope, W, H),
              );
              return { w, wsId, proj };
            });
          })
          .sort((a, b) => {
            const aDrag = dragging?.source === "strip" && dragging.id === a.w.id;
            const bDrag = dragging?.source === "strip" && dragging.id === b.w.id;
            if (aDrag) return 1;
            if (bDrag) return -1;
            return 0;
          })
          .map(({ w, wsId, proj }) => {
            const isDraggingStrip = dragging?.source === "strip" && dragging.id === w.id;
            const isTwinDragging = dragging?.source === "card" && dragging.id === w.id;
            const bump = (snapFlip[`strip:${w.id}`] ?? 0) * 0.001;
            const iconSrc = iconFor(w.appId);
            const miniIcon = Math.min(16, Math.min(proj.width, proj.height) * 0.48);
            const dragScale = isDraggingStrip && !reduceMotion ? 1.24 : 1;
            const dragTx =
              isDraggingStrip && dragging
                ? (dragging.grabX - proj.width / 2) * (1 - dragScale)
                : 0;
            const dragTy =
              isDraggingStrip && dragging
                ? (dragging.grabY - proj.height / 2) * (1 - dragScale)
                : 0;
            return (
              <Rect
                key={`strip-win:${w.id}`}
                x={proj.x + bump}
                y={proj.y + bump}
                width={Math.max(8, proj.width)}
                height={Math.max(8, proj.height)}
                originX={0.5}
                originY={0.5}
                radius={isDraggingStrip ? radius.micro : 3}
                clip
                draggable={canDrag}
                fill={color.matte}
                border={
                  isDraggingStrip
                    ? { width: 1.5, color: color.accent }
                    : { width: 0.75, color: color.borderSubtle }
                }
                shadow={isDraggingStrip ? elevation.popup : undefined}
                opacity={isDraggingStrip ? 0.94 : isTwinDragging ? 0.35 : 1}
                transform={cardTransform(dragTx, dragTy, 0, 0, dragScale)}
                cursor={isDraggingStrip ? "grabbing" : "pointer"}
                transition={motions.cardTransition}
                onWheel={handleStageWheel}
                onPointerDown={(e) => {
                  if (e.button === 274) {
                    closeWindow(w.id);
                  } else if (!canDrag) {
                    onSelectWorkspace(wsId, false);
                  }
                }}
                onDrag={canDrag ? (e) => handleDrag(w.id, "strip", proj, e) : undefined}
                onDragEnd={
                  canDrag
                    ? (e) =>
                        handleDragEnd(w.id, "strip", wsId, proj, e, () =>
                          onSelectWorkspace(wsId, false),
                        )
                    : undefined
                }
              >
                <Mirror
                  window={w.id}
                  width={Math.max(8, proj.width)}
                  height={Math.max(8, proj.height)}
                  radius={isDraggingStrip ? radius.micro - 1 : 3}
                  transition={motions.card}
                />
                {miniIcon >= 11 && iconSrc && (
                  <Image
                    src={iconSrc}
                    x={Math.max(2, (proj.width - miniIcon) / 2)}
                    y={Math.max(2, (proj.height - miniIcon) / 2)}
                    width={miniIcon}
                    height={miniIcon}
                    fit="contain"
                    shadow={{ color: "#00000099", blur: 6, y: 1 }}
                    interactive={false}
                  />
                )}
                {w.dock && proj.width >= 14 && proj.height >= 12 && (
                  <Rect
                    x={3}
                    y={3}
                    width={5}
                    height={5}
                    radius={radius.pill}
                    fill={w.dock.layer === "ontop" ? color.accent : color.success}
                    interactive={false}
                  />
                )}
              </Rect>
            );
          })}

        {/* Non-interactive workspace number badges over the top-left of occupied strip previews */}
        {stripTiles.map(({ id, index: i, box }) => {
          const occupied = windows.some((w) => w.workspace === id);
          if (!occupied && i === ws.order.length - 1) return null;
          const lit =
            mode === "switcher"
              ? scope === id || (typeof scope !== "number" && id === ws.active)
              : id === ws.active;
          const isDrop = draggingId !== null && dropTargetWs === id;
          return (
            <Rect
              key={`strip-badge:${id}`}
              x={box.x + 6}
              y={box.y + 6}
              width={22}
              height={20}
              radius={radius.micro}
              fill={color.matte}
              border={
                isDrop || lit
                  ? { width: 1, color: color.accent }
                  : { width: 1, color: color.borderSubtle }
              }
              interactive={false}
            >
              <Text
                width={22}
                y={3}
                align="center"
                font={type.mono}
                size={11}
                weight={500}
                color={color.text}
                interactive={false}
              >
                {i + 1}
              </Text>
            </Rect>
          );
        })}

        {/* List sidebar frosted glass frame */}
        {layout === "list" && listBounds && (
          <Rect
            x={listBounds.left - space.sm}
            y={listBounds.top - space.sm}
            width={listBounds.right - listBounds.left + space.sm * 2}
            height={listBounds.bottom - listBounds.top + space.sm * 2}
            radius={radius.panel}
            fill={chromeFill}
            blur={nestedBlur}
            border={border}
            shadow={elevation.rail}
            transition={motions.cardTransition}
          />
        )}

        {/* Compact shared glass tray (20/12/8 concentric contract) */}
        {layout === "compact" && compactBounds && (
          <Rect
            x={compactBounds.left - space.md}
            y={compactBounds.top - space.md}
            width={compactBounds.right - compactBounds.left + space.md * 2}
            height={
              compactBounds.bottom -
              compactBounds.top +
              space.md * 2 +
              (showTitles && current ? 30 : 0)
            }
            radius={radius.panel}
            fill={chromeFill}
            blur={nestedBlur}
            border={border}
            shadow={elevation.popup}
            transition={motions.cardTransition}
          />
        )}

        {/* List layout expanded live detail preview with unmasked app icon */}
        {detail && current && (
          <Rect
            x={detail.x}
            y={detail.y}
            width={detail.width}
            height={detail.height}
            radius={radius.container}
            fill={color.matte}
            border={border}
            shadow={elevation.popup}
            cursor="pointer"
            clip
            transition={motions.cardTransition}
            onWheel={handleStageWheel}
            onPointerDown={() => onActivate(current.id)}
          >
            <Mirror
              window={current.id}
              x={4}
              y={4}
              width={Math.max(1, detail.width - 8)}
              height={Math.max(1, detail.height - 8 - (showTitles ? 32 : 0))}
              radius={radius.control}
              transition={motions.card}
            />
            {detail.width >= 96 && detail.height >= 96 && (
              activeIcon ? (
                <Image
                  src={activeIcon}
                  x={space.md}
                  y={detail.height - (showTitles ? 32 : 0) - 36}
                  width={28}
                  height={28}
                  fit="contain"
                  shadow={{ color: "#00000099", blur: 8, y: 2 }}
                  interactive={false}
                  transition={motions.card}
                />
              ) : (
                <Icon
                  src={fallbackWindowIcon}
                  x={space.md}
                  y={detail.height - (showTitles ? 32 : 0) - 32}
                  size={22}
                  tint={color.text}
                  interactive={false}
                />
              )
            )}
            {detail.width >= 96 && detail.height >= 96 && (
              <CloseBadge
                x={detail.width - 34}
                y={10}
                size={24}
                tokens={tokens}
                reduceMotion={reduceMotion}
                onClose={() => closeWindow(current.id)}
              />
            )}
            {showTitles && (
              <Text
                x={space.md}
                y={detail.height - 26}
                width={Math.max(1, detail.width - space.md * 2)}
                maxLines={1}
                align="center"
                {...type.label}
                color={color.text}
                interactive={false}
              >
                {current.title || current.appId}
              </Text>
            )}
          </Rect>
        )}

        {/* Window cards: GPU-transform-driven, draggable to workspaces, with app icons */}
        {cards.map((card) => {
          const {
            id,
            base,
            baseMirror,
            caption,
            title,
            appId,
            workspace: cardWs,
            angle,
            rotateY,
            scale: cardScale,
            opacity,
          } = card;
          const active = id === current?.id;
          const isHover = hovered === id && !active;
          const isDragging = dragging?.source === "card" && dragging.id === id;
          const isStripTwinDragging = dragging?.source === "strip" && dragging.id === id;
          const sel = selectionStyle(
            motionEffect,
            active,
            motions.animate,
            String(color.accent),
            elevation.popup,
            elevation.window,
          );
          const r =
            layout === "list"
              ? radius.control
              : Math.min(cardCorner, base.height * 0.14, base.width * 0.1);
          const mirrorR = Math.max(2, Math.min(radius.control, r - 3));
          const cardOpacity = isDragging
            ? 0.88
            : isStripTwinDragging
              ? 0.42
              : Math.max(0, Math.min(1, opacity * sel.opacityFactor));
          const liftY =
            isDragging || layout === "list"
              ? 0
              : layout === "overview"
                ? Math.max(-2, sel.liftY * 0.25)
                : sel.liftY;
          const dragThumbScale = Math.min(
            0.88,
            168 / Math.max(1, Math.max(base.width, base.height)),
          );
          const scaleBoost = isDragging
            ? dragThumbScale / Math.max(0.1, cardScale)
            : layout === "list"
              ? 1
              : layout === "overview"
                ? Math.min(1.014, sel.scaleBoost)
                : sel.scaleBoost;
          const totalScale = cardScale * scaleBoost;
          // Keep the grabbed pixel glued to the cursor as the card shrinks into a drag thumbnail.
          const dragTx =
            isDragging && dragging ? (dragging.grabX - base.width / 2) * (1 - totalScale) : 0;
          const dragTy =
            isDragging && dragging ? (dragging.grabY - base.height / 2) * (1 - totalScale) : 0;
          const cardFill =
            layout === "list"
              ? active
                ? form
                  ? `${color.accent}38`
                  : color.surfacePressed
                : isHover
                  ? color.surfaceHover
                  : color.surface
              : active
                ? form
                  ? `${color.accent}38`
                  : color.matte
                : color.matte;
          const cardBorder =
            isDragging || active
              ? { width: isDragging ? 2 : sel.borderWidth, color: color.accent }
              : isHover
                ? { width: 1, color: color.textMuted }
                : layout === "list"
                  ? hairline
                  : border;
          const iconSrc = iconFor(appId);
          const showBadge =
            layout !== "list" && baseMirror.height >= 28 && baseMirror.width >= 32;
          const badgeSize = Math.round(
            Math.max(16, Math.min(28, Math.min(baseMirror.width, baseMirror.height) * 0.24)),
          );
          const badgeInset = Math.max(4, Math.min(space.sm, Math.round(badgeSize * 0.35)));
          const showClose =
            !isDragging &&
            (active || hovered === id) &&
            (layout === "list" ? base.width >= 110 && base.height >= 28 : base.width >= 68 && base.height >= 48);
          const closeSize = layout === "list" ? 22 : Math.min(26, Math.max(20, Math.round(Math.min(base.width, base.height) * 0.16)));
          const closeInset = layout === "list" ? 6 : Math.max(6, Math.min(space.sm, Math.round(closeSize * 0.35)));
          const bump = (snapFlip[`card:${id}`] ?? 0) * 0.001;
          const wsIndex = ws.order.indexOf(cardWs) + 1;
          const dockInfo = dockById.get(id);
          const dockTint = dockInfo?.layer === "ontop" ? color.accent : color.success;
          const showDockPill =
            !!dockInfo && layout !== "list" && baseMirror.width >= 44 && baseMirror.height >= 36;
          const dockPillLabeled = showDockPill && baseMirror.width >= 140;
          const dockPillW = dockPillLabeled ? (dockInfo?.layer === "ontop" ? 68 : 74) : 22;
          const dockPillH = 22;

          return (
            <Fragment key={id}>
              <Rect
                x={base.x + bump}
                y={base.y + bump}
                width={base.width}
                height={base.height}
                originX={0.5}
                originY={0.5}
                radius={r}
                clip
                draggable={canDrag}
                transition={motions.cardTransition}
                transform={cardTransform(
                  dragTx,
                  liftY + dragTy,
                  isDragging ? 0 : rotateY,
                  isDragging ? 0 : angle,
                  totalScale,
                )}
                opacity={cardOpacity}
                fill={cardFill}
                border={cardBorder}
                shadow={isDragging ? elevation.popup : layout === "list" ? undefined : sel.shadow}
                cursor={isDragging ? "grabbing" : "pointer"}
                onWheel={handleStageWheel}
                onPointerMove={(e) => handleCardPointerMove(id, e)}
                onPointerLeave={() => {
                  if (hovered === id) setHovered(null);
                }}
                onPointerDown={(e) => {
                  if (e.button === 274) {
                    closeWindow(id);
                  } else if (!canDrag) {
                    onActivate(id);
                  }
                }}
                onDrag={canDrag ? (e) => handleDrag(id, "card", base, e) : undefined}
                onDragEnd={
                  canDrag
                    ? (e) => handleDragEnd(id, "card", cardWs, base, e, () => onActivate(id))
                    : undefined
                }
              >
                <Mirror
                  window={id}
                  x={baseMirror.x}
                  y={baseMirror.y}
                  width={baseMirror.width}
                  height={baseMirror.height}
                  radius={mirrorR}
                  dim={0}
                  transition={motions.card}
                />

                {/* Unmasked full-color app icon on every open window card (§3.5) */}
                {showBadge &&
                  (iconSrc ? (
                    <Image
                      src={iconSrc}
                      x={baseMirror.x + badgeInset}
                      y={baseMirror.y + baseMirror.height - badgeSize - badgeInset}
                      width={badgeSize}
                      height={badgeSize}
                      fit="contain"
                      shadow={{ color: "#00000099", blur: 8, y: 2 }}
                      interactive={false}
                      transition={motions.card}
                    />
                  ) : (
                    <Icon
                      src={fallbackWindowIcon}
                      x={baseMirror.x + badgeInset}
                      y={baseMirror.y + baseMirror.height - badgeSize - badgeInset}
                      size={Math.max(14, badgeSize - 2)}
                      tint={color.text}
                      interactive={false}
                    />
                  ))}

                {/* Dock layer indicator badge (top-left pill: amber Pin for On-Top, sage Display for Desktop) */}
                {showDockPill && dockInfo && (
                  <Rect
                    x={baseMirror.x + badgeInset}
                    y={baseMirror.y + badgeInset}
                    width={dockPillW}
                    height={dockPillH}
                    radius={radius.pill}
                    fill={color.matte}
                    border={{ width: 1, color: dockTint }}
                    shadow={elevation.window}
                    interactive={false}
                    transition={motions.card}
                  >
                    <Icon
                      src={dockInfo.layer === "ontop" ? dockOntopIcon : dockDesktopIcon}
                      x={dockPillLabeled ? 6 : 5}
                      y={5}
                      size={12}
                      tint={dockTint}
                      interactive={false}
                    />
                    {dockPillLabeled && (
                      <Text
                        x={21}
                        y={4}
                        width={dockPillW - 26}
                        maxLines={1}
                        font={type.mono}
                        size={10}
                        weight={600}
                        color={dockTint}
                        interactive={false}
                      >
                        {dockInfo.layer === "ontop" ? "On-Top" : "Desktop"}
                      </Text>
                    )}
                  </Rect>
                )}

                {/* List sidebar row metadata: fixed-column app icon + title + workspace number */}
                {layout === "list" && base.width >= 110 && (() => {
                  const pad = Math.min(6, base.height * 0.12);
                  const thumbColW = Math.max(1, Math.min(base.width * 0.36, (base.height - pad * 2) * 1.65));
                  const metaX = pad + thumbColW + space.sm;
                  const textX = metaX + 24;
                  const textW = Math.max(12, base.width - textX - space.sm - (showClose ? closeSize + 8 : 0));
                  return (
                    <>
                      {iconSrc ? (
                        <Image
                          src={iconSrc}
                          x={metaX}
                          y={(base.height - 18) / 2}
                          width={18}
                          height={18}
                          fit="contain"
                          interactive={false}
                        />
                      ) : (
                        <Icon
                          src={fallbackWindowIcon}
                          x={metaX}
                          y={(base.height - 16) / 2}
                          size={16}
                          tint={color.textSecondary}
                          interactive={false}
                        />
                      )}
                      <Text
                        x={textX}
                        y={base.height >= 42 ? base.height / 2 - 14 : (base.height - 16) / 2}
                        width={textW}
                        maxLines={1}
                        {...type.caption}
                        weight={active ? 600 : 500}
                        color={active ? color.text : color.textSecondary}
                        interactive={false}
                      >
                        {title}
                      </Text>
                      {base.height >= 42 && (dockInfo || wsIndex > 0) && (
                        <Text
                          x={textX}
                          y={base.height / 2 + 2}
                          width={textW}
                          maxLines={1}
                          font={type.mono}
                          size={11}
                          weight={500}
                          color={dockInfo ? dockTint : color.textMuted}
                          interactive={false}
                        >
                          {dockInfo
                            ? dockInfo.layer === "ontop"
                              ? "On-Top Dock"
                              : "Desktop Dock"
                            : `WS ${wsIndex}`}
                        </Text>
                      )}
                    </>
                  );
                })()}

                {showClose && (
                  <CloseBadge
                    x={base.width - closeSize - closeInset}
                    y={layout === "list" ? Math.round((base.height - closeSize) / 2) : closeInset}
                    size={closeSize}
                    tokens={tokens}
                    reduceMotion={reduceMotion}
                    onClose={() => closeWindow(id)}
                  />
                )}

                {caption > 0 && (
                  <Text
                    x={space.sm}
                    y={base.height - caption + 4}
                    width={Math.max(1, base.width - space.sm * 2)}
                    maxLines={1}
                    align="center"
                    {...type.caption}
                    weight={active ? 600 : 500}
                    color={active ? color.text : color.textSecondary}
                    interactive={false}
                    transition={motions.card}
                  >
                    {title}
                  </Text>
                )}
              </Rect>
            </Fragment>
          );
        })}

        {/* Compact layout active window title inside the glass tray */}
        {layout === "compact" && compactBounds && current && showTitles && (
          <Text
            x={compactBounds.left}
            y={compactBounds.bottom + space.sm + 2}
            width={Math.max(1, compactBounds.right - compactBounds.left)}
            align="center"
            maxLines={1}
            {...type.label}
            color={color.text}
            interactive={false}
          >
            {current.title || current.appId}
          </Text>
        )}

        {/* Empty state */}
        {!n && (
          <Text
            y={room.y + room.height / 2 - 10}
            width={W}
            align="center"
            {...type.body}
            color={color.textSecondary}
            interactive={false}
          >
            {query
              ? "No matching windows"
              : mode === "switcher"
                ? "No windows in this scope"
                : "No open windows"}
          </Text>
        )}

        {/* Bottom floating concentric control dock */}
        {(() => {
          const layoutPillW = 122;
          const rightPillW = mode === "overview" && onToggleApps ? 94 : 128;
          const indexText = current ? `${selected + 1}/${n}` : "";
          const indexPillW = Math.max(38, indexText.length * 7 + 14);
          const infoStartX = layoutPillW + 22;
          const titleX = infoStartX + 28 + indexPillW + 8;
          const titleW = Math.max(40, footerW - titleX - rightPillW - 18);
          return (
            <Rect
              x={Math.round((W - footerW) / 2)}
              y={H - footerH - space.lg}
              width={footerW}
              height={footerH}
              radius={radius.pill}
              fill={chromeFill}
              blur={nestedBlur}
              border={border}
              shadow={elevation.popup}
            >
              <ChromePill
                x={5}
                y={5}
                width={layoutPillW}
                height={34}
                tokens={tokens}
                reduceMotion={reduceMotion}
                press={(e) => onCycleLayout(e?.button === 273 ? -1 : 1)}
              >
                <Icon
                  src="/usr/share/icons/Adwaita/symbolic/actions/view-dual-symbolic.svg"
                  x={12}
                  y={9}
                  size={16}
                  tint={color.accent}
                  interactive={false}
                />
                <Text
                  x={34}
                  y={8}
                  width={layoutPillW - 44}
                  maxLines={1}
                  {...type.caption}
                  weight={600}
                  color={color.text}
                  interactive={false}
                >
                  {label(layout)}
                </Text>
              </ChromePill>

              <Rect
                x={layoutPillW + 13}
                y={13}
                width={1}
                height={18}
                fill={color.borderSubtle}
                interactive={false}
              />

              {current ? (
                <>
                  {activeIcon ? (
                    <Image
                      src={activeIcon}
                      x={infoStartX}
                      y={12}
                      width={20}
                      height={20}
                      fit="contain"
                      interactive={false}
                    />
                  ) : (
                    <Icon
                      src={fallbackWindowIcon}
                      x={infoStartX + 1}
                      y={13}
                      size={18}
                      tint={color.textSecondary}
                      interactive={false}
                    />
                  )}
                  <Rect
                    x={infoStartX + 28}
                    y={11}
                    width={indexPillW}
                    height={22}
                    radius={radius.pill}
                    fill={color.surface}
                    border={hairline}
                    interactive={false}
                  >
                    <Text
                      y={3}
                      width={indexPillW}
                      align="center"
                      font={type.mono}
                      size={11}
                      weight={500}
                      color={color.textSecondary}
                      interactive={false}
                    >
                      {indexText}
                    </Text>
                  </Rect>
                  <Text
                    x={titleX}
                    y={13}
                    width={titleW}
                    maxLines={1}
                    {...type.label}
                    color={color.text}
                    interactive={false}
                  >
                    {`${showTitles ? current.title || current.appId : current.appId}${
                      current.dock ? (current.dock.layer === "ontop" ? " · On-Top" : " · Desktop") : ""
                    }`}
                  </Text>
                </>
              ) : (
                <Text
                  x={infoStartX}
                  y={14}
                  width={Math.max(40, footerW - infoStartX - rightPillW - 18)}
                  maxLines={1}
                  {...type.caption}
                  color={color.textMuted}
                  interactive={false}
                >
                  Press [ or ] to switch layout
                </Text>
              )}

              {mode === "overview" && onToggleApps ? (
                <ChromePill
                  x={footerW - rightPillW - 5}
                  y={5}
                  width={rightPillW}
                  height={34}
                  tokens={tokens}
                  reduceMotion={reduceMotion}
                  press={onToggleApps}
                >
                  <Icon
                    src={appsGridIcon}
                    x={14}
                    y={10}
                    size={14}
                    tint={color.textSecondary}
                    interactive={false}
                  />
                  <Text
                    x={34}
                    y={8}
                    width={rightPillW - 44}
                    maxLines={1}
                    {...type.caption}
                    weight={600}
                    color={color.text}
                    interactive={false}
                  >
                    Apps
                  </Text>
                </ChromePill>
              ) : (
                <Text
                  x={footerW - rightPillW - 10}
                  y={15}
                  width={rightPillW}
                  align="end"
                  font={type.mono}
                  size={11}
                  weight={500}
                  color={color.textMuted}
                  interactive={false}
                >
                  Tab · ↵ Switch
                </Text>
              )}
            </Rect>
          );
        })()}
      </Group>
    </>
  );
}
