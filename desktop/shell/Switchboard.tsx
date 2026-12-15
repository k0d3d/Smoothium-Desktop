import { useEffect, useState } from "react";
import {
  Image, Mirror, Rect, Screen, Text, useKeyboardGrab, useModifiers, usePersistentState,
  type OutputInfo, type WindowInfo,
} from "smoothium";
import { rank, visit, type History } from "../policy/switching.js";
import { form, switcher } from "../settings.js";
import { iconFile, useApplications } from "../system/applications.js";
import { border, blur, color, elevation, glassFill, hairline, radius, space, type } from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

export function useVisits(app: string | undefined) {
  const [history, setHistory] = usePersistentState<History>("desktop.visits", {});
  const enabled = switcher.trackUsage && process.env.SWITCHBOARD_HISTORY !== "0";
  useEffect(() => {
    if (!app || !enabled) return;
    const timer = setTimeout(() => setHistory(old => visit(old, app, Date.now())), switcher.visitMs);
    return () => clearTimeout(timer);
  }, [app, enabled]);
  return enabled ? history : {};
}

export type Trigger = "Super+w" | "Alt+Tab" | "Super+Tab";
interface Props {
  trigger: Trigger;
  output: OutputInfo;
  windows: readonly WindowInfo[];
  stack: number[];
  focused: number | null;
  history: History;
  finish: (id?: number) => void;
}

export function Switchboard({trigger, output, windows, stack, focused, history, finish}: Props) {
  const holding = useModifiers().includes(trigger === "Alt+Tab" ? "alt" : "logo");
  const apps = useApplications();
  // Freeze order while navigating, but never activate a client that has gone away.
  const [groups] = useState(() => rank(windows, stack, trigger === "Super+w" ? history : {}, Date.now()));
  const [app, setApp] = useState(() => groups.length > 1 && groups[0].ids.includes(focused ?? -1) ? 1 : 0);
  const [child, setChild] = useState(0);
  const selected = groups[app];
  const target = selected?.ids[child];
  const [preview, setPreview] = useState(false);
  const commit = () => finish(windows.some(w => w.id === target) ? target : undefined);

  useEffect(() => {
    if (!holding || !selected) commit();
  }, [holding, selected]);
  useEffect(() => {
    setPreview(false);
    const timer = setTimeout(() => setPreview(true), switcher.previewMs);
    return () => clearTimeout(timer);
  }, [app]);
  useKeyboardGrab(({key, pressed, modifiers}) => {
    if (!pressed || !selected) return;
    if (key === "Escape") return finish();
    if (key === "Return") return commit();
    if (key === "Up" || key === "Down") {
      const n = selected.ids.length;
      setChild(i => (i + n + (key === "Up" ? -1 : 1)) % n);
      setPreview(true);
    } else if (["w", "W", "Left", "Right", "Tab", "ISO_Left_Tab"].includes(key)) {
      const reverse = key === "Left" || modifiers.includes("shift");
      setApp(i => (i + groups.length + (reverse ? -1 : 1)) % groups.length);
      setChild(0);
    }
  });

  if (!selected) return null;
  const width = Math.min(output.width - 32, 760);
  const count = Math.max(1, Math.min(groups.length, Math.floor(width / 140)));
  const start = Math.max(0, Math.min(app - Math.floor(count / 2), groups.length - count));
  const step = (width - 24) / count;
  const show = preview && selected.ids.length > 1;
  const height = show ? 264 : 88;
  const columns = Math.max(1, Math.min(selected.ids.length, Math.floor(width / 210)));
  const first = Math.floor(child / columns) * columns;
  const cell = (width - 24) / columns;
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;

  function iconFor(appId: string): string | undefined {
    const lower = appId.toLowerCase();
    const match = apps.find(a =>
      a.id.toLowerCase() === lower || a.id.toLowerCase() === `${lower}.desktop` ||
      a.wmClass?.toLowerCase() === lower);
    return (match?.icon ? iconFile(match.icon) : iconFile(appId)) ?? undefined;
  }

  return (
    <Screen output={output.name}>
      <Rect width={output.width} height={output.height} fill={color.base} opacity={0.35} onPointerDown={() => finish()} />
      <Rect {...popupReveal(0.5, 0.5)} x={(output.width - width) / 2} y={(output.height - height) / 2}
        width={width} height={height} fill={glassFill} blur={blur || undefined}
        radius={radius.panel} border={border} shadow={elevation.popup} clip>
        {groups.slice(start, start + count).map((group, i) => {
          const isSelected = group === selected;
          const iconSrc = iconFor(group.app);
          const tileW = step - space.xs;
          return (
            <Rect key={group.app} x={space.md + step * i} y={space.md} width={tileW} height={64}
              radius={radius.container}
              fill={isSelected ? activeFill : color.surface}
              border={isSelected ? {width: 1, color: color.accent} : hairline}
              cursor="pointer"
              onPointerDown={() => { setApp(start + i); setChild(0); setPreview(true); }}>
              {iconSrc && <Image src={iconSrc} x={space.sm} y={20} width={24} height={24} fit="contain" interactive={false} />}
              <Text x={iconSrc ? 38 : space.sm} y={13} width={tileW - (iconSrc ? 46 : space.lg)}
                align={iconSrc ? "start" : "center"} color={color.text} {...type.label} weight={600}
                maxLines={1} interactive={false}>
                {group.app.split(".").at(-1)}
              </Text>
              <Text x={iconSrc ? 38 : space.sm} y={35} width={tileW - (iconSrc ? 46 : space.lg)}
                align={iconSrc ? "start" : "center"} color={color.textSecondary} {...type.caption} font={type.mono}
                maxLines={1} interactive={false}>
                {`${group.ids.length} window${group.ids.length === 1 ? "" : "s"}`}
              </Text>
            </Rect>
          );
        })}
        {show && selected.ids.slice(first, first + columns).map((id, i) => {
          const w = windows.find(client => client.id === id);
          if (!w) return null;
          const isTarget = id === target;
          const cardW = cell - space.xs;
          const s = Math.min((cell - 24) / Math.max(1, w.width), 116 / Math.max(1, w.height));
          return (
            <Rect key={id} x={space.md + i * cell} y={88} width={cardW} height={164}
              radius={radius.container}
              fill={isTarget ? activeFill : color.surface}
              border={isTarget ? {width: 1, color: color.accent} : hairline}
              cursor="pointer"
              onPointerDown={() => finish(id)}>
              <Mirror window={id} x={(cardW - w.width * s) / 2} y={66 - w.height * s / 2}
                width={w.width * s} height={w.height * s} />
              <Text x={space.sm} y={136} width={cardW - space.lg} {...type.caption}
                maxLines={1} align="center" color={color.text} interactive={false}>{w.title}</Text>
            </Rect>
          );
        })}
      </Rect>
    </Screen>
  );
}
