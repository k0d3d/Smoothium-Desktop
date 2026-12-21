import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Rect, Screen, Text, useKeyboardGrab, type StageDragEvent } from "smoothium";
import helper from "../../system/helpers/recorderd.py?url";
import type { DesktopPlugin, OverlayProps, ServiceProps, SurfaceProps } from "../../shell/Plugins.js";
import { canStart, elapsedSeconds, normalizeRegion, transition, type Region, type State } from "./state.js";

/*
 * The recorder's state lives here because the Quick controls sheet, the
 * shortcut actions and the background service are separate components of one
 * plugin; they share this small store instead of reaching into each other.
 */
let state: State = { status: "idle" };
const listeners = new Set<() => void>();
let notifyUser: ServiceProps["notify"] | null = null;

function update(patch: Partial<State>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function useRecorder(): State {
  return useSyncExternalStore(subscribe, () => state);
}

let daemonProcess: ChildProcessWithoutNullStreams | null = null;

/** Start the recording engine on first use and keep it for the session. */
function daemon(): ChildProcessWithoutNullStreams {
  if (daemonProcess && daemonProcess.exitCode === null) return daemonProcess;
  const child = spawn("/usr/bin/python3", ["-I", helper], { stdio: ["pipe", "pipe", "pipe"] });
  daemonProcess = child;
  child.stdout.setEncoding("utf8");
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    state = transition(state, message);
    for (const listener of listeners) listener();
    if (message.type === "saved") {
      const path = String(message.path);
      notifyUser?.({ title: "Recording saved", body: path }, { always: true });
    } else if (message.type === "exported") {
      notifyUser?.({ title: "Export saved", body: String(message.path) }, { always: true });
    } else if (message.type === "warning") {
      console.debug("[recorder]", message.message);
    } else if (message.type === "error") {
      notifyUser?.({ title: "Recording failed", body: state.error }, { always: true });
    }
  });
  child.stderr.setEncoding("utf8");
  createInterface({ input: child.stderr }).on("line", (line) => {
    console.debug("[recorder]", line);
  });
  const failed = (error: Error) => {
    if (daemonProcess !== child) return;
    state = transition(state, {type:"error", message:error.message});
    for (const listener of listeners) listener();
  };
  child.on("error", failed);
  child.stdin.on("error", failed);
  child.on("exit", () => {
    if (daemonProcess !== child) return;
    daemonProcess = null;
    if (state.status !== "idle") {
      update({ status: "idle", since: undefined, error: "The recorder stopped unexpectedly." });
    }
  });
  return child;
}

function send(command: Record<string, unknown>): void {
  daemon().stdin.write(JSON.stringify(command) + "\n");
}

function startRecording(settings: Record<string, unknown>): void {
  if (!canStart(state)) return;
  update({ status: "picking", error: undefined });
  const region = settings.region as Region | undefined;
  send({ cmd: "start", audio:settings.audio ?? "system", fps:settings.fps ?? 30,
    source:settings.source ?? "monitor", countdown:settings.countdown ?? 3,
    encoder:settings.encoder ?? "auto",
    ...(region ? { region } : {}) });
}

/* Region selection is a transient mode of the HUD component, shared here so
 * the sheet can ask for it. */
let selectingRegion = false;
const regionListeners = new Set<() => void>();
function setSelectingRegion(value: boolean): void {
  selectingRegion = value;
  for (const listener of regionListeners) listener();
}
function subscribeRegion(listener: () => void): () => void {
  regionListeners.add(listener);
  return () => { regionListeners.delete(listener); };
}

function stopRecording(): void {
  if (state.status === "idle" || state.status === "saving") return;
  update({ status: "saving" });
  send({ cmd: "stop" });
}

function toggleRecording(settings: Record<string, unknown>): void {
  if (state.status === "exporting") return;
  if (state.status !== "idle") stopRecording();
  else startRecording(settings);
}

function exportRecording(format: "webm" | "gif", trimStart: number): void {
  if (state.status !== "idle" || !state.path) return;
  update({ status: "exporting", error: undefined });
  send({ cmd: "export", path: state.path, format, start: trimStart });
}

/** Pause/resume only: when idle (or busy) this is a no-op and never starts the engine. */
function togglePause(): void {
  if (state.status === "recording") send({cmd:"pause"});
  else if (state.status === "paused") send({cmd:"resume"});
}

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function useElapsed(recorder: State): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (recorder.status !== "recording") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [recorder.status]);
  return elapsedSeconds(recorder, now);
}

const audioChoices = [
  ["system", "System"],
  ["mic", "Mic"],
  ["both", "Both"],
  ["none", "Off"],
] as const;

