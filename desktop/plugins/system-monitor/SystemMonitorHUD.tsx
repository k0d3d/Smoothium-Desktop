import { useRef, useState } from "react";
import { Rect, Screen, Text } from "smoothium";
import { Icon } from "smoothium/ui";
import type { OverlayProps } from "../../shell/Plugins.js";
import { usageSeverity } from "./metrics.js";
import { setHudOpen, useHudOpen, useSystemSnapshot } from "./store.js";

const ICON_DRAG = "/usr/share/icons/Adwaita/symbolic/ui/list-drag-handle-symbolic.svg";
const ICON_CLOSE = "/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg";

/** Optional draggable floating telemetry HUD pill (Super+Alt+M). */
export function SystemMonitorHUD({ target, blocked, tokens, settings }: OverlayProps) {
  const open = useHudOpen();
  const snap = useSystemSnapshot();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const dragOrigin = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  if (!open || blocked || !target) return null;

  const { color, radius, type, border, elevation, glassFill, blur } = tokens;
  const warnThreshold = Number(settings["warn-threshold"] ?? 85);

  const sevColor = (pct: number) => {
    const sev = usageSeverity(pct, warnThreshold);
    return sev === "critical" ? color.danger : sev === "warn" ? color.warning : color.success;
  };

  const w = snap.gpu.available ? 332 : 244;
  const h = 38;
  const defaultX = Math.max(16, target.width - w - 92);
  const defaultY = 16;
  const x = Math.max(12, Math.min(target.width - w - 12, pos?.x ?? defaultX));
  const y = Math.max(12, Math.min(target.height - h - 12, pos?.y ?? defaultY));

  const items = [
    { label: "CPU", value: `${snap.cpuPercent}%`, dot: sevColor(snap.cpuPercent) },
    { label: "RAM", value: `${snap.memory.percent}%`, dot: sevColor(snap.memory.percent) },
    ...(snap.gpu.available ? [{ label: "GPU", value: `${snap.gpu.percent}%`, dot: sevColor(snap.gpu.percent) }] : []),
  ];

  return (
    <Screen output={target.name}>
      <Rect
        x={x}
        y={y}
        width={w}
        height={h}
        radius={radius.pill}
        fill={glassFill}
        blur={blur || undefined}
        border={border}
        shadow={elevation.popup}
      >
        {/* Drag handle */}
        <Rect
          x={6}
          y={4}
          width={22}
          height={30}
          radius={radius.pill}
          fill="transparent"
          cursor="grab"
          draggable
          onDragStart={() => {
            dragOrigin.current = { x, y };
          }}
          onDrag={e => {
            setPos({
              x: Math.round(dragOrigin.current.x + e.x),
              y: Math.round(dragOrigin.current.y + e.y),
            });
          }}
        >
          <Icon src={ICON_DRAG} size={13} x={4} y={8} tint={color.textMuted} interactive={false} />
        </Rect>

        {/* Live CPU / RAM / GPU readouts */}
        {items.map((item, i) => {
          const itemX = 32 + i * 88;
          return (
            <Rect key={item.label} x={itemX} y={6} width={82} height={26} fill="transparent" interactive={false}>
              <Rect x={0} y={9} width={7} height={7} radius={radius.pill} fill={item.dot} interactive={false} />
              <Text x={11} y={5} width={30} {...type.micro} color={color.textSecondary} interactive={false}>
                {item.label}
              </Text>
              <Text x={41} y={4} width={40} align="end" {...type.caption} font={type.mono} color={color.text} interactive={false}>
                {item.value}
              </Text>
            </Rect>
          );
        })}

        {/* Dismiss button */}
        <Rect
          x={w - 30}
          y={7}
          width={24}
          height={24}
          radius={radius.pill}
          fill={color.surface}
          cursor="pointer"
          onPointerDown={() => setHudOpen(false)}
        >
          <Icon src={ICON_CLOSE} size={10} x={7} y={7} tint={color.textSecondary} interactive={false} />
        </Rect>
      </Rect>
    </Screen>
  );
}
