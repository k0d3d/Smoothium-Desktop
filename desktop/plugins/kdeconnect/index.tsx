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
  setHeight?: (height: number) => void;
};

function statusLabel(device: Device): string {
  const parts = [device.connected ? "Connected" : "Offline"];
  if (!device.paired) parts.push("Not paired");
  else if (device.battery?.charging) parts.push("Charging");
  return parts.join(" · ");
}

/** Panel face: opens the native KDE Connect / GSConnect device sheet. */
export function Face({ size, tokens }: FaceProps) {
  const glyph = Math.min(tokens.icons.control, Math.max(14, size - 14));
  const at = Math.round((size - glyph) / 2);
  return <Icon src="/usr/share/icons/Adwaita/symbolic/devices/phone-symbolic.svg"
    size={glyph} x={at} y={at} tint={tokens.color.text} interactive={false} />;
}

/** Native device controls backed by GSConnect's installed D-Bus service. */
export function ConnectSheet({ tokens, Action, notify, setHeight }: SheetProps) {
  const { color, hairline, radius, space, type } = tokens;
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
  const cardHeight = 96;
  const step = cardHeight + space.sm;
  const listHeight = devices.length > 0 ? devices.length * step - space.sm : 72;
  const statusY = listHeight + space.md;
  const prefY = statusY + 24;
  const totalHeight = prefY + 40;

  useEffect(() => {
    setHeight?.(totalHeight);
  }, [setHeight, totalHeight]);

  return <>
    {!snapshot && <Rect width={344} height={72} radius={radius.container} fill={color.surface}
      border={hairline} interactive={false}>
      <Text x={space.md} y={14} width={320} {...type.label} color={color.text} interactive={false}>
        Connecting to GSConnect…
      </Text>
      <Text x={space.md} y={36} width={320} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
        Uses the GSConnect service installed with the desktop.
      </Text>
    </Rect>}
    {snapshot && !snapshot.available && <Rect width={344} height={72} radius={radius.container} fill={color.surface}
      border={hairline} interactive={false}>
      <Text x={space.md} y={12} width={320} maxLines={1} {...type.label} color={color.text} interactive={false}>
        {snapshot.reason || "GSConnect is unavailable"}
      </Text>
      <Text x={space.md} y={34} width={320} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
        Enable GSConnect and pair your phone there, then reopen this sheet.
      </Text>
    </Rect>}
    {snapshot && snapshot.available && !devices.length && <Rect width={344} height={72} radius={radius.container}
      fill={color.surface} border={hairline} interactive={false}>
      <Text x={space.md} y={14} width={320} {...type.label} color={color.text} interactive={false}>
        No paired devices
      </Text>
      <Text x={space.md} y={36} width={320} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
        Open GSConnect preferences to pair a phone or tablet.
      </Text>
    </Rect>}
    {devices.map((device, i) => {
      const y = i * step;
      const press = (cmd: string) => send({ cmd, device: device.id });
      const batteryLevel = device.battery && device.battery.level >= 0 ? `${device.battery.level}%` : "";
      return <Rect key={device.id} x={0} y={y} width={344} height={cardHeight}
        radius={radius.container} fill={color.surface} border={hairline}>
        <Rect x={space.md} y={space.md} width={32} height={32} radius={radius.control}
          fill={color.surfaceHover} interactive={false}>
          <Icon src={`/usr/share/icons/Adwaita/symbolic/devices/${device.icon}.svg`}
            size={18} x={7} y={7} tint={device.connected ? color.text : color.textMuted} interactive={false} />
        </Rect>
        <Text x={54} y={10} width={batteryLevel ? 222 : 276} maxLines={1} {...type.label} weight={600}
          color={color.text} interactive={false}>{device.name}</Text>
        <Rect x={54} y={33} width={6} height={6} radius={radius.pill}
          fill={device.connected ? color.success : color.textMuted} interactive={false} />
        <Text x={66} y={29} width={210} maxLines={1} {...type.caption}
          color={color.textSecondary} interactive={false}>{statusLabel(device)}</Text>
        {batteryLevel && <Text x={278} y={12} width={54} align="end" maxLines={1}
          {...type.caption} font={type.mono}
          color={device.battery?.charging ? color.success : color.textSecondary} interactive={false}>
          {batteryLevel}
        </Text>}
        {!device.paired ? (
          <Action x={space.md} y={54} width={140} height={32} press={() => press("pair")}>
            <Text y={8} width={140} align="center" {...type.label}
              color={color.text} interactive={false}>Pair device</Text>
          </Action>
        ) : (
          ([["ring", "Ring"], ["ping", "Ping"], ["clipboard", "Clipboard"]] as const).map(([cmd, label], index) => (
            <Action key={cmd} x={space.md + index * 109} y={54} width={102} height={32}
              disabled={!device.connected} press={() => press(cmd)}>
              <Text y={8} width={102} align="center" {...type.caption}
                color={color.text} interactive={false}>{label}</Text>
            </Action>
          ))
        )}
      </Rect>;
    })}
    <Text x={space.xs} y={statusY} width={336} maxLines={1} {...type.caption}
      color={color.textSecondary} interactive={false}>
      {status || (snapshot?.available ? (more ? "More devices in GSConnect preferences" : "Device status updates live") : "")}
    </Text>
    <Action x={0} y={prefY} width={344} height={40} press={preferences}>
      <Text x={space.md} y={11} width={296} maxLines={1} {...type.label}
        color={color.text} interactive={false}>Open GSConnect preferences</Text>
      <Icon src="/usr/share/icons/Adwaita/symbolic/actions/go-next-symbolic.svg"
        size={16} x={316} y={12} tint={color.textSecondary} interactive={false} />
    </Action>
  </>;
}

const plugin: DesktopPlugin = {
  api: 1,
  face: { render: Face },
  sheet: { render: ConnectSheet, height: 184 },
};
export default plugin;