/** Quick controls sheet: start or stop, and what to record. */
function RecorderSheet({ tokens, Action, settings, setSetting, setHeight, close }: SurfaceProps) {
  const { color, radius, type } = tokens;
  const recorder = useRecorder();
  const elapsed = useElapsed(recorder);
  const [trim, setTrim] = useState(0);
  const recording = recorder.status === "recording" || recorder.status === "paused";
  const busy = recorder.status !== "idle" && !recording;
  const audio = String(settings.audio ?? "system");
  const width = 344;
  const choiceWidth = Math.floor((width - 3 * 6) / 4);
  const status = recording ? `${formatElapsed(elapsed)} · ${recorder.status === "paused" ? "Paused" : "Recording"}`
    : recorder.status === "picking" ? "Choose what to share in the picker"
    : recorder.status === "countdown" ? `Recording in ${recorder.countdown}…`
    : recorder.status === "saving" ? "Saving the recording…"
    : recorder.status === "exporting" ? "Exporting…" : "Ready to record";
  const detail = recording && recorder.path ? recorder.path.split("/").at(-1) : undefined;

  useEffect(() => {
    setHeight?.(350);
  }, [setHeight, recorder.error]);

  return <>
    <Text y={0} width={width} maxLines={1} {...type.header} color={color.text} interactive={false}>
      {status}
    </Text>
    {detail && <Text y={26} width={width} maxLines={1} {...type.caption} font={type.mono}
      color={color.textSecondary} interactive={false}>{detail}</Text>}
    {recorder.error && <Text y={26} width={width} maxLines={2} {...type.caption}
      color={color.danger} interactive={false}>{recorder.error}</Text>}

    <Text y={66} width={width} {...type.caption} color={color.textSecondary} interactive={false}>
      Audio
    </Text>
    {audioChoices.map(([value, label], i) => {
      const active = audio === value;
      return <Action key={value} x={i * (choiceWidth + 6)} y={86} width={choiceWidth} height={44}
        active={active} disabled={!canStart(recorder)}
        press={() => void setSetting?.("audio", value)}>
        <Text y={13} width={choiceWidth} align="center" {...type.label}
          color={active ? color.text : color.textSecondary} interactive={false}>{label}</Text>
      </Action>;
    })}

    {([["monitor", "Display"], ["window", "Window"]] as const).map(([value, label], i) =>
      <Action key={value} x={i * 116} y={142} width={110} height={44}
        active={String(settings.source ?? "monitor") === value} disabled={!canStart(recorder)}
        press={() => void setSetting?.("source", value)}>
        <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>{label}</Text>
      </Action>)}
    <Action x={232} y={142} width={110} height={44} disabled={!canStart(recorder)}
      press={() => { close?.(); setSelectingRegion(true); }}>
      <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>Region…</Text>
    </Action>
    <Action y={198} width={110} height={44} disabled={!canStart(recorder)}
      press={() => void setSetting?.("fps", Number(settings.fps ?? 30) === 30 ? 60 : 30)}>
      <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>
        {String(settings.fps ?? 30)} fps
      </Text>
    </Action>
    <Action x={116} y={198} width={110} height={44} disabled={!canStart(recorder)}
      press={() => void setSetting?.("countdown", Number(settings.countdown ?? 3) ? 0 : 3)}>
      <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>
        Delay: {String(settings.countdown ?? 3)}s
      </Text>
    </Action>
    <Action x={232} y={198} width={110} height={44} disabled={!canStart(recorder)}
      press={() => {
        const encoders = ["auto", "software", "hardware"];
        const next = encoders[(encoders.indexOf(String(settings.encoder ?? "auto")) + 1) % 3];
        void setSetting?.("encoder", next);
      }}>
      <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>
        Encoder: {String(settings.encoder ?? "auto")}
      </Text>
    </Action>
    <Action y={254} width={width} height={44} active={recording || !busy}
      disabled={recorder.status === "saving" || recorder.status === "exporting"} press={() => {
        if (!canStart(recorder)) stopRecording();
        else { close?.(); startRecording(settings); }
      }}>
      <Rect x={12} y={15} width={14} height={14} radius={recording ? radius.micro : radius.pill}
        fill={recording ? color.danger : color.accent} interactive={false} />
      <Text x={38} y={12} width={width - 60} maxLines={1} {...type.label} weight={600}
        color={color.text} interactive={false}>
        {recording ? "Stop & save" : recorder.status === "saving" ? "Saving…" : busy ? "Cancel" : "Start recording"}
      </Text>
    </Action>
    {recording && <Action y={306} width={width} height={44} press={togglePause}>
      <Text y={13} width={width} align="center" {...type.label} color={color.text} interactive={false}>
        {recorder.status === "paused" ? "Resume recording" : "Pause recording"}
      </Text>
    </Action>}
    {!recording && recorder.path && <>
      <Action y={306} width={110} height={44} disabled={recorder.status === "exporting"}
        press={() => exportRecording("webm", trim)}>
        <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>
          {recorder.status === "exporting" ? "Exporting…" : "WebM"}
        </Text>
      </Action>
      <Action x={116} y={306} width={110} height={44} disabled={recorder.status === "exporting"}
        press={() => exportRecording("gif", trim)}>
        <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>GIF</Text>
      </Action>
      <Action x={232} y={306} width={110} height={44} press={() => setTrim(t => t === 0 ? 5 : t === 5 ? 15 : 0)}>
        <Text y={13} width={110} align="center" {...type.label} color={color.text} interactive={false}>
          Trim +{trim}s
        </Text>
      </Action>
    </>}
  </>;
}

