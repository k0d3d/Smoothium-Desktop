import { useEffect } from "react";
import { Rect } from "smoothium";
import type { DesktopPlugin, ServiceProps, SurfaceProps } from "../../shell/Plugins.js";
import { usageSeverity } from "./metrics.js";
import {
  initHudDefault,
  setNotifyChannel,
  startSampler,
  stopSampler,
  toggleHud,
  useSystemSnapshot,
} from "./store.js";
import { SystemMonitorHUD } from "./SystemMonitorHUD.js";
import { SystemMonitorSheet } from "./SystemMonitorSheet.js";

/** Background telemetry service: owns the sampling timer and notification channel. */
function SystemMonitorService({ settings, notify }: ServiceProps) {
  const intervalMs = Number(settings["refresh-ms"] ?? 1500);
  const showHud = settings["show-hud"] === true;

  useEffect(() => {
    setNotifyChannel(notify);
    return () => setNotifyChannel(null);
  }, [notify]);

  useEffect(() => {
    initHudDefault(showHud);
  }, [showHud]);

  useEffect(() => {
    startSampler(intervalMs);
    return () => stopSampler();
  }, [intervalMs]);

  return null;
}

/** At-a-glance panel face: 3 live micro-bars (CPU, RAM, GPU) with semantic load coloring. */
function SystemMonitorFace({ size, tokens, settings }: SurfaceProps) {
  const { color, hairline, radius } = tokens;
  const snap = useSystemSnapshot();
  const warnThreshold = Number(settings["warn-threshold"] ?? 85);

  const boxSize = Math.min(26, Math.max(20, size - 10));
  const at = Math.round((size - boxSize) / 2);
  const barW = 4;
  const gap = 3;
  const totalW = barW * 3 + gap * 2;
  const startX = Math.round((boxSize - totalW) / 2);
  const maxH = boxSize - 8;

  const bars = [
    snap.cpuPercent,
    snap.memory.percent,
    snap.gpu.available ? snap.gpu.percent : 0,
  ];

  return (
    <Rect
      x={at}
      y={at}
      width={boxSize}
      height={boxSize}
      radius={radius.micro}
      fill={color.surface}
      border={hairline}
      interactive={false}
    >
      {bars.map((pct, i) => {
        const h = Math.max(3, Math.round((Math.min(100, pct) / 100) * maxH));
        const sev = usageSeverity(pct, warnThreshold);
        const fill = sev === "critical" ? color.danger : sev === "warn" ? color.warning : color.success;
        return (
          <Rect
            key={i}
            x={startX + i * (barW + gap)}
            y={boxSize - 4 - h}
            width={barW}
            height={h}
            radius={2}
            fill={fill}
            opacity={i === 2 && !snap.gpu.available ? 0.25 : 0.95}
            interactive={false}
          />
        );
      })}
    </Rect>
  );
}

const plugin: DesktopPlugin = {
  api: 1,
  nativeShortcuts: true,
  service: { render: SystemMonitorService },
  render: SystemMonitorHUD,
  face: { render: SystemMonitorFace },
  sheet: { render: SystemMonitorSheet, height: 394 },
  actions: {
    "toggle-hud": () => toggleHud(),
  },
};

export default plugin;
