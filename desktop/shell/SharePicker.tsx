import { useEffect, useState } from "react";
import {
  acceptShare, cancelShare, Group, Image, Mirror, Rect, Screen, Text,
  instant, scale, tween, useKeyboardGrab, useOutputs, usePersistentState, useWindows,
  type OutputInfo, type ShareInfo,
} from "smoothium";
import { Icon, ScrollView } from "smoothium/ui";
import { memoryKey, memoryValue, rememberedChoice, sources } from "../policy/shareSources.js";
import { form, placement, theme } from "../settings.js";
import { iconFile, useApplications } from "../system/applications.js";
import { border, blur, color, easing, elevation, glassFill, hairline, radius, space, type } from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

const displayIcon = "/usr/share/icons/Adwaita/symbolic/devices/computer-symbolic.svg";
const closeIcon = "/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg";
const hoverMotion = theme.reduceMotion ? instant : tween(0.11, easing.snappy);

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function Request({request, output}: {request: ShareInfo; output: OutputInfo}) {
  const outputs = useOutputs();
  const windows = useWindows();
  const apps = useApplications();
  const allChoices = sources(request.types, outputs, windows);
  const hasBoth = request.types.includes("screen") && request.types.includes("window");
  const [tab, setTab] = useState<"all" | "screen" | "window">("all");
  const choices = allChoices.filter(c =>
    tab === "all" ? true : tab === "screen" ? c.key.startsWith("output:") : c.key.startsWith("window:"),
  );
  const [memory, setMemory] = usePersistentState<Record<string,string>>("desktop.share.memory", {});
  const known = rememberedChoice(allChoices, windows, memory[memoryKey(request.app)] ?? "");
  const [selected, select] = useState(() => known || (allChoices[0]?.key ?? ""));
  const choice = choices.find(c => c.key === selected) ?? choices[0];
  const index = choice ? choices.indexOf(choice) : -1;

  const width = Math.min(560, output.width - 32);
  const rowH = 62;
  const rowStep = rowH + 6;
  const tabOffset = hasBoth ? 42 : 0;
  const maxListH = Math.min(340, Math.max(124, output.height - 220 - tabOffset));
  const contentH = Math.max(rowH, choices.length * rowStep - 6);
  const listH = Math.min(maxListH, contentH);
  const height = 84 + tabOffset + listH + 68;
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;

  function move(delta: number) {
    if (!choices.length) return;
    const next = choices[Math.max(0, Math.min(choices.length - 1, index + delta))];
    if (next) select(next.key);
  }
  function share(target = choice) {
    if (!target) return;
    setMemory(old => ({...old, [memoryKey(request.app)]: memoryValue(target.key, windows)}));
    acceptShare(request.id, target.source);
  }

  useKeyboardGrab(({pressed, key}) => {
    if (!pressed) return;
    if (key === "Escape") cancelShare(request.id);
    if (key === "Up" || key === "Down") move(key === "Up" ? -1 : 1);
    if (key === "Return" || key === "KP_Enter") share();
  });

  function iconFor(appId: string): string | undefined {
    const lower = appId.toLowerCase();
    const match = apps.find(a =>
      a.id.toLowerCase() === lower || a.id.toLowerCase() === `${lower}.desktop` ||
      a.wmClass?.toLowerCase() === lower);
    return (match?.icon ? iconFile(match.icon) : iconFile(appId)) ?? undefined;
  }

  const listTop = 78 + tabOffset;
  const innerW = width - 2 * space.lg;

  return <>
    <Rect width={output.width} height={output.height} fill={color.base} opacity={0.55}
      onPointerDown={() => cancelShare(request.id)} />
    <Rect {...popupReveal(0.5, 0.5)} x={Math.round((output.width - width) / 2)} y={Math.round((output.height - height) / 2)}
      width={width} height={height} radius={radius.panel} fill={glassFill} blur={blur || undefined}
      border={border} shadow={elevation.popup} clip onWheel={e => move(Math.sign(e.delta))}>

      {/* Header */}
      <Text x={20} y={18} width={width - 76} maxLines={1} {...type.header} color={color.text}>
        Share or record screen
      </Text>
      <Text x={20} y={46} width={width - 76} maxLines={1} {...type.caption} color={color.textSecondary}>
        {request.app || "An application"} is requesting capture access · Click twice or press Enter
      </Text>
      <Rect x={width - 48} y={16} width={32} height={32} radius={radius.control}
        fill={color.surface} cursor="pointer" onPointerDown={() => cancelShare(request.id)}>
        <Icon src={closeIcon} size={14} x={9} y={9} tint={color.textSecondary} interactive={false} />
      </Rect>

      {/* Filter tabs when both screens & windows are offered */}
      {hasBoth && <Group x={space.lg} y={76} width={innerW} height={32}>
        {([["all", "All"], ["screen", "Screens"], ["window", "Windows"]] as const).map(([id, label], i) => {
          const active = tab === id;
          const tabW = 92;
          return <Rect key={id} x={i * (tabW + 6)} width={tabW} height={30} radius={radius.control}
            fill={active ? activeFill : color.surface}
            border={active ? {width: 1, color: color.accent} : hairline}
            cursor="pointer" transition={hoverMotion}
            onPointerDown={() => setTab(id)}>
            <Text y={7} width={tabW} align="center" {...type.caption}
              color={active ? color.text : color.textSecondary} interactive={false}>{label}</Text>
          </Rect>;
        })}
      </Group>}

      {/* Scrollable source cards */}
      <Group x={space.lg} y={listTop} width={innerW + 8} height={listH}>
        {!choices.length ? (
          <Rect width={innerW} height={rowH} radius={radius.container} fill={color.surface} border={hairline}>
            <Text y={21} width={innerW} align="center" {...type.body} color={color.textSecondary}>
              No available sources
            </Text>
          </Rect>
        ) : (
          <ScrollView width={innerW + 8} height={listH} bounces={false} contentStyle={{height: contentH + 6}}>
            <Group width={innerW} height={contentH}>
              {choices.map((item, i) => {
                const picked = item === choice;
                const isScreen = item.key.startsWith("output:");
                const out = isScreen ? outputs.find(o => o.name === item.key.slice(7)) : undefined;
                const win = !isScreen ? windows.find(w => w.id === Number(item.key.slice(7))) : undefined;
                const hz = out ? Math.round((out.currentMode.refresh || 60000) / 1000) : 60;
                const appIcon = win ? iconFor(win.appId) : undefined;
                const s = win ? Math.min(76 / Math.max(1, win.width), 46 / Math.max(1, win.height)) : 1;

                return <Rect key={item.key} y={i * rowStep} width={innerW} height={rowH}
                  radius={radius.container}
                  fill={picked ? activeFill : color.surface}
                  border={picked ? {width: 1, color: color.accent} : hairline}
                  cursor="pointer" transition={hoverMotion}
                  onPointerDown={() => {
                    if (picked) share(item);
                    else select(item.key);
                  }}>
                  {isScreen && out ? <>
                    <Rect x={10} y={10} width={76} height={42} radius={radius.control}
                      fill={color.surfaceHover} border={hairline} interactive={false}>
                      <Icon src={displayIcon} size={20} x={28} y={11} tint={color.text} interactive={false} />
                    </Rect>
                    <Text x={98} y={12} width={innerW - 114} maxLines={1} {...type.label} weight={600}
                      color={color.text} interactive={false}>
                      {out.description || out.model || out.name}
                    </Text>
                    <Text x={98} y={33} width={innerW - 114} maxLines={1} {...type.caption} font={type.mono}
                      color={color.textSecondary} interactive={false}>
                      {out.name} · {out.currentMode.width}×{out.currentMode.height} @ {hz} Hz · {Math.round(out.scale * 100)}%
                    </Text>
                  </> : win ? <>
                    <Rect x={10} y={8} width={76} height={46} radius={radius.micro}
                      fill={color.matte} border={hairline} clip interactive={false}>
                      <Mirror window={win.id}
                        x={Math.round((76 - win.width * s) / 2)}
                        y={Math.round((46 - win.height * s) / 2)}
                        width={Math.max(1, Math.round(win.width * s))}
                        height={Math.max(1, Math.round(win.height * s))} />
                    </Rect>
                    {appIcon && <Image src={appIcon} x={98} y={13} width={16} height={16} fit="contain" interactive={false} />}
                    <Text x={appIcon ? 120 : 98} y={12} width={innerW - (appIcon ? 136 : 114)} maxLines={1}
                      {...type.label} weight={600} color={color.text} interactive={false}>
                      {win.title || win.appId}
                    </Text>
                    <Text x={98} y={33} width={innerW - 114} maxLines={1} {...type.caption}
                      color={color.textSecondary} interactive={false}>
                      {win.appId.split(".").at(-1) || "Window"}
                    </Text>
                  </> : (
                    <Text x={space.md} y={21} width={innerW - 24} maxLines={1} {...type.label}
                      color={color.text} interactive={false}>{item.label}</Text>
                  )}
                </Rect>;
              })}
            </Group>
          </ScrollView>
        )}
      </Group>

      {/* Footer */}
      <Rect y={height - 60} width={width} height={1} fill={color.borderSubtle} interactive={false} />
      <Rect x={space.lg} y={height - 46} width={96} height={32} radius={radius.control}
        fill={color.surface} border={hairline} cursor="pointer"
        onPointerDown={() => cancelShare(request.id)}>
        <Text y={7} width={96} align="center" {...type.label} color={color.text} interactive={false}>Cancel</Text>
      </Rect>
      <Rect x={width - 124} y={height - 46} width={108} height={32} radius={radius.control}
        fill={choice ? activeFill : color.surface}
        border={choice ? {width: 1, color: color.accent} : hairline}
        opacity={choice ? 1 : 0.45}
        cursor={choice ? "pointer" : "default"}
        onPointerDown={() => share()}>
        <Text y={7} width={108} align="center" {...type.label}
          color={choice ? color.text : color.textMuted} interactive={false}>Start capture</Text>
      </Rect>
    </Rect>
  </>;
}