/** Headless background component: owns the notification channel for the store. */
function Bridge({ notify }: ServiceProps) {
  useEffect(() => {
    notifyUser = notify;
    return () => {
      notifyUser = null;
    };
  }, [notify]);
  useEffect(() => () => {
    // Disabling/reloading the plugin finalizes before the helper exits.
    daemonProcess?.stdin.end('{"cmd":"quit"}\n');
  }, []);
  return null;
}

function RecorderHUD({target, blocked, tokens, Action, settings}: OverlayProps) {
  const recorder = useRecorder();
  const elapsed = useElapsed(recorder);
  const selecting = useSyncExternalStore(subscribeRegion, () => selectingRegion);
  const [box, setBox] = useState<Region | undefined>(undefined);
  const [annotating, setAnnotating] = useState(false);
  const [strokes, setStrokes] = useState<Array<{x: number; y: number}>>([]);
  useEffect(() => { setAnnotating(false); setStrokes([]); }, [recorder.since]);
  useKeyboardGrab(selecting && !blocked ? ({pressed, key}) => {
    if (pressed && key === "Escape") { setSelectingRegion(false); setBox(undefined); }
  } : null);
  if (selecting && target && !blocked) {
    const {color} = tokens;
    const shade = {fill: color.base, opacity: 0.46, interactive: false} as const;
    function drag(e: StageDragEvent, done = false) {
      const gx = Math.round(e.grabX ?? 0), gy = Math.round(e.grabY ?? 0);
      const region = normalizeRegion(gx, gy, e.x + gx, e.y + gy);
      if (done) {
        setSelectingRegion(false);
        setBox(undefined);
        if (region.width >= 16 && region.height >= 16)
          startRecording({ ...settings, source: "monitor", region });
      } else setBox(region.width && region.height ? region : undefined);
    }
    const b = box;
    return <Screen output={target.name} excludeFromCapture>
      <Rect width={target.width} height={target.height} fill="transparent" cursor="crosshair" draggable
        onDragStart={e => drag(e)} onDrag={e => drag(e)} onDragEnd={e => drag(e, true)} />
      {b ? <>
        <Rect {...shade} width={target.width} height={b.y} />
        <Rect {...shade} y={b.y + b.height} width={target.width} height={target.height - b.y - b.height} />
        <Rect {...shade} y={b.y} width={b.x} height={b.height} />
        <Rect {...shade} x={b.x + b.width} y={b.y} width={target.width - b.x - b.width} height={b.height} />
        <Rect x={b.x} y={b.y} width={b.width} height={b.height} fill="transparent"
          border={{width: 2, color: color.accent}} interactive={false} />
      </> : <Rect {...shade} width={target.width} height={target.height} />}
      {!b && <Text y={32} width={target.width} align="center" {...tokens.type.label}
        color={color.text} interactive={false}>Drag to select a region · Esc to cancel</Text>}
    </Screen>;
  }
  if (blocked || !target || recorder.status === "idle" || recorder.status === "picking") return null;
  const {color, radius, type, border, elevation, glassFill, blur} = tokens;
  const running = recorder.status === "recording" || recorder.status === "paused";
  const micOn = recorder.audio === "mic" || recorder.audio === "both";
  const level = recorder.status === "recording" ? (recorder.level ?? 0) : 0;
  const lit = Math.round(level * 12);
  const label = recorder.status === "countdown" ? `-${recorder.countdown}s`
    : recorder.status === "saving" ? "Saving"
    : formatElapsed(elapsed);
  const width = Math.min(400 + (strokes.length ? 56 : 0), target.width - 24);
  let bx = width - 8;
  const stopW = 62; bx -= stopW;
  const stopX = bx; bx -= 6;
  const penW = 46; bx -= penW;
  const penX = bx; bx -= 6;
  let clearX = -1;
  if (strokes.length) { bx -= 52; clearX = bx; bx -= 6; }
  const pauseW = 56; bx -= pauseW;
  const pauseX = bx;
  function annotateDrag(e: StageDragEvent, done = false) {
    if (done) return;
    const x = Math.round(e.x + (e.grabX ?? 0)), y = Math.round(e.y + (e.grabY ?? 0));
    setStrokes(old => {
      const last = old[old.length - 1];
      return !last || Math.abs(last.x - x) + Math.abs(last.y - y) >= 6 ? [...old, {x, y}] : old;
    });
  }
  return <>
    {strokes.length > 0 && <Screen output={target.name}>
      {annotating && <Rect width={target.width} height={target.height} fill="transparent"
        cursor="crosshair" draggable onDrag={e => annotateDrag(e)} onDragEnd={e => annotateDrag(e, true)} />}
      {strokes.map((p, i) =>
        <Rect key={i} x={p.x - 4} y={p.y - 4} width={8} height={8} radius={radius.pill}
          fill={color.danger} interactive={false} />)}
    </Screen>}
    <Screen output={target.name} excludeFromCapture>
    <Rect x={Math.round((target.width - width) / 2)} y={Math.max(12, target.height - 66)}
      width={width} height={52} radius={radius.pill} fill={glassFill} blur={blur || undefined}
      border={border} shadow={elevation.popup}>
      <Rect x={14} y={21} width={10} height={10} radius={radius.pill}
        fill={recorder.status === "paused" ? color.warning : color.danger} interactive={false} />
      <Text x={30} y={17} width={52} {...type.label} font={type.mono} color={color.text} interactive={false}>{label}</Text>
      {Array.from({length: 12}, (_, i) =>
        <Rect key={i} x={88 + i * 7} y={23} width={5} height={6} radius={2}
          fill={i < lit ? (i > 9 ? color.danger : i > 7 ? color.warning : color.success)
                         : color.surfacePressed} interactive={false} />)}
      <Rect x={178} y={21} width={8} height={8} radius={radius.pill}
        fill={micOn ? color.success : color.surfacePressed} interactive={false} />
      <Text x={190} y={18} width={30} {...type.caption} color={micOn ? color.text : color.textSecondary}
        interactive={false}>MIC</Text>
      <Action x={pauseX} y={8} width={pauseW} height={36} disabled={!running} press={togglePause}>
        <Text y={9} width={pauseW} align="center" {...type.label} color={color.text} interactive={false}>
          {recorder.status === "paused" ? "Resume" : "Pause"}
        </Text>
      </Action>
      {clearX >= 0 && <Action x={clearX} y={8} width={52} height={36} press={() => setStrokes([])}>
        <Text y={9} width={52} align="center" {...type.label} color={color.text} interactive={false}>Clear</Text>
      </Action>}
      <Action x={penX} y={8} width={penW} height={36} active={annotating} disabled={!running}
        press={() => setAnnotating(a => !a)}>
        <Text y={9} width={penW} align="center" {...type.label} color={color.text} interactive={false}>Pen</Text>
      </Action>
      <Action x={stopX} y={8} width={stopW} height={36}
        disabled={recorder.status === "saving"} press={() => { setAnnotating(false); setStrokes([]); stopRecording(); }}>
        <Text y={9} width={stopW} align="center" {...type.label} color={color.text} interactive={false}>
          {running ? "Stop" : "Cancel"}
        </Text>
      </Action>
    </Rect>
    </Screen>
  </>;
}

function RecorderFace({size, tokens}: SurfaceProps) {
  const recorder = useRecorder();
  return <Rect x={Math.round((size - 12) / 2)} y={Math.round((size - 12) / 2)}
    width={12} height={12} radius={tokens.radius.pill}
    fill={recorder.status === "idle" ? tokens.color.textSecondary : tokens.color.danger} />;
}

const plugin: DesktopPlugin = {
  api: 1,
  nativeShortcuts: true,
  render: RecorderHUD,
  face: {render: RecorderFace},
  sheet: { render: RecorderSheet, height: 350 },
  service: { render: Bridge },
  actions: {
    toggle: (settings) => toggleRecording(settings),
    start: (settings) => startRecording(settings),
    stop: () => stopRecording(),
    pause: () => togglePause(),
  },
};

export default plugin;
