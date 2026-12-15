import { useState } from "react";
import {
  acceptShare, cancelShare, Rect, Screen, Text, useKeyboardGrab, useOutputs, useWindows,
  type OutputInfo, type ShareInfo,
} from "smoothium";
import { sources } from "../policy/shareSources.js";
import { form, placement } from "../settings.js";
import { border, blur, color, elevation, glassFill, hairline, radius, space, type } from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

function Request({request, output}: {request: ShareInfo; output: OutputInfo}) {
  const choices = sources(request.types, useOutputs(), useWindows());
  const [selected, select] = useState("");
  const choice = choices.find(c => c.key === selected);
  const index = choices.findIndex(c => c.key === selected);
  const rows = Math.max(1, Math.min(8, Math.floor((output.height - 200) / 44)));
  const first = Math.max(0, index - rows + 1);
  const width = Math.min(492, output.width - 32);
  const height = 154 + rows * 44;
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;

  function move(delta: number) {
    select(choices[Math.max(0, Math.min(choices.length - 1, index + delta))]?.key ?? "");
  }
  function share() {
    if (choice) acceptShare(request.id, choice.source);
  }
  useKeyboardGrab(({pressed, key}) => {
    if (!pressed) return;
    if (key === "Escape") cancelShare(request.id);
    if (key === "Up" || key === "Down") move(key === "Up" ? -1 : 1);
    if (key === "Return") share();
  });

  return <>
    <Rect width={output.width} height={output.height} fill={color.base} opacity={0.55}
      onPointerDown={() => cancelShare(request.id)} />
    <Rect {...popupReveal(0.5, 0.5)} x={(output.width - width) / 2} y={(output.height - height) / 2}
      width={width} height={height} radius={radius.panel} fill={glassFill} blur={blur || undefined}
      border={border} shadow={elevation.popup} onWheel={e => move(Math.sign(e.delta))}>
      <Text x={20} y={18} {...type.header} color={color.text}>Choose what to share</Text>
      <Text x={20} y={48} width={width - 40} maxLines={1} {...type.body} color={color.textSecondary}>
        {request.app || "An application"} is requesting screen sharing
      </Text>
      {!choices.length && <Text x={20} y={88} {...type.body} color={color.textSecondary}>No available sources</Text>}
      {choices.slice(first, first + rows).map((item, i) => {
        const picked = item === choice;
        return <Rect key={item.key} x={space.lg} y={78 + i * 44} width={width - 2 * space.lg} height={40}
          radius={radius.control} fill={picked ? activeFill : color.surface}
          border={picked ? {width: 1, color: color.accent} : hairline} cursor="pointer"
          onPointerDown={() => select(item.key)}>
          <Text x={space.md} y={11} width={width - 56} maxLines={1} {...type.label}
            color={color.text} interactive={false}>{item.label}</Text>
        </Rect>;
      })}
      <Rect x={space.lg} y={height - 52} width={104} height={36} radius={radius.control}
        fill={color.surface} border={hairline} cursor="pointer"
        onPointerDown={() => cancelShare(request.id)}>
        <Text y={9} width={104} align="center" {...type.label} color={color.text} interactive={false}>Cancel</Text>
      </Rect>
      <Rect x={width - 120} y={height - 52} width={104} height={36} radius={radius.control}
        fill={choice ? activeFill : color.surface}
        border={choice ? {width: 1, color: color.accent} : hairline}
        opacity={choice ? 1 : 0.45}
        cursor={choice ? "pointer" : "default"}
        onPointerDown={share}>
        <Text y={9} width={104} align="center" {...type.label}
          color={choice ? color.text : color.textMuted} interactive={false}>Share</Text>
      </Rect>
    </Rect>
  </>;
}

export function SharePicker({shares, output}: {shares: readonly ShareInfo[]; output: OutputInfo}) {
  const pending = shares.find(s => s.source === null);
  const running = shares.filter(s => s.source !== null);
  if (!shares.length) return null;
  return <Screen output={output.name}>
    {!!running.length && <Rect x={output.width / 2 - 116} y={placement.edge === "top" ? 92 : 16}
      width={232} height={32} radius={radius.control} fill={color.matte}
      border={{width: 1, color: color.danger}} shadow={elevation.popup} cursor="pointer"
      onPointerDown={() => running.forEach(s => cancelShare(s.id))}>
      <Rect x={14} y={12} width={8} height={8} radius={radius.pill} fill={color.danger} interactive={false} />
      <Text x={28} width={192} y={7} {...type.label} color={color.text} align="center" interactive={false}>
        {running.length === 1 ? "Stop sharing" : `Stop all sharing (${running.length})`}
      </Text>
    </Rect>}
    {pending && <Request key={pending.id} request={pending} output={output} />}
  </Screen>;
}