function ActiveBanner({running, output}: {running: readonly ShareInfo[]; output: OutputInfo}) {
  const [elapsed, setElapsed] = useState(0);
  const [hidden, setHidden] = useState(false);
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    const start = Date.now();
    setElapsed(0);
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - start) / 1000));
      setPulse(p => !p);
    }, 1000);
    return () => clearInterval(timer);
  }, [running.length]);

  if (hidden) return null;
  const pillW = 224;
  const x = Math.round((output.width - pillW) / 2);
  const y = placement.edge === "top" ? 68 : 14;

  return <Rect x={x} y={y} width={pillW} height={32} radius={radius.pill}
    fill={color.matte} border={{width: 1, color: color.danger}} shadow={elevation.popup}>
    <Rect x={14} y={12} width={8} height={8} radius={radius.pill}
      originX={0.5} originY={0.5}
      transform={[scale(pulse && !theme.reduceMotion ? 1.25 : 1)]}
      transition={theme.reduceMotion ? instant : tween(0.3, easing.snappy)}
      fill={color.danger} interactive={false} />
    <Text x={28} y={8} width={52} {...type.caption} font={type.mono} color={color.text} interactive={false}>
      {formatElapsed(elapsed)}
    </Text>
    <Rect x={84} y={4} width={96} height={24} radius={radius.pill}
      fill={color.surfaceHover} cursor="pointer"
      onPointerDown={() => running.forEach(s => cancelShare(s.id))}>
      <Text y={4} width={96} align="center" {...type.caption} color={color.text} interactive={false}>
        {running.length === 1 ? "Stop capture" : `Stop all (${running.length})`}
      </Text>
    </Rect>
    <Rect x={186} y={4} width={28} height={24} radius={radius.pill}
      cursor="pointer" onPointerDown={() => setHidden(true)}>
      <Icon src={closeIcon} size={12} x={8} y={6} tint={color.textSecondary} interactive={false} />
    </Rect>
  </Rect>;
}

export function SharePicker({shares, output}: {shares: readonly ShareInfo[]; output: OutputInfo}) {
  const outputs = useOutputs();
  const pending = shares.find(s => s.source === null);
  const running = shares.filter(s => s.source !== null);
  if (!shares.length) return null;
  // On multi-monitor setups, place the recording pill on a non-captured monitor if available.
  const capturedOutputs = new Set(running.map(s => s.output).filter(Boolean));
  const bannerOutput = outputs.find(o => o.enabled && !capturedOutputs.has(o.name)) ?? output;

  return <>
    {!!running.length && <Screen output={bannerOutput.name} excludeFromCapture>
      <ActiveBanner running={running} output={bannerOutput} />
    </Screen>}
    {pending && <Screen output={output.name}>
      <Request key={pending.id} request={pending} output={output} />
    </Screen>}
  </>;
}
