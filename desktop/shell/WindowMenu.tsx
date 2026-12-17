import { useState } from "react";
import {
  Group,
  Rect,
  Screen,
  Text,
  instant,
  scale,
  tween,
  useKeyboardGrab,
  type OutputInfo,
  type StageDragEvent,
  type WindowInfo,
} from "smoothium";
import { Icon } from "smoothium/ui";
import type { DockLayer } from "../policy/dockZones.js";
import { theme } from "../settings.js";
import { border, color, easing, elevation, glassFill, hairline, radius, space, type, blur } from "../ui/tokens.js";

const ICON_CAMERA = "/usr/share/icons/Adwaita/symbolic/devices/camera-photo-symbolic.svg";
const ICON_MAXIMIZE = "/usr/share/icons/Adwaita/symbolic/ui/window-maximize-symbolic.svg";
const ICON_RESTORE = "/usr/share/icons/Adwaita/symbolic/ui/window-restore-symbolic.svg";
const ICON_FULLSCREEN = "/usr/share/icons/Adwaita/symbolic/actions/view-fullscreen-symbolic.svg";
const ICON_TILE = "/usr/share/icons/Adwaita/symbolic/actions/view-grid-symbolic.svg";
const ICON_DOCK_ONTOP = "/usr/share/icons/Adwaita/symbolic/actions/view-pin-symbolic.svg";
const ICON_DOCK_DESKTOP = "/usr/share/icons/Adwaita/symbolic/devices/video-display-symbolic.svg";
const ICON_UNDOCK = "/usr/share/icons/Adwaita/symbolic/actions/go-up-symbolic.svg";
const ICON_CLOSE = "/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg";

export interface WindowMenuProps {
  output: OutputInfo;
  outputs: readonly OutputInfo[];
  x: number;
  y: number;
  win: WindowInfo;
  maximized: boolean;
  fullscreen: boolean;
  tiled: boolean;
  dockedLayer: DockLayer | null;
  workspaces: readonly number[];
  activeWorkspace: number;
  windowWorkspace: number;
  onClose: () => void;
  onScreenshot: () => void;
  onToggleMaximize: () => void;
  onToggleFullscreen: () => void;
  onToggleTile: () => void;
  onDockLayer: (layer: DockLayer) => void;
  onUndock: () => void;
  onMoveWorkspace: (workspace: number) => void;
  onMoveMonitor: (outputName: string) => void;
  onCloseWindow: () => void;
  onHandleDragStart: (globalX: number, globalY: number) => void;
  onHandleDrag: (globalX: number, globalY: number) => void;
  onHandleDragEnd: (globalX: number, globalY: number) => void;
}

function MenuItem({
  y,
  width,
  icon,
  label,
  shortcut,
  danger,
  accent,
  onPress,
}: {
  y: number;
  width: number;
  icon: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  accent?: boolean;
  onPress: () => void;
}) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const bg = held
    ? color.surfacePressed
    : hover
      ? danger
        ? `${color.danger}2B`
        : color.surfaceHover
      : "transparent";
  const fg = danger && hover ? color.danger : accent ? color.accent : color.text;
  const iconTint = danger && hover ? color.danger : accent ? color.accent : color.textSecondary;
  const innerW = width - space.sm * 2;
  return (
    <Rect
      x={space.sm}
      y={y}
      width={innerW}
      height={32}
      radius={radius.control}
      fill={bg}
      cursor="pointer"
      transition={held || theme.reduceMotion ? instant : tween(0.1, easing.snappy)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        setHeld(false);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        setHeld(true);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        setHeld(false);
        onPress();
      }}
    >
      <Icon src={icon} x={10} y={8} size={16} tint={iconTint} interactive={false} />
      <Text
        x={34}
        y={8}
        width={shortcut ? innerW - 104 : innerW - 44}
        {...type.label}
        color={fg}
        maxLines={1}
        interactive={false}
      >
        {label}
      </Text>
      {shortcut && (
        <Text
          x={innerW - 68}
          y={9}
          width={58}
          align="end"
          {...type.micro}
          font={type.mono}
          color={color.textMuted}
          maxLines={1}
          interactive={false}
        >
          {shortcut}
        </Text>
      )}
    </Rect>
  );
}

