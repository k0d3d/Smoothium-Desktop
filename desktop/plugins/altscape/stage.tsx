import { Fragment, useMemo, useRef, useState } from "react";
import {
  Group,
  Image,
  Mirror,
  Rect,
  Text,
  close as closeWindow,
  scale,
  type StageDragEvent,
  type StagePointerEvent,
} from "smoothium";
import { Icon } from "smoothium/ui";
import type { OverlayProps } from "../../shell/Plugins.js";
import {
  cells,
  dropWorkspace,
  hoverSelects,
  ordered,
  panels,
  project,
  slice,
  type DropTarget,
  type Layout,
  type Rect as BoxRect,
  type Scope,
  type WindowItem,
} from "../../policy/altscape.js";
import { dragMoved } from "../../policy/activities.js";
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

const scopeNames = {
  all: "All workspaces",
  current: "This workspace",
  other: "Other workspaces",
} as const;

const fallbackWindowIcon =
  "/usr/share/icons/Adwaita/symbolic/apps/preferences-system-windows-symbolic.svg";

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
  onCycleLayout: (delta: number) => void;
  onNextScope?: () => void;
  onSelectWorkspace: (id: number, isEmptyLast: boolean) => void;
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
    query,
    selected,
    turn,
    settings,
    tokens,
    Action,
    form,
    reduceMotion,
    onSelect,
    onStep,
    onActivate,
    onClose,
    onCycleLayout,
    onNextScope,
    onSelectWorkspace,
    onToggleApps,
  } = props;

  const { blur, border, color, elevation, glassFill, hairline, radius, space, type } = tokens;
  const apps = useApplications();
  const [hovered, setHovered] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [dragGrab, setDragGrab] = useState<{ x: number; y: number } | null>(null);
  const [dropTargetWs, setDropTargetWs] = useState<number | null>(null);
  // Toggling a subpixel offset after a cancelled drag forces the compositor
  // to spring the card cleanly back from its dropped drag position.
  const [snapFlip, setSnapFlip] = useState<Record<number, number>>({});
  const lastPointer = useRef<{ x: number; y: number } | null>(null);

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

  const headerW = Math.min(W - space.xxl, 680);
  const small = H < 560;
  const tileH = small ? 48 : 68;
  const tileW = Math.min(tileH * 1.72, (W - space.xxl) / Math.max(1, ws.order.length) - space.sm);
  const topY = 16 + 48 + 12 + tileH;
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
    if (a.id === draggingId) return 1;
    if (b.id === draggingId) return -1;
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
  const panelCorner = radius.panel;
  const cardCorner = layout === "compact" || layout === "list" ? radius.control : radius.container;
  const scopeName =
    typeof scope === "number" ? `Workspace ${ws.order.indexOf(scope) + 1}` : scopeNames[scope];

  const rank = new Map(ws.stack.map((id, i) => [id, i]));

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

  function handleDrag(id: number, base: BoxRect, e: StageDragEvent) {
    if (draggingId !== id) {
      setDraggingId(id);
      setDragGrab({ x: e.grabX ?? base.width / 2, y: e.grabY ?? base.height / 2 });
    }
    const px = e.x + (e.grabX ?? base.width / 2);
    const py = e.y + (e.grabY ?? base.height / 2);
    const hit = dropWorkspace(dropTargets, px, py);
    if (hit !== dropTargetWs) setDropTargetWs(hit);
  }

  function handleDragEnd(id: number, workspaceId: number, base: BoxRect, e: StageDragEvent) {
    setDraggingId(null);
    setDragGrab(null);
    setDropTargetWs(null);
    if (!dragMoved(e, base.x, base.y)) {
      onActivate(id);
      return;
    }
    const px = e.x + (e.grabX ?? base.width / 2);
    const py = e.y + (e.grabY ?? base.height / 2);
    const hit = dropWorkspace(dropTargets, px, py);
    if (hit !== null && hit !== workspaceId && ws.move) {
      ws.move(id, hit);
    }
    // Nudge the card's React x/y prop by 0.001px so Smoothium springs it cleanly
    // from its released drag position into its target slot without remounting.
    setSnapFlip((prev) => ({ ...prev, [id]: ((prev[id] ?? 0) + 1) % 2 }));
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
  const dropHint =
    draggingId !== null
      ? dropWsIndex >= 0
        ? dropWsIndex === ws.order.length - 1 && !windows.some((w) => w.workspace === dropTargetWs)
          ? "Release to move to new workspace"
          : `Release to move to Workspace ${dropWsIndex + 1}`
        : "Drag onto any workspace to move"
      : null;

  return (
    <>
      <Rect
        width={W}
        height={H}
        fill={scrimFill}
        blur={fullBlur || undefined}
        onPointerDown={onClose}
        onWheel={(e) => {
          const d = Math.sign(e.delta);
          if (d !== 0) onStep(d);
        }}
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
        {/* Top floating search & scope header */}
        <Rect
          x={(W - headerW) / 2}
          y={space.lg}
          width={headerW}
          height={48}
          radius={panelCorner}
          fill={chromeFill}
          blur={nestedBlur}
          border={query ? { width: 1, color: color.accent } : border}
          shadow={elevation.rail}
          transition={motions.paint}
        >
          <Icon
            src="/usr/share/icons/Adwaita/symbolic/actions/system-search-symbolic.svg"
            x={space.lg}
            y={16}
            size={16}
            tint={query ? color.accent : color.textSecondary}
            interactive={false}
          />
          <Text
            x={42}
            y={15}
            width={Math.max(48, headerW - (mode === "switcher" ? 316 : 256))}
            maxLines={1}
            {...type.label}
            color={dropHint ? color.text : query ? color.text : color.textSecondary}
            interactive={false}
          >
            {dropHint || query || "Type to filter windows…"}
          </Text>
          <Text
            x={headerW - (mode === "switcher" ? 268 : 204)}
            y={16}
            width={88}
            align="end"
            font={type.mono}
            size={12}
            weight={500}
            lineHeight={1.2}
            color={color.textSecondary}
            interactive={false}
          >
            {n} {n === 1 ? "window" : "windows"}
          </Text>
          {mode === "switcher" && onNextScope ? (
            <Action x={headerW - 172} y={4} width={164} height={40} press={onNextScope}>
              <Text
                x={8}
                y={12}
                width={122}
                maxLines={1}
                align="center"
                {...type.caption}
                color={color.text}
                interactive={false}
              >
                {scopeName}
              </Text>
              <Text
                x={132}
                y={13}
                width={26}
                align="end"
                font={type.mono}
                size={11}
                weight={500}
                color={color.textMuted}
                interactive={false}
              >
                F2
              </Text>
            </Action>
          ) : (
            <Text
              x={headerW - 108}
              y={16}
              width={92}
              align="end"
              font={type.mono}
              size={11}
              weight={500}
              color={color.textMuted}
              interactive={false}
            >
              Esc  Close
            </Text>
          )}
        </Rect>

        {/* Live workspace strip (also acts as magnetic drop targets for dragged windows) */}
        {stripTiles.map(({ id, index: i, box }) => {
          const members =
            mode === "switcher"
              ? ordered(windows, ws.stack, ws.active, id).reverse()
              : windows
                  .filter((w) => w.workspace === id)
                  .sort((a, b) => (rank.get(b.id) ?? 0) - (rank.get(a.id) ?? 0));
          const plus = !members.length && i === ws.order.length - 1;
          const lit =
            mode === "switcher"
              ? scope === id || (typeof scope !== "number" && id === ws.active)
              : id === ws.active;
          const isDrop = draggingId !== null && dropTargetWs === id;
          return (
            <Rect
              key={id}
              x={box.x}
              y={box.y}
              width={box.width}
              height={box.height}
              originX={0.5}
              originY={0.5}
              radius={radius.container}
              fill={
                isDrop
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
                isDrop
                  ? { width: 2, color: color.accent }
                  : lit
                    ? { width: 1.5, color: color.accent }
                    : draggingId !== null
                      ? { width: 1, color: color.textMuted }
                      : border
              }
              shadow={isDrop ? elevation.popup : elevation.window}
              transform={[scale(isDrop && !reduceMotion ? 1.06 : 1)]}
              cursor="pointer"
              clip
              transition={{ default: motions.paint, transform: motions.card }}
              onPointerDown={() => onSelectWorkspace(id, plus)}
            >
              {members.map((w) => (
                <Mirror
                  key={w.id}
                  window={w.id}
                  radius={3}
                  {...project({ x: 4, y: 4, width: box.width - 8, height: box.height - 8 }, w.frame)}
                />
              ))}
              {plus ? (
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
              ) : (
                <Rect
                  x={6}
                  y={6}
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
              )}
            </Rect>
          );
        })}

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
                  onPointerDown={() => onSelectWorkspace(p.id, false)}
                />
              </Group>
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
          const isDragging = draggingId === id;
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
            isDragging && dragGrab ? (dragGrab.x - base.width / 2) * (1 - totalScale) : 0;
          const dragTy =
            isDragging && dragGrab ? (dragGrab.y - base.height / 2) * (1 - totalScale) : 0;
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
          const bump = (snapFlip[id] ?? 0) * 0.001;
          const wsIndex = ws.order.indexOf(cardWs) + 1;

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
                onDrag={canDrag ? (e) => handleDrag(id, base, e) : undefined}
                onDragEnd={canDrag ? (e) => handleDragEnd(id, cardWs, base, e) : undefined}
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

                {/* List sidebar row metadata: fixed-column app icon + title + workspace number */}
                {layout === "list" && base.width >= 110 && (() => {
                  const pad = Math.min(6, base.height * 0.12);
                  const thumbColW = Math.max(1, Math.min(base.width * 0.36, (base.height - pad * 2) * 1.65));
                  const metaX = pad + thumbColW + space.sm;
                  const textX = metaX + 24;
                  const textW = Math.max(12, base.width - textX - space.sm);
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
                      {base.height >= 42 && wsIndex > 0 && (
                        <Text
                          x={textX}
                          y={base.height / 2 + 2}
                          width={textW}
                          maxLines={1}
                          font={type.mono}
                          size={11}
                          weight={500}
                          color={color.textMuted}
                          interactive={false}
                        >
                          WS {wsIndex}
                        </Text>
                      )}
                    </>
                  );
                })()}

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

        {/* Bottom floating control bar with active window app icon */}
        <Rect
          x={(W - headerW) / 2}
          y={H - footerH - space.lg}
          width={headerW}
          height={footerH}
          radius={panelCorner}
          fill={chromeFill}
          blur={nestedBlur}
          border={border}
          shadow={elevation.rail}
        >
          <Action x={space.xs} y={2} width={140} height={40} press={() => onCycleLayout(1)}>
            <Icon
              src="/usr/share/icons/Adwaita/symbolic/actions/view-dual-symbolic.svg"
              x={space.md}
              y={12}
              size={16}
              tint={color.accent}
              interactive={false}
            />
            <Text
              x={34}
              y={12}
              width={96}
              maxLines={1}
              {...type.caption}
              color={color.text}
              interactive={false}
            >
              {label(layout)}
            </Text>
          </Action>

          {current && (
            <>
              {activeIcon ? (
                <Image
                  src={activeIcon}
                  x={154}
                  y={12}
                  width={20}
                  height={20}
                  fit="contain"
                  interactive={false}
                />
              ) : (
                <Icon
                  src={fallbackWindowIcon}
                  x={155}
                  y={13}
                  size={18}
                  tint={color.textSecondary}
                  interactive={false}
                />
              )}
              <Text
                x={182}
                y={14}
                width={38}
                font={type.mono}
                size={12}
                weight={500}
                color={color.textSecondary}
                interactive={false}
              >
                {selected + 1}/{n}
              </Text>
              <Text
                x={224}
                y={13}
                width={Math.max(1, headerW - (mode === "switcher" ? 392 : 332))}
                maxLines={1}
                {...type.label}
                color={color.text}
                interactive={false}
              >
                {showTitles ? current.title || current.appId : current.appId}
              </Text>
            </>
          )}

          {mode === "overview" && onToggleApps ? (
            <Action x={headerW - 96} y={2} width={92} height={40} press={onToggleApps}>
              <Text
                y={12}
                width={92}
                align="center"
                {...type.caption}
                color={color.text}
                interactive={false}
              >
                Apps  ›
              </Text>
            </Action>
          ) : (
            <Text
              x={headerW - 160}
              y={15}
              width={144}
              align="end"
              font={type.mono}
              size={11}
              weight={500}
              color={color.textMuted}
              interactive={false}
            >
              Tab Next · ↵ Switch
            </Text>
          )}
        </Rect>
      </Group>
    </>
  );
}
