import type { OutputInfo } from "smoothium";
import { Rect, Text } from "smoothium";
import { FocusScope } from "smoothium/ui";
import {
  nextMode, place, type Placement, type SavedDisplay, type SavedDisplays,
} from "../policy/displayLayout.js";
import { theme } from "../settings.js";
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

function Button({x, y, width, label, active, disabled, press}: {
  x: number; y: number; width: number; label: string;
  active?: boolean; disabled?: boolean; press: () => void;
}) {
  return <Rect x={x} y={y} width={width} height={28} radius={14}
    fill={active ? theme.accent : "#464650"} onPointerDown={disabled ? undefined : press}>
    <Text y={6} width={width} size={12} align="center" color={disabled ? "#8c8c98" : "white"}
      maxLines={1} interactive={false}>{label}</Text>
  </Rect>;
}

export function Displays({outputs, primary, primaryName, saved, onPrimary, onChange, onIdentify, close}: Props) {
  const width = Math.min(620, primary.width - 32);
  const rowHeight = 108;
  const height = 60 + outputs.length * rowHeight + 52;
  const x = Math.round((primary.width - width) / 2);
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

  function scaleTo(o: OutputInfo, scale: number) {
    const size = {width: Math.round(o.currentMode.width / scale),
      height: Math.round(o.currentMode.height / scale)};
    replace(o, {scale}, size);
  }

  function resolution(o: OutputInfo) {
    const next = nextMode(o.modes, o.currentMode);
    if (!next) return;
    const size = {width: Math.round(next.width / record(o).scale),
      height: Math.round(next.height / record(o).scale)};
    replace(o, {mode: {width: next.width, height: next.height, refresh: next.refresh}}, size);
  }

  return <FocusScope trap onEscape={close}>
    <Rect {...popupReveal(0.5, 0)} x={x} y={44} width={width} height={height} radius={20} fill="#27272f"
      shadow={{color: "#00000088", blur: 26, y: 8}}>
      <Text x={20} y={16} size={18} weight={700} color="white">Displays</Text>
      <Text x={width - 190} y={20} width={170} align="end" size={12} color="#b9b9c8">
        Drag-free arrangement
      </Text>
      {outputs.map((o, i) => {
        const top = 56 + i * rowHeight;
        const d = record(o);
        const enabled = o.enabled;
        const hz = Math.round((o.currentMode.refresh || 60000) / 1000);
        const primaryOutput = o.name === primaryName || (!primaryName && o.name === primary.name);
        return <Rect key={o.name} x={12} y={top} width={width - 24} height={rowHeight - 8}
          radius={14} fill={primaryOutput ? "#353b52" : "#33333e"}>
          <Text x={12} y={10} width={width - 240} maxLines={1} size={15} weight={700} color="white">
            {o.description || o.model || o.name}
          </Text>
          <Text x={12} y={32} width={width - 240} maxLines={1} size={12} color="#c3c3d2">
            {o.name} · {enabled ? `${o.currentMode.width}×${o.currentMode.height} @ ${hz} Hz · ${Math.round(o.scale * 100)}%` : "Off"}
          </Text>
          <Button x={width - 24 - 92} y={12} width={92} label={enabled ? "On" : "Off"}
            active={enabled} press={() => onChange(o.name, {...d, enabled: !enabled})} />
          <Button x={width - 24 - 92 - 8 - 100} y={12} width={100}
            label={primaryOutput ? "Primary" : "Set primary"} active={primaryOutput}
            disabled={!enabled}
            press={() => { onPrimary(o.name); if (!enabled) onChange(o.name, {...d, enabled: true}); }} />
          {enabled && <>
            {[1, 1.25, 1.5, 1.75, 2].map((scale, j) =>
              <Button key={scale} x={12 + j * 56} y={58} width={50}
                label={`${Math.round(scale * 100)}%`} active={Math.abs(o.scale - scale) < 0.01}
                press={() => scaleTo(o, scale)} />)}
            <Button x={12 + 5 * 56 + 4} y={58} width={104}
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
      <Text x={124} y={height - 33} width={width - 260} size={12} color="#b9b9c8" maxLines={1}>
        Saved for this desktop; applies at once.
      </Text>
      <Button x={width - 104} y={height - 40} width={88} label="Done" press={close} />
    </Rect>
  </FocusScope>;
}