function PillChoice({
  x,
  y,
  width,
  label,
  active,
  onPress,
}: {
  x: number;
  y: number;
  width: number;
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <Rect
      x={x}
      y={y}
      width={width}
      height={24}
      radius={radius.micro}
      fill={active ? color.accent : hover ? color.surfaceHover : color.surface}
      border={active ? undefined : hairline}
      cursor="pointer"
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onPointerDown={(e) => {
        e.stopPropagation();
        onPress();
      }}
    >
      <Text
        y={5}
        width={width}
        align="center"
        {...type.micro}
        font={type.mono}
        color={active ? color.onAccent : color.text}
        maxLines={1}
        interactive={false}
      >
        {label}
      </Text>
    </Rect>
  );
}

export function WindowMenu(props: WindowMenuProps) {
  const {
    output,
    outputs,
    x,
    y,
    win,
    maximized,
    fullscreen,
    tiled,
    dockedLayer,
    workspaces,
    windowWorkspace,
    onClose,
    onScreenshot,
    onToggleMaximize,
    onToggleFullscreen,
    onToggleTile,
    onDockLayer,
    onUndock,
    onMoveWorkspace,
    onMoveMonitor,
    onCloseWindow,
    onHandleDragStart,
    onHandleDrag,
    onHandleDragEnd,
  } = props;

  const [draggingHandle, setDraggingHandle] = useState(false);
  const [handleHover, setHandleHover] = useState(false);

  useKeyboardGrab(
    draggingHandle
      ? null
      : (ev) => {
          if (!ev.pressed || ev.repeat) return;
          if (ev.key === "Escape") onClose();
        },
  );

  const width = 264;
  const showWorkspaces = workspaces.length > 1;
  const showMonitors = outputs.length > 1;

  // Compute menu height dynamically so every row stays on the 4px grid.
  let h = 48; // handlebar header
  h += 4; // divider + padding
  h += 32; // Window Screenshot
  h += 32; // Maximize / Restore
  h += 32; // Fullscreen
  if (!dockedLayer) h += 32; // Float / Tile
  h += 9; // divider
  if (dockedLayer) {
    h += 32; // Undock to Workspace
    h += 32; // Switch Layer (Desktop <-> On-Top)
  } else {
    h += 32; // Dock On Top
    h += 32; // Dock to Desktop
  }
  if (showWorkspaces) h += 46;
  if (showMonitors) h += 46;
  h += 9; // divider
  h += 32; // Close Window
  h += space.sm;

  const area = output.workArea;
  const menuX = Math.round(
    Math.max(area.x + space.sm, Math.min(x, area.x + area.width - width - space.sm)),
  );
  const menuY = Math.round(
    Math.max(area.y + space.sm, Math.min(y, area.y + area.height - h - space.sm)),
  );

  const handleW = width - space.xs * 2;
  const toGlobal = (e: StageDragEvent): [number, number] => [
    output.x + menuX + e.x + (e.grabX ?? handleW / 2),
    output.y + menuY + e.y + (e.grabY ?? 21),
  ];

  const title = (win.title || win.appId || "Window").trim();
  let curY = 52;

  return (
    <Screen output={output.name}>
      <Rect
        width={output.width}
        height={output.height}
        fill="#00000001"
        interactive={!draggingHandle}
        onPointerDown={() => onClose()}
      />
      <Group
        x={menuX}
        y={menuY}
        width={width}
        height={h}
        opacity={draggingHandle ? 0.01 : 1}
        initial={theme.reduceMotion ? undefined : { opacity: 0, transform: [scale(0.96)] }}
        transition={theme.reduceMotion ? instant : tween(0.14, easing.snappy)}
      >
        <Rect
          width={width}
          height={h}
          radius={radius.panel}
          fill={glassFill}
          blur={blur || undefined}
          border={border}
          shadow={elevation.popup}
        >
          {/* Draggable top handlebar — grab & drag to illuminate all Dock Zones */}
          <Rect
            x={space.xs}
            y={space.xs}
            width={handleW}
            height={42}
            radius={radius.container}
            fill={handleHover ? color.surfaceHover : color.surface}
            border={handleHover ? { width: 1, color: color.accent } : hairline}
            cursor={draggingHandle ? "grabbing" : "grab"}
            draggable
            onPointerEnter={() => setHandleHover(true)}
            onPointerLeave={() => setHandleHover(false)}
            onDragStart={(e) => {
              setDraggingHandle(true);
              const [gx, gy] = toGlobal(e);
              onHandleDragStart(gx, gy);
            }}
            onDrag={(e) => {
              const [gx, gy] = toGlobal(e);
              onHandleDrag(gx, gy);
            }}
            onDragEnd={(e) => {
              setDraggingHandle(false);
              const [gx, gy] = toGlobal(e);
              onHandleDragEnd(gx, gy);
            }}
          >
            {/* Tactile precision-steel grip pill */}
            <Rect
              x={Math.round((width - space.xs * 2 - 36) / 2)}
              y={5}
              width={36}
              height={4}
              radius={radius.pill}
              fill={handleHover ? color.accent : color.textMuted}
              interactive={false}
            />
            <Text
              x={10}
              y={13}
              width={width - space.xs * 2 - 20}
              align="center"
              {...type.caption}
              color={color.text}
              maxLines={1}
              interactive={false}
            >
              {title}
            </Text>
            <Text
              x={10}
              y={27}
              width={width - space.xs * 2 - 20}
              align="center"
              {...type.micro}
              color={handleHover ? color.accent : color.textMuted}
              maxLines={1}
              interactive={false}
            >
              Drag handle to dock zone
            </Text>
          </Rect>

          <Rect x={space.md} y={48} width={width - space.md * 2} height={1} fill={color.borderSubtle} interactive={false} />

          {/* Screenshot & standard window controls */}
          <MenuItem
            y={curY}
            width={width}
            icon={ICON_CAMERA}
            label="Take Window Screenshot"
            accent
            onPress={() => {
              onClose();
              onScreenshot();
            }}
          />
          {(() => {
            curY += 32;
            return null;
          })()}

          <MenuItem
            y={curY}
            width={width}
            icon={maximized ? ICON_RESTORE : ICON_MAXIMIZE}
            label={maximized ? "Restore" : "Maximize"}
            shortcut="Alt+F10"
            onPress={() => {
              onClose();
              onToggleMaximize();
            }}
          />
          {(() => {
            curY += 32;
            return null;
          })()}

          <MenuItem
            y={curY}
            width={width}
            icon={ICON_FULLSCREEN}
            label={fullscreen ? "Exit Fullscreen" : "Fullscreen"}
            shortcut="Super+F"
            onPress={() => {
              onClose();
              onToggleFullscreen();
            }}
          />
          {(() => {
            curY += 32;
            return null;
          })()}

          {!dockedLayer && (() => {
            const rowY = curY;
            curY += 32;
            return (
              <MenuItem
                y={rowY}
                width={width}
                icon={ICON_TILE}
                label={tiled ? "Float Window" : "Tile Window"}
                shortcut="Super+T"
                onPress={() => {
                  onClose();
                  onToggleTile();
                }}
              />
            );
          })()}

          {/* Dock Layer actions */}
          {(() => {
            const divY = curY + 4;
            curY += 9;
            return (
              <Rect
                x={space.md}
                y={divY}
                width={width - space.md * 2}
                height={1}
                fill={color.borderSubtle}
                interactive={false}
              />
            );
          })()}

          {dockedLayer ? (
            <>
              {(() => {
                const rowY = curY;
                curY += 32;
                return (
                  <MenuItem
                    y={rowY}
                    width={width}
                    icon={ICON_UNDOCK}
                    label="Undock to Workspace"
                    shortcut="Super+P"
                    onPress={() => {
                      onClose();
                      onUndock();
                    }}
                  />
                );
              })()}
              {(() => {
                const rowY = curY;
                curY += 32;
                const other: DockLayer = dockedLayer === "ontop" ? "desktop" : "ontop";
                return (
                  <MenuItem
                    y={rowY}
                    width={width}
                    icon={other === "ontop" ? ICON_DOCK_ONTOP : ICON_DOCK_DESKTOP}
                    label={other === "ontop" ? "Move to On-Top Dock" : "Move to Desktop Dock"}
                    onPress={() => {
                      onClose();
                      onDockLayer(other);
                    }}
                  />
                );
              })()}
            </>
          ) : (
            <>
              {(() => {
                const rowY = curY;
                curY += 32;
                return (
                  <MenuItem
                    y={rowY}
                    width={width}
                    icon={ICON_DOCK_ONTOP}
                    label="Dock On Top"
                    shortcut="Super+P"
                    onPress={() => {
                      onClose();
                      onDockLayer("ontop");
                    }}
                  />
                );
              })()}
              {(() => {
                const rowY = curY;
                curY += 32;
                return (
                  <MenuItem
                    y={rowY}
                    width={width}
                    icon={ICON_DOCK_DESKTOP}
                    label="Dock to Desktop"
                    shortcut="Super+⇧+P"
                    onPress={() => {
                      onClose();
                      onDockLayer("desktop");
                    }}
                  />
                );
              })()}
            </>
          )}

          {/* Workspace quick-move pills */}
          {showWorkspaces && (() => {
            const topY = curY + 4;
            curY += 46;
            const visible = workspaces.slice(0, 7);
            const pillW = Math.min(30, Math.floor((width - space.md * 2 - (visible.length - 1) * 4) / visible.length));
            return (
              <Group y={topY} width={width} height={42}>
                <Text x={space.md} y={0} width={width - space.md * 2} {...type.micro} color={color.textMuted} interactive={false}>
                  WORKSPACE
                </Text>
                {visible.map((wsId, i) => (
                  <PillChoice
                    key={wsId}
                    x={space.md + i * (pillW + 4)}
                    y={16}
                    width={pillW}
                    label={String(i + 1)}
                    active={!dockedLayer && wsId === windowWorkspace}
                    onPress={() => {
                      onClose();
                      onMoveWorkspace(wsId);
                    }}
                  />
                ))}
              </Group>
            );
          })()}

          {/* Monitor quick-move pills */}
          {showMonitors && (() => {
            const topY = curY + 4;
            curY += 46;
            const visible = outputs.slice(0, 3);
            const pillW = Math.floor((width - space.md * 2 - (visible.length - 1) * 4) / visible.length);
            return (
              <Group y={topY} width={width} height={42}>
                <Text x={space.md} y={0} width={width - space.md * 2} {...type.micro} color={color.textMuted} interactive={false}>
                  MONITOR
                </Text>
                {visible.map((out, i) => (
                  <PillChoice
                    key={out.name}
                    x={space.md + i * (pillW + 4)}
                    y={16}
                    width={pillW}
                    label={out.name}
                    active={out.name === output.name}
                    onPress={() => {
                      onClose();
                      onMoveMonitor(out.name);
                    }}
                  />
                ))}
              </Group>
            );
          })()}

          {/* Close Window */}
          {(() => {
            const divY = curY + 4;
            curY += 9;
            return (
              <Rect
                x={space.md}
                y={divY}
                width={width - space.md * 2}
                height={1}
                fill={color.borderSubtle}
                interactive={false}
              />
            );
          })()}
          <MenuItem
            y={curY}
            width={width}
            icon={ICON_CLOSE}
            label="Close Window"
            shortcut="Alt+F4"
            danger
            onPress={() => {
              onClose();
              onCloseWindow();
            }}
          />
        </Rect>
      </Group>
    </Screen>
  );
}
