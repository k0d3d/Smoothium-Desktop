import { useState } from "react";
import { Rect, Text, instant, scale, tween, type OutputInfo, type StagePointerEvent } from "smoothium";
import { FocusScope } from "smoothium/ui";
import {
  nextMode, place, type Placement, type SavedDisplay, type SavedDisplays,
} from "../policy/displayLayout.js";
import { form, theme } from "../settings.js";
import { border, blur, color, easing, elevation, glassFill, hairline, radius, space, type } from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

interface Props {
  outputs: readonly OutputInfo[];
  primary: OutputInfo;
  primaryName: string;
  saved: SavedDisplays;
  onPrimary: (name: string) => void;
  onChange: (name: string, update: Partial<SavedDisplay>) => void;
  onIdentify: () => void;
  close: () => void;
}

const hoverMotion = theme.reduceMotion ? instant : tween(0.11, easing.snappy);

function Button({x, y, width, label, active, disabled, mono, press}: {
  x: number; y: number; width: number; label: string;
  active?: boolean; disabled?: boolean; mono?: boolean; press: () => void;
}) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;
  const fill = disabled ? color.surface
    : held ? color.surfacePressed
    : hover ? color.surfaceHover
    : active ? activeFill : color.surface;
  return <Rect x={x} y={y} width={width} height={28} radius={radius.control}
    fill={fill}
    border={!disabled && active ? {width: 1, color: color.accent} : hairline}
    opacity={disabled ? 0.45 : 1}
    cursor={disabled ? "default" : "pointer"}
    transform={[scale(held && !theme.reduceMotion ? 0.97 : 1)]}
    transition={held ? instant : hoverMotion}
    onPointerEnter={() => { if (!disabled) setHover(true); }}
    onPointerLeave={() => { setHover(false); setHeld(false); }}
    onPointerDown={e => {
      e.stopPropagation();
      if (!disabled) { setHeld(true); press(); }
    }}
    onPointerUp={() => setHeld(false)}>
    <Text y={6} width={width} {...type.caption} font={mono ? type.mono : type.ui}
      align="center" color={disabled ? color.textMuted : color.text}
      maxLines={1} interactive={false}>{label}</Text>
  </Rect>;
}

