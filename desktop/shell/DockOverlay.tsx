import { useState } from "react";
import {
  Group,
  Mirror,
  Rect,
  Screen,
  Text,
  instant,
  tween,
  type OutputInfo,
  type Rectangle,
  type StageDragEvent,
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

/**
 * Slim 28px Smoked Glass tab/header bar anchored above each occupied Dock Zone.
 * - Single window: shows layer dot, window title, drag-to-move/tear-off handle, layer flip & undock buttons.
 * - Multiple stacked windows: shows clickable tabs so users switch between stacked apps in place.
 */
export function DockZoneHeader({
  zone,
  header,
  windowIds,
  activeId,
  windows,
  focused,
  onSelectTab,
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
  onSelectTab: (id: number) => void;
  onUndock: (id: number) => void;
  onFlipLayer: (id: number) => void;
  onHeaderDragStart: (id: number, e: StageDragEvent) => void;
  onHeaderDrag: (id: number, e: StageDragEvent) => void;
  onHeaderDragEnd: (id: number, e: StageDragEvent) => void;
}) {
  const [hoverUndock, setHoverUndock] = useState(false);
  const [hoverFlip, setHoverFlip] = useState(false);

  const isOntop = zone.layer === "ontop";
  const layerAccent = isOntop ? color.accent : color.textSecondary;
  const actionsW = 56; // flip-layer (24) + gap (4) + undock (24) + right pad (4)
  const tabsStartX = 22;
  const tabsAvailW = Math.max(48, header.width - tabsStartX - actionsW - 4);
  const count = windowIds.length;
  const tabGap = 4;
  const tabW = Math.max(44, Math.floor((tabsAvailW - tabGap * Math.max(0, count - 1)) / Math.max(1, count)));

  return (
    <Rect
      x={header.x}
      y={header.y}
      width={header.width}
      height={header.height}
      radius={radius.control}
      fill={glassFill}
      blur={blur || undefined}
      border={focused ? { width: 1, color: layerAccent } : border}
      shadow={elevation.window}
      cursor="grab"
      draggable
      onDragStart={(e) => onHeaderDragStart(activeId, e)}
      onDrag={(e) => onHeaderDrag(activeId, e)}
      onDragEnd={(e) => onHeaderDragEnd(activeId, e)}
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
              onSelectTab(id);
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
    </Rect>
  );
}

export interface DockDragState {
  windowId: number;
  sourceOutput: string;
  /** Pointer coordinates in global compositor space. */
  globalX: number;
  globalY: number;
  /** Hovered target zone (if any). */
  hovered: { output: string; zone: DockZone } | null;
}

/**
 * Full-screen Dock Zone Drop Overlay shown only while dragging a window from
 * the Window Action Menu's handlebar or a docked zone's header bar.
 */
export function DockDropOverlay({
  outputs,
  zones,
  docked,
  drag,
}: {
  outputs: readonly OutputInfo[];
  zones: readonly DockZone[];
  docked: Readonly<Record<number, DockAssignment>> | undefined;
  drag: DockDragState;
}) {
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
        return (
          <Screen key={`dock-drop:${output.name}`} output={output.name}>
            <Group width={output.width} height={output.height} interactive={false}>
              {/* Top instructional pill */}
              <Rect
                x={Math.round((output.width - 360) / 2)}
                y={12}
                width={360}
                height={32}
                radius={radius.pill}
                fill={color.matte}
                border={border}
                shadow={elevation.popup}
                interactive={false}
              >
                <Text
                  y={8}
                  width={360}
                  align="center"
                  {...type.caption}
                  color={color.text}
                  interactive={false}
                >
                  {drag.hovered?.output === output.name
                    ? `Drop to dock · ${drag.hovered.zone.label} (${dockLayerLabel(drag.hovered.zone.layer)})`
                    : "Drop onto a Desktop or On-Top zone · Outside to cancel/undock"}
                </Text>
              </Rect>

              {outZones.map((zone) => {
                const resolved = resolveZoneBox(zone, output.workArea);
                const isHovered =
                  drag.hovered?.output === output.name && drag.hovered.zone.id === zone.id;
                const isOntop = zone.layer === "ontop";
                const stackCount = Object.values(docked ?? {}).filter(
                  (d) => d.output === output.name && d.zoneId === zone.id && d.layer === zone.layer,
                ).length;
                const accentHex = isOntop ? color.accent : color.success;
                const fillHex = isHovered
                  ? `${accentHex}36`
                  : `${accentHex}16`;
                return (
                  <Rect
                    key={zone.id}
                    x={resolved.outer.x}
                    y={resolved.outer.y}
                    width={resolved.outer.width}
                    height={resolved.outer.height}
                    radius={radius.container}
                    fill={fillHex}
                    border={{
                      width: isHovered ? 2 : 1,
                      color: isHovered ? accentHex : `${accentHex}77`,
                    }}
                    transition={theme.reduceMotion ? instant : tween(0.12, easing.snappy)}
                    interactive={false}
                  >
                    <Rect
                      x={Math.round((resolved.outer.width - 190) / 2)}
                      y={Math.round((resolved.outer.height - 46) / 2)}
                      width={190}
                      height={46}
                      radius={radius.control}
                      fill={color.matte}
                      border={{ width: 1, color: isHovered ? accentHex : color.border }}
                      interactive={false}
                    >
                      <Text
                        y={7}
                        width={190}
                        align="center"
                        {...type.label}
                        color={isHovered ? accentHex : color.text}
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
                        {`${dockLayerLabel(zone.layer)}${stackCount > 0 ? ` · Stack (${stackCount + 1})` : ""}`}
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
                  radius={radius.container}
                  border={{ width: 1.5, color: color.accent }}
                  shadow={elevation.popup}
                  opacity={0.86}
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
