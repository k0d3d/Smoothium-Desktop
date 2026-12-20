import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Rect, Text } from "smoothium";
import helper from "../../system/helpers/recorderd.py?url";
import type { DesktopPlugin, ServiceProps, SurfaceProps } from "../../shell/Plugins.js";

type Status = "idle" | "picking" | "recording" | "saving";
interface State {
  status: Status;
  path?: string;
  since?: number;
  error?: string;
}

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
    const text = String(message.message ?? "");
    if (message.type === "picker") {
      update({ status: "picking" });
    } else if (message.type === "started") {
      update({ status: "recording", path: String(message.path), since: Date.now(), error: undefined });
    } else if (message.type === "saved") {
      const path = String(message.path);
      update({ status: "idle", path, since: undefined });
      notifyUser?.({ title: "Recording saved", body: path }, { always: true });
    } else if (message.type === "error") {
      update({ status: "idle", since: undefined, error: text });
      notifyUser?.({ title: "Recording failed", body: text }, { always: true });
    }
  });
  child.stderr.setEncoding("utf8");
  createInterface({ input: child.stderr }).on("line", (line) => {
    if (line.startsWith("capture: state") && line.includes("error")) {
      console.warn("[recorder]", line);
    }
  });
  child.on("exit", () => {
    daemonProcess = null;
    if (state.status === "recording" || state.status === "picking") {
      update({ status: "idle", since: undefined, error: "The recorder stopped unexpectedly." });
    }
  });
  return child;
}

function send(command: Record<string, unknown>): void {
  daemon().stdin.write(JSON.stringify(command) + "\n");
}

function startRecording(audio: string, fps: number): void {
  if (state.status === "recording" || state.status === "picking") return;
  update({ status: "picking", error: undefined });
  send({ cmd: "start", audio, fps });
}

function stopRecording(): void {
  if (state.status !== "recording") return;
  update({ status: "saving" });
  send({ cmd: "stop" });
}

function toggleRecording(settings: Record<string, unknown>): void {
  if (state.status === "recording") stopRecording();
  else startRecording(String(settings.audio ?? "system"), Number(settings.fps ?? 30));
}

function formatElapsed(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function useElapsed(since: number | undefined, running: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since || !running) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since, running]);
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
}

const audioChoices = [
  ["system", "System"],
  ["mic", "Mic"],
  ["both", "Both"],
  ["none", "Off"],
] as const;

/** Quick controls sheet: start or stop, and what to record. */
function RecorderSheet({ tokens, Action, settings, setSetting, setHeight, form }: SurfaceProps) {
  const { color, hairline, radius, type } = tokens;
  const recorder = useRecorder();
  const elapsed = useElapsed(recorder.since, recorder.status === "recording");
  const recording = recorder.status === "recording";
  const busy = recorder.status === "picking" || recorder.status === "saving";
  const audio = String(settings.audio ?? "system");
  const width = 344;
  const choiceWidth = Math.floor((width - 3 * 6) / 4);
  const status = recording ? `${formatElapsed(elapsed)} · Recording`
    : recorder.status === "picking" ? "Choose what to share in the picker"
    : recorder.status === "saving" ? "Saving the recording…" : "Ready to record";
  const detail = recording && recorder.path ? recorder.path.split("/").at(-1) : undefined;

  useEffect(() => {
    setHeight?.(recorder.error ? 196 : 168);
  }, [setHeight, recorder.error]);

  return <>
    <Text y={0} width={width} maxLines={1} {...type.header} color={color.text} interactive={false}>
      {status}
    </Text>
    {detail && <Text y={26} width={width} maxLines={1} {...type.caption} font={type.mono}
      color={color.textSecondary} interactive={false}>{detail}</Text>}
    {recorder.error && <Text y={recording ? 26 : 26} width={width} maxLines={2} {...type.caption}
      color={color.danger} interactive={false}>{recorder.error}</Text>}

    <Text y={52} width={width} {...type.caption} color={color.textSecondary} interactive={false}>
      Audio
    </Text>
    {audioChoices.map(([value, label], i) => {
      const active = audio === value;
      return <Action key={value} x={i * (choiceWidth + 6)} y={72} width={choiceWidth} height={34}
        active={active} disabled={recording}
        press={() => void setSetting?.("audio", value)}>
        <Text y={8} width={choiceWidth} align="center" {...type.label}
          color={active ? color.text : color.textSecondary} interactive={false}>{label}</Text>
      </Action>;
    })}

    <Action y={120} width={width} height={44} active={recording || !busy}
      disabled={busy} press={() => (recording ? stopRecording() : startRecording(audio, Number(settings.fps ?? 30)))}>
      <Rect x={12} y={15} width={14} height={14} radius={recording ? radius.micro : radius.pill}
        fill={recording ? color.danger : color.accent} interactive={false} />
      <Text x={38} y={12} width={width - 60} maxLines={1} {...type.label} weight={600}
        color={color.text} interactive={false}>
        {recording ? "Stop recording" : busy ? "Starting…" : "Start recording"}
      </Text>
    </Action>
    {form && <Rect y={164} width={width} height={1} fill={hairline.color} interactive={false} />}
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
  return null;
}

const plugin: DesktopPlugin = {
  api: 1,
  nativeShortcuts: true,
  sheet: { render: RecorderSheet, height: 168 },
  service: { render: Bridge },
  actions: {
    toggle: (settings) => toggleRecording(settings),
    start: (settings) => startRecording(String(settings.audio ?? "system"), Number(settings.fps ?? 30)),
    stop: () => stopRecording(),
  },
};

export default plugin;
