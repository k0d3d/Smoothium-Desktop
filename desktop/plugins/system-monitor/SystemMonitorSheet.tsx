import { useEffect, useMemo, useState } from "react";
import { Group, Rect, Text } from "smoothium";
import { Icon, ScrollView } from "smoothium/ui";
import type { SurfaceProps } from "../../shell/Plugins.js";
import {
  formatBytes,
  formatUptime,
  topProcesses,
  usageSeverity,
  type ProcessEntry,
} from "./metrics.js";
import {
  fetchProcesses,
  sampleNow,
  terminateProcess,
  toggleHud,
  useHudOpen,
  useSystemSnapshot,
} from "./store.js";

const ICON_CPU = "/usr/share/icons/Adwaita/symbolic/devices/computer-symbolic.svg";
const ICON_PROCS = "/usr/share/icons/Adwaita/symbolic/actions/system-run-symbolic.svg";
const ICON_REFRESH = "/usr/share/icons/Adwaita/symbolic/actions/view-refresh-symbolic.svg";
const ICON_STOP = "/usr/share/icons/Adwaita/symbolic/actions/process-stop-symbolic.svg";

function severityColor(percent: number, warnThreshold: number, color: SurfaceProps["tokens"]["color"]): string {
  const sev = usageSeverity(percent, warnThreshold);
  return sev === "critical" ? color.danger : sev === "warn" ? color.warning : color.success;
}

interface MetricCardProps {
  y: number;
  width: number;
  title: string;
  percent: number;
  subtitle: string;
  badge?: string;
  history: readonly number[];
  warnThreshold: number;
  tokens: SurfaceProps["tokens"];
}