export function Displays({outputs, primary, primaryName, saved, onPrimary, onChange, onIdentify, close}: Props) {
  const width = Math.min(620, primary.width - 32);
  const rowHeight = 108;
  const height = 60 + outputs.length * rowHeight + 52;
  const baseX = Math.round((primary.width - width) / 2);
  const baseY = 44;
  const [offset, setOffset] = useState({x: 0, y: 0});
  const [drag, setDrag] = useState<{startX: number; startY: number; origX: number; origY: number} | null>(null);
  const x = Math.max(space.sm, Math.min(primary.width - width - space.sm, baseX + offset.x));
  const y = Math.max(space.sm, Math.min(primary.height - height - space.sm, baseY + offset.y));

  const record = (o: OutputInfo): SavedDisplay => saved[o.name] ??
    {x: o.x, y: o.y, enabled: o.enabled, scale: o.scale, mode: {...o.currentMode}};

  /** Keeps an output on the same side of the primary when its logical size changes. */
  function replace(o: OutputInfo, update: Partial<SavedDisplay>, size?: {width: number; height: number}) {
    if (o.name === primary.name || !size) return onChange(o.name, update);
    const current = record(o);
    const where: Placement = current.x + o.width / 2 < primary.x + primary.width / 2 ? "left" : "right";
    const anchor = {x: primary.x, y: primary.y, width: primary.width, height: primary.height};
    onChange(o.name, {...update, ...place(anchor, size, where)});
  }

  function scaleTo(o: OutputInfo, scaleValue: number) {
    const size = {width: Math.round(o.currentMode.width / scaleValue),
      height: Math.round(o.currentMode.height / scaleValue)};
    replace(o, {scale: scaleValue}, size);
  }

  function resolution(o: OutputInfo) {
    const next = nextMode(o.modes, o.currentMode);
    if (!next) return;
    const size = {width: Math.round(next.width / record(o).scale),
      height: Math.round(next.height / record(o).scale)};
    replace(o, {mode: {width: next.width, height: next.height, refresh: next.refresh}}, size);
  }

  function beginDrag(e: StagePointerEvent) {
    setDrag({startX: e.screenX, startY: e.screenY, origX: offset.x, origY: offset.y});
  }

  return <>
    {drag && <Rect width={primary.width} height={primary.height} cursor="grabbing"
      onPointerMove={e => setOffset({x: drag.origX + (e.screenX - drag.startX), y: drag.origY + (e.screenY - drag.startY)})}
      onPointerUp={() => setDrag(null)} />}
    <FocusScope onEscape={close}>
      <Rect {...popupReveal(0.5, 0)} x={x} y={y} width={width} height={height}
        radius={radius.panel} fill={glassFill} blur={blur || undefined}
        border={border} shadow={elevation.popup} clip>
        <Rect width={width} height={52} cursor={drag ? "grabbing" : "grab"} onPointerDown={beginDrag} />
        <Text x={20} y={16} {...type.header} color={color.text} interactive={false}>Displays</Text>
        <Text x={width - 190} y={20} width={170} align="end" {...type.caption} color={color.textSecondary}
          interactive={false}>
          Drag-free arrangement
        </Text>
        {outputs.map((o, i) => {
          const top = 56 + i * rowHeight;
          const d = record(o);
          const enabled = o.enabled;
          const hz = Math.round((o.currentMode.refresh || 60000) / 1000);
          const primaryOutput = o.name === primaryName || (!primaryName && o.name === primary.name);
          return <Rect key={o.name} x={12} y={top} width={width - 24} height={rowHeight - 8}
            radius={radius.container} fill={color.surface}
            border={primaryOutput ? {width: 1, color: color.accent} : hairline}>
            <Text x={12} y={10} width={width - 240} maxLines={1} {...type.title} color={color.text} interactive={false}>
              {o.description || o.model || o.name}
            </Text>
            <Text x={12} y={32} width={width - 240} maxLines={1} {...type.caption} font={type.mono}
              color={color.textSecondary} interactive={false}>
              {o.name} · {enabled ? `${o.currentMode.width}×${o.currentMode.height} @ ${hz} Hz · ${Math.round(o.scale * 100)}%` : "Off"}
            </Text>
            <Button x={width - 24 - 92} y={12} width={92} label={enabled ? "On" : "Off"}
              active={enabled} press={() => onChange(o.name, {...d, enabled: !enabled})} />
            <Button x={width - 24 - 92 - 8 - 100} y={12} width={100}
              label={primaryOutput ? "Primary" : "Set primary"} active={primaryOutput}
              disabled={!enabled}
              press={() => { onPrimary(o.name); if (!enabled) onChange(o.name, {...d, enabled: true}); }} />
            {enabled && <>
              {[1, 1.25, 1.5, 1.75, 2].map((s, j) =>
                <Button key={s} x={12 + j * 56} y={58} width={50} mono
                  label={`${Math.round(s * 100)}%`} active={Math.abs(o.scale - s) < 0.01}
                  press={() => scaleTo(o, s)} />)}
              <Button x={12 + 5 * 56 + 4} y={58} width={104} mono
                label={`${o.currentMode.width}×${o.currentMode.height}`} press={() => resolution(o)} />
              {!primaryOutput && (["left", "above", "below", "right"] as const).map((where, j) =>
                <Button key={where} x={width - 24 - (4 - j) * 32 - 4} y={58} width={28}
                  label={where === "left" ? "←" : where === "right" ? "→" : where === "above" ? "↑" : "↓"}
                  press={() => onChange(o.name, {...d, ...place(
                    {x: primary.x, y: primary.y, width: primary.width, height: primary.height},
                    {width: o.width, height: o.height}, where)})} />)}
            </>}
          </Rect>;
        })}
        <Button x={16} y={height - 40} width={96} label="Identify" press={onIdentify} />
        <Text x={124} y={height - 33} width={width - 260} {...type.caption} color={color.textSecondary} maxLines={1}
          interactive={false}>
          Saved for this desktop; applies at once.
        </Text>
        <Button x={width - 104} y={height - 40} width={88} label="Done" active press={close} />
      </Rect>
    </FocusScope>
  </>;
}
