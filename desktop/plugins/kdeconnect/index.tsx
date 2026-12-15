import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { useEffect, useRef, useState } from "react";
import { Rect, Text } from "smoothium";
import { Icon } from "smoothium/ui";
import helper from "../../system/helpers/gsconnect.py?url";
import type { DesktopPlugin, OverlayProps } from "../../shell/Plugins.js";

interface Battery { charging: boolean; level: number; time: number }
interface Device {
  id: string; path: string; name: string; icon: string;
  connected: boolean; paired: boolean; battery: Battery | null;
}
interface Snapshot { available: boolean; reason?: string; devices: Device[] }

type FaceProps = Pick<OverlayProps, "tokens"> & { size: number };
type SheetProps = Pick<OverlayProps, "tokens" | "Action" | "notify" | "form"> & {
  invoke: (key: string) => void | Promise<void>;
  settings: OverlayProps["settings"];
  size: number;
};

function detail(device: Device) {
  const parts = [device.connected ? "Connected" : "Offline"];
  if (!device.paired) parts.push("Not paired");
  if (device.battery && device.battery.level >= 0) {
    parts.push(`Battery ${device.battery.level}%${device.battery.charging ? " · charging" : ""}`);
  }
  return parts.join("  ·  ");
}

/** Panel face: opens the native KDE Connect / GSConnect device sheet. */
export function Face({ size, tokens }: FaceProps) {
  const glyph = Math.max(14, Math.round(size * 0.5));
  const at = Math.round((size - glyph) / 2);
  return <Icon src="/usr/share/icons/Adwaita/symbolic/devices/phone-symbolic.svg"
    size={glyph} x={at} y={at} tint={tokens.color.text} interactive={false}/>;
}

/** Native device controls backed by GSConnect's installed D-Bus service. */
export function ConnectSheet({ tokens, Action, notify, form }: SheetProps) {
  const { color, type } = tokens;
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [status, setStatus] = useState("");
  const pipe = useRef<ReturnType<typeof spawn> | null>(null);

  useEffect(() => {
    let stopped = false;
    const child = spawn("/usr/bin/python3", ["-I", helper], { stdio: ["pipe", "pipe", "inherit"] });
    child.on("error", () => {
      if (!stopped) setSnapshot({ available: false, devices: [], reason: "Could not start the GSConnect bridge" });
    });
    child.stdin.on("error", () => {});
    pipe.current = child;
    const lines = createInterface({ input: child.stdout });
    lines.on("line", line => {
      let message: any;
      try { message = JSON.parse(line); } catch { return; }
      if (message.type === "snapshot") {
        setSnapshot({ available: !!message.available, reason: message.reason, devices: message.devices ?? [] });
      } else if (message.type === "notice") {
        setStatus(String(message.text ?? ""));
        notify({ title: "KDE Connect", body: String(message.text ?? "") }, { always: !!message.error });
      }
    });
    child.on("exit", () => {
      if (!stopped) setSnapshot({ available: false, devices: [], reason: "GSConnect bridge stopped" });
    });
    return () => {
      stopped = true;
      pipe.current = null;
      lines.close();
      child.stdin.end();
      child.kill();
    };
  }, [notify]);

  const send = (command: Record<string, unknown>) =>
    pipe.current?.stdin?.write(JSON.stringify(command) + "\n");
  function preferences() {
    send({ cmd: "preferences" });
  }
  const devices = snapshot?.devices.slice(0, 3) ?? [];
  const more = (snapshot?.devices.length ?? 0) > 3;
  const step = 116;

  return <>
    {!snapshot && <>
      <Text x={4} y={12} width={336} {...type.body} color={color.text} interactive={false}>
        Connecting to GSConnect…
      </Text>
      <Text x={4} y={38} width={336} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
        KDE Connect uses the GSConnect service installed with the desktop.
      </Text>
    </>}
    {snapshot && !snapshot.available && <>
      <Text x={4} y={8} width={336} maxLines={2} {...type.label} color={color.text} interactive={false}>
        {snapshot.reason || "GSConnect is unavailable"}
      </Text>
      <Text x={4} y={34} width={336} maxLines={3} {...type.caption} color={color.textSecondary} interactive={false}>
        KDE Connect reuses GSConnect. Install or enable GSConnect, pair your phone there, then reopen this sheet.
      </Text>
    </>}
    {snapshot && snapshot.available && !devices.length && <>
      <Text x={4} y={12} width={336} {...type.label} color={color.text} interactive={false}>
        No KDE Connect devices
      </Text>
      <Text x={4} y={38} width={336} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
        Open GSConnect preferences to pair a phone or tablet.
      </Text>
    </>}
    {devices.map((device, i) => {
      const y = i * step;
      const press = (cmd: string) => send({ cmd, device: device.id });
      return <Rect key={device.id} x={0} y={y} width={344} height={108}
        radius={form ? 16 : 20} fill={color.surface} border={{ width: 1, color: color.borderSubtle }}>
        <Rect x={12} y={12} width={40} height={40} radius={form ? 12 : 20}
          fill={color.surfaceHover} interactive={false}/>
        <Icon src={`/usr/share/icons/Adwaita/symbolic/devices/${device.icon}.svg`}
          size={20} x={22} y={22} tint={color.text} interactive={false}/>
        <Text x={62} y={10} width={270} maxLines={1} size={15} weight={600}
          color={color.text} interactive={false}>{device.name}</Text>
        <Text x={62} y={31} width={270} maxLines={1} {...type.caption}
          color={color.textSecondary} interactive={false}>{detail(device)}</Text>
        {!device.paired ? <Action x={12} y={60} width={150} height={36} press={() => press("pair")}>
          <Text y={10} width={150} align="center" {...type.label}
            color={color.text} interactive={false}>Pair device</Text>
        </Action> : <>
          {([["ring", "Ring"], ["ping", "Ping"], ["clipboard", "Clipboard"]] as const).map(([cmd, label], index) =>
            <Action key={cmd} x={12 + index * 110} y={60} width={98} height={36}
              press={() => press(cmd)}>
              <Text y={10} width={98} align="center" {...type.caption}
                color={color.text} interactive={false}>{label}</Text>
            </Action>)}
        </>}
      </Rect>;
    })}
    <Text x={4} y={366} width={336} maxLines={1} {...type.caption}
      color={color.textSecondary} interactive={false}>
      {status || (snapshot?.available ? (more ? "More devices in GSConnect preferences" : "Device status updates live") : "")}
    </Text>
    <Action x={0} y={392} width={344} height={40} press={preferences}>
      <Text x={12} y={11} width={320} maxLines={1} {...type.label}
        color={color.text} interactive={false}>Open GSConnect preferences</Text>
      <Text x={308} y={11} width={24} align="end" {...type.label}
        color={color.textSecondary} interactive={false}>›</Text>
    </Action>
  </>;
}

const plugin: DesktopPlugin = {
  api: 1,
  face: { render: Face },
  sheet: { render: ConnectSheet, height: 440 },
};
export default plugin;
