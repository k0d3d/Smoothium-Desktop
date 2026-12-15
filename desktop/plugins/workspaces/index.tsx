import { useEffect } from "react";
import { Group, Rect, Text } from "smoothium";
import type { DesktopPlugin, OverlayProps } from "../../shell/Plugins.js";

type SurfaceProps = Pick<OverlayProps, "tokens" | "Action" | "form" | "settings"> & {
  size: number;
  workspaces?: OverlayProps["workspaces"];
  setHeight?: (height: number) => void;
};

/** Panel face: compact workspace dots or numeric index, with scroll-wheel switching. */
export function Face({ size, tokens, settings, workspaces }: SurfaceProps) {
  const { color, radius, type } = tokens;
  const order = workspaces?.order ?? [1];
  const active = workspaces?.active ?? order[0] ?? 1;
  const index = Math.max(0, order.indexOf(active));
  const count = Math.max(1, order.length);
  const numeric = settings.style === "number" || count > 4 || count * 8 + 10 > size - 4;

  function step(delta: number) {
    if (!workspaces) return;
    const next = order[index + delta];
    if (next !== undefined) workspaces.visit(next);
  }

  return (
    <Group width={size} height={size} onWheel={e => step(Math.sign(e.delta))}>
      {numeric ? (
        <Text
          y={Math.round((size - 16) / 2)}
          width={size}
          align="center"
          font={type.mono}
          size={size <= 32 ? 11 : 12}
          weight={600}
          color={color.text}
          interactive={false}
        >
          {`${index + 1}/${count}`}
        </Text>
      ) : (
        Array.from({ length: count }, (_, j) => {
          const thumbW = 12;
          const dotW = 5;
          const gap = 3;
          const totalW = thumbW + (count - 1) * dotW + (count - 1) * gap;
          const x = Math.round((size - totalW) / 2) + j * (dotW + gap) + (j > index ? thumbW - dotW : 0);
          return (
            <Rect
              key={j}
              x={x}
              y={Math.round(size / 2 - 2.5)}
              width={j === index ? thumbW : dotW}
              height={5}
              radius={radius.pill}
              fill={j === index ? color.accent : color.textSecondary}
              interactive={false}
            />
          );
        })
      )}
    </Group>
  );
}

/** Workspace switcher popover sheet. */
export function WorkspacesSheet({ tokens, Action, workspaces, setHeight }: SurfaceProps) {
  const { color, hairline, radius, type } = tokens;
  const order = workspaces?.order ?? [1];
  const active = workspaces?.active ?? order[0] ?? 1;
  const clients = workspaces?.windows().clients ?? [];
  const rowH = 44;
  const step = rowH + 6;
  const totalHeight = Math.max(rowH, order.length * step - 6);

  useEffect(() => {
    setHeight?.(totalHeight);
  }, [setHeight, totalHeight]);

  const lastId = order.at(-1);
  const trailingEmpty =
    lastId !== undefined && order.length > 1 && lastId !== active && !clients.some(c => c.workspace === lastId);
  const reorderableCount = trailingEmpty ? order.length - 1 : order.length;
  const canReorder = typeof workspaces?.reorder === "function" && reorderableCount > 1;

  return (
    <>
      {order.map((wsId, i) => {
        const isCurrent = wsId === active;
        const count = clients.filter(c => c.workspace === wsId).length;
        const movable = canReorder && i < reorderableCount;
        return (
          <Group key={wsId} y={i * step} width={344} height={rowH}>
            <Action
              width={movable ? 276 : 344}
              height={rowH}
              active={isCurrent}
              press={() => workspaces?.visit(wsId)}
            >
              <Rect
                x={12}
                y={16}
                width={12}
                height={12}
                radius={radius.pill}
                fill={isCurrent ? color.accent : color.surfaceHover}
                border={isCurrent ? undefined : hairline}
                interactive={false}
              />
              <Text x={34} y={13} width={movable ? 150 : 210} maxLines={1} {...type.label} color={color.text} interactive={false}>
                Workspace {i + 1}
              </Text>
              <Text
                x={movable ? 186 : 248}
                y={14}
                width={80}
                align="end"
                maxLines={1}
                {...type.caption}
                font={type.mono}
                color={color.textSecondary}
                interactive={false}
              >
                {count === 0 ? "Empty" : `${count} ${count === 1 ? "win" : "wins"}`}
              </Text>
            </Action>
            {movable && (
              <>
                <Action
                  x={282}
                  y={6}
                  width={28}
                  height={32}
                  disabled={i === 0}
                  press={() => workspaces?.reorder?.(wsId, i - 1)}
                >
                  <Text y={6} width={28} align="center" {...type.caption} color={color.text} interactive={false}>
                    ↑
                  </Text>
                </Action>
                <Action
                  x={314}
                  y={6}
                  width={28}
                  height={32}
                  disabled={i >= reorderableCount - 1}
                  press={() => workspaces?.reorder?.(wsId, i + 1)}
                >
                  <Text y={6} width={28} align="center" {...type.caption} color={color.text} interactive={false}>
                    ↓
                  </Text>
                </Action>
              </>
            )}
          </Group>
        );
      })}
    </>
  );
}

const plugin: DesktopPlugin = {
  api: 1,
  face: { render: Face },
  sheet: { render: WorkspacesSheet, height: 144 },
};

export default plugin;
