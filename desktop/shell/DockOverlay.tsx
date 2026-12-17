import { useRef, useState } from "react";
import {
  Group,
  Mirror,
  Rect,
  Screen,
  Text,
  instant,
  scale,
  tween,
  useKeyboardGrab,
  type OutputInfo,
  type Rectangle,
  type StageDragEvent,
  type StagePointerEvent,
  type StageWheelEvent,
  type WindowInfo,
} from "smoothium";
import { Icon } from "smoothium/ui";
import {
  dockLayerLabel,
  resolveZoneBox,
  zonesForOutput,
  type DockAssignment,
  type DockZone,
} from "../policy/dockZones.js";
import { theme } from "../settings.js";
import { border, color, easing, elevation, glassFill, hairline, radius, type, blur } from "../ui/tokens.js";

const ICON_UNDOCK = "/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg";
const ICON_SWITCH_LAYER = "/usr/share/icons/Adwaita/symbolic/actions/view-pin-symbolic.svg";

const MIN_OPACITY = 0.25;
const MAX_OPACITY = 1;

function clampOpacity(value: number): number {
  return Math.round(Math.max(MIN_OPACITY, Math.min(MAX_OPACITY, value)) * 100) / 100;
}

/**
 * Slim 28px Smoked Glass tab/header bar anchored above each occupied Dock Zone.
 * - Left section: layer indicator + clickable stacked window tabs + draggable strip to move/tear off.
 * - Right section (sibling, never inside draggable ancestor): Opacity dial + Layer flip + Undock.
 */
