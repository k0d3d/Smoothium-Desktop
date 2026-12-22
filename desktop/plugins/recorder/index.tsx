import { useEffect } from "react";
import { Icon } from "smoothium/ui";
import type { DesktopPlugin, ServiceProps, SurfaceProps } from "../../shell/Plugins.js";
import { ICON } from "./icons.js";
import { RecorderHUD } from "./RecorderHUD.js";
import { RecorderSheet } from "./RecorderSheet.js";
import {
  setNotifyChannel,
  shutdownDaemon,
  startRecording,
  stopRecording,
  togglePause,
  toggleRecording,
  useRecorder,
} from "./store.js";

/** Headless background component: owns the notification channel and daemon cleanup. */
function Bridge({ notify }: ServiceProps) {
  useEffect(() => {
    setNotifyChannel(notify);
    return () => setNotifyChannel(null);
  }, [notify]);

  useEffect(() => () => {
    // Disabling/reloading the plugin finalizes before the helper exits.
    shutdownDaemon();
  }, []);

  return null;
}

/** Panel face: symbolic video-camera glyph tinted red while recording and amber while paused. */
function RecorderFace({ size, tokens }: SurfaceProps) {
  const recorder = useRecorder();
  const glyph = Math.min(tokens.icons.control, Math.max(14, size - 14));
  const at = Math.round((size - glyph) / 2);
  const active = recorder.status !== "idle";
  const tint = recorder.status === "paused"
    ? tokens.color.warning
    : active
      ? tokens.color.danger
      : tokens.color.text;
  return <Icon src={active ? ICON.record : ICON.camera} size={glyph} x={at} y={at} tint={tint} interactive={false} />;
}

const plugin: DesktopPlugin = {
  api: 1,
  nativeShortcuts: true,
  render: RecorderHUD,
  face: { render: RecorderFace },
  sheet: { render: RecorderSheet, height: 360 },
  service: { render: Bridge },
  actions: {
    toggle: settings => toggleRecording(settings),
    start: settings => startRecording(settings),
    stop: () => stopRecording(),
    pause: () => togglePause(),
  },
};

export default plugin;
