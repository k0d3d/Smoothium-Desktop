import { useEffect, useRef, useState } from "react";
import { Rect, Screen, Shortcut, Text, instant, scale, translate, tween, type OutputInfo } from "smoothium";
import { Icon } from "smoothium/ui";
import { dockReserve, placement, theme } from "../settings.js";
import { changeBrightness, useBrightness } from "../system/brightness.js";
import { mediaCommand, useMedia } from "../system/media.js";
import { changeVolume, toggleMicrophoneMute, toggleMute, useVolume } from "../system/sound.js";
import { border, blur, color, easing, elevation, glassFill, radius, type } from "../ui/tokens.js";

type OsdKind = "volume" | "brightness" | "mic" | "media";

interface OsdState {
  kind: OsdKind;
  icon: string;
  label?: string;
  value?: number;
  muted?: boolean;
}

const iconPath = (name: string) => `/usr/share/icons/Adwaita/symbolic/${name}-symbolic.svg`;

function volumeIcon(level: number, muted: boolean): string {
  if (muted || level <= 0.005) return "status/audio-volume-muted";
  if (level > 0.66) return "status/audio-volume-high";
  if (level > 0.33) return "status/audio-volume-medium";
  return "status/audio-volume-low";
}

export function Osd({output, active}: {output: OutputInfo; active: boolean}) {
  const volume = useVolume();
  const brightness = useBrightness();
  const media = useMedia();
  const [osd, setOsd] = useState<OsdState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function show(next: OsdState) {
    setOsd(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      setOsd(null);
    }, 1500);
  }

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Keep visible volume/brightness OSD synced with actual system state as rapid keys settle.
  useEffect(() => {
    if (!osd || osd.kind !== "volume" || !volume) return;
    setOsd(cur => cur?.kind === "volume" ? {
      kind: "volume",
      icon: volumeIcon(volume.volume, volume.muted),
      value: Math.max(0, Math.min(1, volume.volume)),
      muted: volume.muted,
    } : cur);
  }, [volume?.volume, volume?.muted]);

  useEffect(() => {
    if (!osd || osd.kind !== "brightness" || !brightness) return;
    setOsd(cur => cur?.kind === "brightness" ? {
      kind: "brightness",
      icon: "status/display-brightness",
      value: Math.max(0, Math.min(1, brightness.percent / 100)),
    } : cur);
  }, [brightness?.percent]);

  function stepVolume(delta: number) {
    const cur = volume?.volume ?? 0.5;
    const next = Math.max(0, Math.min(1, cur + delta));
    changeVolume(delta);
    show({kind: "volume", icon: volumeIcon(next, false), value: next, muted: false});
  }

  function handleMute() {
    const nextMuted = !(volume?.muted ?? false);
    const level = volume?.volume ?? 0;
    toggleMute();
    show({kind: "volume", icon: volumeIcon(level, nextMuted), value: Math.max(0, Math.min(1, level)), muted: nextMuted});
  }

  function handleMicMute() {
    const muted = toggleMicrophoneMute();
    show({
      kind: "mic",
      icon: muted ? "status/microphone-sensitivity-muted" : "status/microphone-sensitivity-high",
      label: muted ? "Microphone muted" : "Microphone active",
      muted,
    });
  }

  function stepBrightness(delta: number) {
    const cur = brightness?.percent ?? 50;
    const next = Math.max(0, Math.min(100, cur + delta));
    changeBrightness(delta);
    show({kind: "brightness", icon: "status/display-brightness", value: next / 100});
  }

  function handleMedia(cmd: "PlayPause" | "Next" | "Previous") {
    mediaCommand(cmd);
    if (cmd === "PlayPause") {
      const playing = !(media?.playing ?? false);
      show({
        kind: "media",
        icon: playing ? "actions/media-playback-start" : "actions/media-playback-pause",
        label: playing ? "Playing" : "Paused",
      });
    } else if (cmd === "Next") {
      show({kind: "media", icon: "actions/media-skip-forward", label: "Next track"});
    } else {
      show({kind: "media", icon: "actions/media-skip-backward", label: "Previous track"});
    }
  }

  const width = 264;
  const height = 48;
  const bottomMargin = placement.edge === "bottom" ? dockReserve + 24 : 44;
  const x = Math.round((output.width - width) / 2);
  const y = Math.max(16, output.height - height - bottomMargin);
  const trackW = 148;
  const barW = osd?.value !== undefined ? Math.round(trackW * Math.max(0, Math.min(1, osd.value))) : 0;
  const anim = theme.reduceMotion ? {} : {
    initial: {opacity: 0, transform: [translate(0, 10), scale(0.96)]},
    transition: tween(0.18, easing.snappy),
    exit: {opacity: 0, transform: [translate(0, 8), scale(0.96)], transition: tween(0.14, easing.exit)},
  };

  return <>
    {active && <>
      <Shortcut keys="XF86AudioRaiseVolume" onPress={() => stepVolume(0.05)} />
      <Shortcut keys="XF86AudioLowerVolume" onPress={() => stepVolume(-0.05)} />
      <Shortcut keys="XF86AudioMute" onPress={handleMute} />
      <Shortcut keys="XF86AudioMicMute" onPress={handleMicMute} />
      <Shortcut keys="XF86MonBrightnessUp" onPress={() => stepBrightness(5)} />
      <Shortcut keys="XF86MonBrightnessDown" onPress={() => stepBrightness(-5)} />
      <Shortcut keys="XF86AudioPlay" onPress={() => handleMedia("PlayPause")} />
      <Shortcut keys="XF86AudioPause" onPress={() => handleMedia("PlayPause")} />
      <Shortcut keys="XF86AudioNext" onPress={() => handleMedia("Next")} />
      <Shortcut keys="XF86AudioPrev" onPress={() => handleMedia("Previous")} />
    </>}
    <Screen output={output.name}>
      {osd && (
        <Rect {...anim} x={x} y={y} width={width} height={height} radius={radius.panel}
          fill={glassFill} blur={blur || undefined} border={border} shadow={elevation.popup}
          interactive={false}>
          <Icon src={iconPath(osd.icon)} size={18} x={16} y={15}
            tint={osd.muted ? color.textMuted : color.text} interactive={false} />
          {osd.value !== undefined ? <>
            <Rect x={46} y={21} width={trackW} height={6} radius={radius.pill}
              fill={color.surfaceHover} interactive={false} />
            <Rect x={46} y={21} width={osd.muted ? 0 : Math.max(barW, 0)} height={6} radius={radius.pill}
              fill={color.accent}
              transition={theme.reduceMotion ? instant : tween(0.12, easing.snappy)}
              interactive={false} />
            <Text x={200} y={16} width={48} align="end" {...type.caption} font={type.mono}
              color={osd.muted ? color.textMuted : color.text} maxLines={1} interactive={false}>
              {osd.muted ? "Muted" : `${Math.round(osd.value * 100)}%`}
            </Text>
          </> : (
            <Text x={46} y={16} width={width - 62} {...type.label}
              color={osd.muted ? color.textSecondary : color.text} maxLines={1} interactive={false}>
              {osd.label ?? ""}
            </Text>
          )}
        </Rect>
      )}
    </Screen>
  </>;
}