export function DockZoneHeader({
  zone,
  header,
  windowIds,
  activeId,
  windows,
  focused,
  opacity,
  snapBump,
  onSelectTab,
  onOpacity,
  onUndock,
  onFlipLayer,
  onHeaderDragStart,
  onHeaderDrag,
  onHeaderDragEnd,
}: {
  zone: DockZone;
  header: Rectangle;
  windowIds: readonly number[];
  activeId: number;
  windows: readonly WindowInfo[];
  focused: boolean;
  opacity: number;
  snapBump: number;
  onSelectTab: (id: number) => void;
  onOpacity: (id: number, opacity: number) => void;
  onUndock: (id: number) => void;
  onFlipLayer: (id: number) => void;
  onHeaderDragStart: (id: number, e: StageDragEvent) => void;
  onHeaderDrag: (id: number, e: StageDragEvent) => void;
  onHeaderDragEnd: (id: number, e: StageDragEvent) => void;
}) {
  const [hoverUndock, setHoverUndock] = useState(false);
  const [hoverFlip, setHoverFlip] = useState(false);
  const [hoverDial, setHoverDial] = useState(false);
  const scrubbing = useRef(false);
  const pressedTab = useRef<number | null>(null);

  const isOntop = zone.layer === "ontop";
  const layerAccent = isOntop ? color.accent : color.success;
  const showDial = header.width >= 240;
  const dialW = showDial ? 86 : 0;
  const rightControlsW = 56 + (showDial ? dialW + 4 : 0);
  const dragStripW = Math.max(64, header.width - rightControlsW);
  const tabsStartX = 22;
  const tabsAvailW = Math.max(40, dragStripW - tabsStartX - 4);
  const count = windowIds.length;
  const tabGap = 4;
  const tabW = Math.max(
    40,
    Math.floor((tabsAvailW - tabGap * Math.max(0, count - 1)) / Math.max(1, count)),
  );

  const safeOpacity = clampOpacity(opacity);
  const pct = Math.round(safeOpacity * 100);
  const ratio = (safeOpacity - MIN_OPACITY) / (MAX_OPACITY - MIN_OPACITY);
  const trackX = 6;
  const trackW = 40;
  const thumbX = Math.round(trackX + ratio * trackW);

  function applyPointerOpacity(e: StagePointerEvent) {
    const t = Math.max(0, Math.min(1, (e.localX - trackX) / trackW));
    onOpacity(activeId, clampOpacity(MIN_OPACITY + t * (MAX_OPACITY - MIN_OPACITY)));
  }

  function handleDialWheel(e: StageWheelEvent) {
    const dir = e.discrete ? -Math.sign(e.discrete) : -Math.sign(e.delta);
    if (!dir) return;
    onOpacity(activeId, clampOpacity(safeOpacity + dir * 0.05));
  }

  return (
    <Group
      x={header.x}
      y={header.y}
      width={header.width}
      height={header.height}
    >
      {/* Smoked Glass bar frame */}
      <Rect
        width={header.width}
        height={header.height}
        radius={radius.control}
        fill={glassFill}
        blur={blur || undefined}
        border={focused ? { width: 1, color: layerAccent } : border}
        shadow={elevation.window}
        interactive={false}
      />

      {/* Left draggable strip: grab to move window to another dock zone or tear off to workspace */}
      <Rect
        x={snapBump}
        y={0}
        width={dragStripW}
        height={header.height}
        fill="transparent"
        cursor="grab"
        draggable
        onDragStart={(e) => onHeaderDragStart(pressedTab.current ?? activeId, e)}
        onDrag={(e) => onHeaderDrag(pressedTab.current ?? activeId, e)}
        onDragEnd={(e) => {
          const targetId = pressedTab.current ?? activeId;
          pressedTab.current = null;
          onHeaderDragEnd(targetId, e);
        }}
      >
        {/* Layer indicator dot */}
        <Rect
          x={8}
          y={Math.round((header.height - 8) / 2)}
          width={8}
          height={8}
          radius={radius.pill}
          fill={layerAccent}
          interactive={false}
        />

        {/* Stacked window tabs */}
        {windowIds.map((id, i) => {
          const w = windows.find((item) => item.id === id);
          const active = id === activeId;
          const label = (w?.title || w?.appId || `Window ${id}`).trim();
          return (
            <Rect
              key={id}
              x={tabsStartX + i * (tabW + tabGap)}
              y={3}
              width={tabW}
              height={header.height - 6}
              radius={radius.micro}
              fill={active ? color.surfaceHover : "transparent"}
              border={active ? hairline : undefined}
              cursor="pointer"
              onPointerDown={(e) => {
                e.stopPropagation();
                pressedTab.current = id;
                onSelectTab(id);
              }}
              onPointerUp={() => {
                pressedTab.current = null;
              }}
            >
              <Text
                x={6}
                y={4}
                width={Math.max(16, tabW - 12)}
                {...type.micro}
                color={active ? color.text : color.textMuted}
                maxLines={1}
                interactive={false}
              >
                {label}
              </Text>
            </Rect>
          );
        })}
      </Rect>

      {/* Compact Opacity Dial (click/drag track, scroll wheel, or click % to quick-toggle 100% <-> 65%) */}
      {showDial && (
        <Rect
          x={header.width - 56 - dialW}
          y={3}
          width={dialW}
          height={header.height - 6}
          radius={radius.micro}
          fill={hoverDial ? color.surfaceHover : color.surface}
          border={hoverDial ? { width: 1, color: color.border } : hairline}
          cursor="ew-resize"
          onPointerEnter={() => setHoverDial(true)}
          onPointerLeave={() => {
            setHoverDial(false);
            scrubbing.current = false;
          }}
          onWheel={handleDialWheel}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.localX >= trackX + trackW + 4) {
              onOpacity(activeId, safeOpacity < 0.99 ? 1 : 0.65);
              return;
            }
            scrubbing.current = true;
            applyPointerOpacity(e);
          }}
          onPointerMove={(e) => {
            if (!scrubbing.current) return;
            e.stopPropagation();
            applyPointerOpacity(e);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            scrubbing.current = false;
          }}
        >
          {/* Slider track */}
          <Rect
            x={trackX}
            y={9}
            width={trackW}
            height={4}
            radius={radius.pill}
            fill={color.border}
            interactive={false}
          />
          {/* Active filled bar */}
          <Rect
            x={trackX}
            y={9}
            width={Math.max(4, Math.round(ratio * trackW))}
            height={4}
            radius={radius.pill}
            fill={layerAccent}
            interactive={false}
          />
          {/* Precision thumb dot */}
          <Rect
            x={Math.max(trackX - 2, Math.min(trackX + trackW - 6, thumbX - 4))}
            y={7}
            width={8}
            height={8}
            radius={radius.pill}
            fill={color.text}
            interactive={false}
          />
          {/* Live percentage readout */}
          <Text
            x={trackX + trackW + 3}
            y={5}
            width={34}
            align="end"
            font={type.mono}
            size={10}
            weight={500}
            color={pct < 100 ? layerAccent : color.textSecondary}
            maxLines={1}
            interactive={false}
          >
            {`${pct}%`}
          </Text>
        </Rect>
      )}

      {/* Switch layer button (Desktop <-> On-Top) */}
      <Rect
        x={header.width - 52}
        y={3}
        width={22}
        height={header.height - 6}
        radius={radius.micro}
        fill={hoverFlip ? color.surfaceHover : "transparent"}
        cursor="pointer"
        onPointerEnter={() => setHoverFlip(true)}
        onPointerLeave={() => setHoverFlip(false)}
        onPointerDown={(e) => {
          e.stopPropagation();
          onFlipLayer(activeId);
        }}
      >
        <Icon
          src={ICON_SWITCH_LAYER}
          x={5}
          y={5}
          size={12}
          tint={hoverFlip ? color.accent : layerAccent}
          interactive={false}
        />
      </Rect>

      {/* Undock button */}
      <Rect
        x={header.width - 26}
        y={3}
        width={22}
        height={header.height - 6}
        radius={radius.micro}
        fill={hoverUndock ? `${color.danger}2B` : "transparent"}
        cursor="pointer"
        onPointerEnter={() => setHoverUndock(true)}
        onPointerLeave={() => setHoverUndock(false)}
        onPointerDown={(e) => {
          e.stopPropagation();
          onUndock(activeId);
        }}
      >
        <Icon
          src={ICON_UNDOCK}
          x={5}
          y={5}
          size={12}
          tint={hoverUndock ? color.danger : color.textSecondary}
          interactive={false}
        />
      </Rect>
    </Group>
  );
}