/** Telemetry card with live percentage, metadata, 28-sample sparkline, and progress bar. */
function MetricCard({ y, width, title, percent, subtitle, badge, history, warnThreshold, tokens }: MetricCardProps) {
  const { color, hairline, radius, type } = tokens;
  const barColor = severityColor(percent, warnThreshold, color);
  const innerW = width - 24;
  const barCount = 28;
  const barW = 8;
  const gap = Math.max(2, Math.floor((innerW - barCount * barW) / (barCount - 1)));
  const chartW = barCount * barW + (barCount - 1) * gap;
  const chartX = Math.round((width - chartW) / 2);
  const pad = Math.max(0, barCount - history.length);
  const fillW = Math.max(percent > 0 ? 4 : 0, Math.round((innerW * Math.min(100, percent)) / 100));

  return (
    <Rect y={y} width={width} height={92} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
      {/* Title + optional temp/swap badge + large mono percentage */}
      <Text x={12} y={9} width={110} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
        {title}
      </Text>
      {badge && (
        <Text x={118} y={10} width={130} align="end" maxLines={1} {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
          {badge}
        </Text>
      )}
      <Text x={width - 82} y={7} width={70} align="end" {...type.title} font={type.mono} color={barColor} interactive={false}>
        {percent}%
      </Text>

      {/* Subtitle telemetry */}
      <Text x={12} y={29} width={innerW} maxLines={1} {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
        {subtitle}
      </Text>

      {/* 28-sample sparkline */}
      {Array.from({ length: barCount }, (_, i) => {
        const val = i < pad ? 0 : (history[i - pad] ?? 0);
        const h = val > 0 ? Math.max(3, Math.round((val / 100) * 26)) : 2;
        const fill = val > 0 ? severityColor(val, warnThreshold, color) : color.surfacePressed;
        return (
          <Rect
            key={i}
            x={chartX + i * (barW + gap)}
            y={74 - h}
            width={barW}
            height={h}
            radius={2}
            fill={fill}
            opacity={val > 0 ? 0.85 : 0.45}
            interactive={false}
          />
        );
      })}

      {/* Bottom progress track */}
      <Rect x={12} y={81} width={innerW} height={4} radius={radius.pill} fill={color.surfacePressed} interactive={false}>
        {fillW > 0 && <Rect width={fillW} height={4} radius={radius.pill} fill={barColor} interactive={false} />}
      </Rect>
    </Rect>
  );
}

/** System Monitor panel sheet: Overview (CPU/Memory/GPU sparklines) + Processes tab. */
export function SystemMonitorSheet({ tokens, form, settings, setHeight }: SurfaceProps) {
  const { color, hairline, radius, type } = tokens;
  const snap = useSystemSnapshot();
  const hudOpen = useHudOpen();
  const warnThreshold = Number(settings["warn-threshold"] ?? 85);

  const [tab, setTab] = useState<"overview" | "processes">("overview");
  const [sortBy, setSortBy] = useState<"cpu" | "memory">("cpu");
  const [procs, setProcs] = useState<ProcessEntry[]>([]);
  const [armedPid, setArmedPid] = useState<number | null>(null);

  const width = 344;
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;

  // Poll processes only while the Processes tab is open.
  useEffect(() => {
    if (tab !== "processes") return;
    let alive = true;
    const load = () => {
      void fetchProcesses().then(list => {
        if (alive) setProcs(list);
      });
    };
    load();
    const id = setInterval(load, 2500);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tab]);

  const ranked = useMemo(() => topProcesses(procs, sortBy, 12), [procs, sortBy]);

  const overviewH = 48 + 3 * 102 + 40; // tabs + 3 cards (92+10) + footer
  const procRowH = 44;
  const procGap = 6;
  const procContentH = ranked.length ? ranked.length * (procRowH + procGap) - procGap : 88;
  const procViewportH = Math.min(296, procContentH);
  const processesH = 86 + procViewportH + 8;
  const totalHeight = tab === "overview" ? overviewH : processesH;

  useEffect(() => {
    setHeight?.(totalHeight);
  }, [setHeight, totalHeight]);

  const loadStr = `${snap.loadAvg[0].toFixed(2)} · ${snap.loadAvg[1].toFixed(2)} · ${snap.loadAvg[2].toFixed(2)}`;
  const cpuSub = `${snap.cpuThreads} threads · load ${loadStr}`;
  const memSub = `${formatBytes(snap.memory.usedBytes)} / ${formatBytes(snap.memory.totalBytes)}`;
  const memBadge = snap.memory.swapUsedBytes > 0
    ? `Swap ${formatBytes(snap.memory.swapUsedBytes)}`
    : `Cache ${formatBytes(snap.memory.cachedBytes)}`;
  const gpuSub = snap.gpu.available
    ? snap.gpu.vramTotalBytes > 0
      ? `VRAM ${formatBytes(snap.gpu.vramUsedBytes)} / ${formatBytes(snap.gpu.vramTotalBytes)} (${snap.gpu.vramPercent}%)`
      : `${snap.gpu.name} active`
    : "No DRM GPU telemetry detected";

  return (
    <Group width={width} height={totalHeight}>
      {/* Segmented top switcher: Overview | Processes */}
      <Rect width={width} height={36} radius={radius.control} fill={color.surface} border={hairline}>
        {([
          ["overview", "Overview", ICON_CPU],
          ["processes", "Processes", ICON_PROCS],
        ] as const).map(([id, label, icon], i) => {
          const active = tab === id;
          return (
            <Rect
              key={id}
              x={4 + i * 170}
              y={4}
              width={166}
              height={28}
              radius={radius.micro}
              fill={active ? activeFill : "transparent"}
              border={active ? { width: 1, color: color.accent } : undefined}
              cursor="pointer"
              onPointerDown={() => {
                setTab(id);
                setArmedPid(null);
              }}
            >
              <Icon src={icon} size={14} x={34} y={7} tint={active ? color.accent : color.textSecondary} interactive={false} />
              <Text
                x={54}
                y={6}
                width={102}
                maxLines={1}
                {...type.caption}
                weight={active ? 600 : 500}
                color={active ? color.text : color.textSecondary}
                interactive={false}
              >
                {label}
              </Text>
            </Rect>
          );
        })}
      </Rect>

      {tab === "overview" ? (
        <>
          <MetricCard
            y={48}
            width={width}
            title="CPU"
            percent={snap.cpuPercent}
            subtitle={cpuSub}
            badge={snap.cpuTempC !== undefined ? `${snap.cpuTempC}°C` : undefined}
            history={snap.cpuHistory}
            warnThreshold={warnThreshold}
            tokens={tokens}
          />
          <MetricCard
            y={150}
            width={width}
            title="Memory"
            percent={snap.memory.percent}
            subtitle={memSub}
            badge={memBadge}
            history={snap.memHistory}
            warnThreshold={warnThreshold}
            tokens={tokens}
          />
          <MetricCard
            y={252}
            width={width}
            title={snap.gpu.available ? `GPU · ${snap.gpu.name}` : "GPU"}
            percent={snap.gpu.percent}
            subtitle={gpuSub}
            badge={snap.gpu.tempC !== undefined ? `${snap.gpu.tempC}°C` : undefined}
            history={snap.gpuHistory}
            warnThreshold={warnThreshold}
            tokens={tokens}
          />

          {/* Footer: uptime + Pin Floating HUD toggle */}
          <Text x={4} y={362} width={168} maxLines={1} {...type.caption} font={type.mono} color={color.textSecondary} interactive={false}>
            Up {formatUptime(snap.uptimeSeconds)}
          </Text>
          <Rect
            x={width - 156}
            y={354}
            width={156}
            height={32}
            radius={radius.control}
            fill={hudOpen ? activeFill : color.surface}
            border={hudOpen ? { width: 1, color: color.accent } : hairline}
            cursor="pointer"
            onPointerDown={toggleHud}
          >
            <Text y={8} width={156} align="center" {...type.caption} color={color.text} interactive={false}>
              {hudOpen ? "Hide Floating HUD" : "Pin Floating HUD"}
            </Text>
          </Rect>
        </>
      ) : (
        <>
          {/* Processes sort bar */}
          {([
            ["cpu", "Top CPU"],
            ["memory", "Top Memory"],
          ] as const).map(([key, label], i) => {
            const active = sortBy === key;
            return (
              <Rect
                key={key}
                x={i * 152}
                y={46}
                width={146}
                height={28}
                radius={radius.control}
                fill={active ? activeFill : color.surface}
                border={active ? { width: 1, color: color.accent } : hairline}
                cursor="pointer"
                onPointerDown={() => setSortBy(key)}
              >
                <Text y={6} width={146} align="center" {...type.caption} color={active ? color.text : color.textSecondary} interactive={false}>
                  {label}
                </Text>
              </Rect>
            );
          })}
          <Rect
            x={width - 36}
            y={46}
            width={36}
            height={28}
            radius={radius.control}
            fill={color.surface}
            border={hairline}
            cursor="pointer"
            onPointerDown={() => {
              sampleNow();
              void fetchProcesses().then(setProcs);
            }}
          >
            <Icon src={ICON_REFRESH} size={13} x={11} y={7} tint={color.textSecondary} interactive={false} />
          </Rect>

          {/* Scrollable process rows */}
          <Group y={86} width={width} height={procViewportH}>
            {!ranked.length ? (
              <Rect width={width} height={80} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
                <Text y={30} width={width} align="center" {...type.caption} color={color.textSecondary} interactive={false}>
                  Loading processes…
                </Text>
              </Rect>
            ) : (
              <ScrollView width={width} height={procViewportH} bounces={false} contentStyle={{ height: procContentH + 4 }}>
                <Group width={width} height={procContentH}>
                  {ranked.map((proc, i) => {
                    const rowY = i * (procRowH + procGap);
                    const armed = armedPid === proc.pid;
                    const cpuCol = severityColor(Math.min(100, proc.cpu), warnThreshold, color);
                    return (
                      <Rect
                        key={proc.pid}
                        y={rowY}
                        width={width}
                        height={procRowH}
                        radius={radius.control}
                        fill={color.surface}
                        border={armed ? { width: 1, color: color.danger } : hairline}
                      >
                        <Text x={10} y={6} width={164} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
                          {proc.name}
                        </Text>
                        <Text x={10} y={24} width={164} maxLines={1} {...type.micro} font={type.mono} color={color.textMuted} interactive={false}>
                          PID {proc.pid}{armed ? " · Tap again to end" : ""}
                        </Text>

                        <Text x={176} y={7} width={54} align="end" {...type.caption} font={type.mono} color={cpuCol} interactive={false}>
                          {proc.cpu.toFixed(1)}%
                        </Text>
                        <Text x={234} y={7} width={68} align="end" {...type.caption} font={type.mono} color={color.textSecondary} interactive={false}>
                          {formatBytes(proc.rssBytes)}
                        </Text>
                        <Text x={176} y={25} width={54} align="end" {...type.micro} color={color.textMuted} interactive={false}>
                          CPU
                        </Text>
                        <Text x={234} y={25} width={68} align="end" {...type.micro} color={color.textMuted} interactive={false}>
                          RAM
                        </Text>

                        <Rect
                          x={width - 34}
                          y={8}
                          width={26}
                          height={28}
                          radius={radius.micro}
                          fill={armed ? color.danger + "33" : color.surfaceHover}
                          border={armed ? { width: 1, color: color.danger } : undefined}
                          cursor="pointer"
                          onPointerDown={() => {
                            if (armed) {
                              setArmedPid(null);
                              terminateProcess(proc.pid, proc.name);
                              setTimeout(() => void fetchProcesses().then(setProcs), 400);
                            } else {
                              setArmedPid(proc.pid);
                            }
                          }}
                        >
                          <Icon src={ICON_STOP} size={13} x={6} y={7} tint={armed ? color.danger : color.textSecondary} interactive={false} />
                        </Rect>
                      </Rect>
                    );
                  })}
                </Group>
              </ScrollView>
            )}
          </Group>
        </>
      )}
    </Group>
  );
}