export interface DockDragState {
  windowId: number;
  sourceOutput: string;
  /** Zone being dragged out of (stays subdued while other zones fade in). */
  sourceZoneId?: string;
  /** Progressive 0..1 distance-driven reveal progress. */
  reveal: number;
  /** Pointer coordinates in global compositor space. */
  globalX: number;
  globalY: number;
  /** Hovered target zone (if any). */
  hovered: { output: string; zone: DockZone } | null;
}

/**
 * Full-screen Dock Zone Drop Overlay shown only once a drag passes the click
 * deadzone, fading other dock zones in progressively with drag distance.
 */
export function DockDropOverlay({
  outputs,
  zones,
  docked,
  drag,
  onCancel,
}: {
  outputs: readonly OutputInfo[];
  zones: readonly DockZone[];
  docked: Readonly<Record<number, DockAssignment>> | undefined;
  drag: DockDragState;
  onCancel: () => void;
}) {
  const activeReveal = Math.max(0, Math.min(1, drag.reveal));
  useKeyboardGrab(
    activeReveal > 0
      ? (ev) => {
          if (!ev.pressed || ev.repeat) return;
          if (ev.key === "Escape") onCancel();
        }
      : null,
  );

  if (activeReveal <= 0) return null;

  const mirrorOpacity = Math.min(0.88, activeReveal * 1.65);
  const mirrorScale = theme.reduceMotion ? 1 : 0.88 + 0.12 * Math.min(1, activeReveal * 1.4);
  const otherZoneScale = theme.reduceMotion ? 1 : 0.96 + 0.04 * activeReveal;
  const smoothMotion = theme.reduceMotion ? instant : tween(0.09, easing.snappy);

  return (
    <>
      {outputs.map((output) => {
        const outZones = zonesForOutput(zones, output.name);
        const localX = drag.globalX - output.x;
        const localY = drag.globalY - output.y;
        const pointerHere =
          localX >= 0 && localX <= output.width && localY >= 0 && localY <= output.height;
        const previewW = 240;
        const previewH = 150;
        const hoveredHere = drag.hovered?.output === output.name ? drag.hovered.zone : null;
        const hoveringOrigin =
          !!hoveredHere &&
          drag.sourceOutput === output.name &&
          drag.sourceZoneId === hoveredHere.id;
        return (
          <Screen key={`dock-drop:${output.name}`} output={output.name}>
            {/* Orphaned-drag failsafe backdrop: inactive during live manipulation, cancels on click if drag ever drops abnormally */}
            <Rect
              width={output.width}
              height={output.height}
              fill="#00000001"
              onPointerDown={() => onCancel()}
            />
            <Group width={output.width} height={output.height} interactive={false}>
              {/* Top instructional pill */}
              <Rect
                x={Math.round((output.width - 400) / 2)}
                y={12}
                width={400}
                height={32}
                radius={radius.pill}
                fill={color.matte}
                border={border}
                shadow={elevation.popup}
                opacity={activeReveal}
                transition={smoothMotion}
                interactive={false}
              >
                <Text
                  y={8}
                  width={400}
                  align="center"
                  {...type.caption}
                  color={color.text}
                  interactive={false}
                >
                  {hoveredHere
                    ? hoveringOrigin
                      ? `Release to keep in ${hoveredHere.label} · Drag further to move or undock`
                      : `Drop to dock · ${hoveredHere.label} (${dockLayerLabel(hoveredHere.layer)})`
                    : "Drop onto a Desktop or On-Top zone · Outside to undock · Esc to cancel"}
                </Text>
              </Rect>

              {outZones.map((zone) => {
                const resolved = resolveZoneBox(zone, output.workArea);
                const isSource = drag.sourceOutput === output.name && drag.sourceZoneId === zone.id;
                const isHovered = hoveredHere?.id === zone.id;
                const isOntop = zone.layer === "ontop";
                const stackCount = Object.values(docked ?? {}).filter(
                  (d) => d.output === output.name && d.zoneId === zone.id && d.layer === zone.layer,
                ).length;
                const accentHex = isOntop ? color.accent : color.success;
                const fillHex = isHovered && !isSource ? `${accentHex}36` : `${accentHex}16`;
                const zoneOpacity = isSource
                  ? activeReveal * (isHovered ? 0.55 : 0.28)
                  : isHovered
                    ? Math.max(0.92, activeReveal)
                    : activeReveal;
                const zScale = isSource ? 1 : isHovered && !theme.reduceMotion ? 1.01 : otherZoneScale;
                return (
                  <Rect
                    key={zone.id}
                    x={resolved.outer.x}
                    y={resolved.outer.y}
                    width={resolved.outer.width}
                    height={resolved.outer.height}
                    originX={0.5}
                    originY={0.5}
                    radius={radius.container}
                    fill={fillHex}
                    opacity={zoneOpacity}
                    transform={[scale(zScale)]}
                    border={{
                      width: isHovered && !isSource ? 2 : 1,
                      color: isHovered && !isSource ? accentHex : `${accentHex}77`,
                    }}
                    transition={smoothMotion}
                    interactive={false}
                  >
                    <Rect
                      x={Math.round((resolved.outer.width - 190) / 2)}
                      y={Math.round((resolved.outer.height - 46) / 2)}
                      width={190}
                      height={46}
                      radius={radius.control}
                      fill={color.matte}
                      border={{ width: 1, color: isHovered && !isSource ? accentHex : color.border }}
                      interactive={false}
                    >
                      <Text
                        y={7}
                        width={190}
                        align="center"
                        {...type.label}
                        color={isHovered && !isSource ? accentHex : color.text}
                        maxLines={1}
                        interactive={false}
                      >
                        {zone.label}
                      </Text>
                      <Text
                        y={25}
                        width={190}
                        align="center"
                        {...type.micro}
                        font={type.mono}
                        color={color.textSecondary}
                        maxLines={1}
                        interactive={false}
                      >
                        {isSource
                          ? "Current zone"
                          : `${dockLayerLabel(zone.layer)}${stackCount > 0 ? ` · Stack (${stackCount + 1})` : ""}`}
                      </Text>
                    </Rect>
                  </Rect>
                );
              })}

              {/* Floating live mirror following pointer */}
              {pointerHere && (
                <Rect
                  x={Math.round(localX - previewW / 2)}
                  y={Math.round(localY - previewH / 2)}
                  width={previewW}
                  height={previewH}
                  originX={0.5}
                  originY={0.5}
                  radius={radius.container}
                  border={{ width: 1.5, color: color.accent }}
                  shadow={elevation.popup}
                  opacity={mirrorOpacity}
                  transform={[scale(mirrorScale)]}
                  transition={{ default: smoothMotion, x: instant, y: instant }}
                  clip
                  interactive={false}
                >
                  <Mirror
                    window={drag.windowId}
                    width={previewW}
                    height={previewH}
                  />
                </Rect>
              )}
            </Group>
          </Screen>
        );
      })}
    </>
  );
}
