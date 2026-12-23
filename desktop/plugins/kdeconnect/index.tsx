import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { useEffect, useRef, useState } from "react";
import { Group, Rect, Text } from "smoothium";
import { Icon, TextField } from "smoothium/ui";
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
  close?: () => void;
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
export function ConnectSheet({ tokens, Action, notify, close, setHeight }: SheetProps) {
  const { color, hairline, radius, space, type } = tokens;
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [status, setStatus] = useState("");
  const [statusError, setStatusError] = useState(false);
  const [shareDevice, setShareDevice] = useState<string | null>(null);
  const [shareValue, setShareValue] = useState("");
  const pipe = useRef<ReturnType<typeof spawn> | null>(null);
  const closeRef = useRef(close);
  closeRef.current = close;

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
        setStatusError(!!message.error);
        notify({ title: "KDE Connect", body: String(message.text ?? "") }, { always: !!message.error });
      } else if (message.type === "status") {
        setStatus(String(message.text ?? ""));
        setStatusError(false);
        if (message.clear) setShareValue("");
      } else if (message.type === "picked") {
        setShareValue(String(message.path ?? ""));
        setStatus("");
        setStatusError(false);
      } else if (message.type === "opened") {
        closeRef.current?.();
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
  const shareTarget = shareDevice ? devices.find(device => device.id === shareDevice && device.connected) : undefined;
  useEffect(() => {
    if (shareDevice && !shareTarget) {
      setShareDevice(null);
      setShareValue("");
    }
  }, [shareDevice, shareTarget]);
  function submitShare() {
    if (!shareTarget || !shareValue.trim()) return;
    send({ cmd: "send", device: shareTarget.id, value: shareValue.trim() });
  }

  const more = (snapshot?.devices.length ?? 0) > 3;
  const cardHeight = 96;
  const step = cardHeight + space.sm;
  const listHeight = devices.length > 0 ? devices.length * step - space.sm : 72;
  const composerY = listHeight + space.md;
  const composerHeight = shareTarget ? 108 : 0;
  const statusY = composerY + (shareTarget ? composerHeight + space.md : 0);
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
        <Text x={54} y={10} width={device.paired ? (batteryLevel ? 156 : 204) : (batteryLevel ? 222 : 276)}
          maxLines={1} {...type.label} weight={600}
          color={color.text} interactive={false}>{device.name}</Text>
        <Rect x={54} y={33} width={6} height={6} radius={radius.pill}
          fill={device.connected ? color.success : color.textMuted} interactive={false} />
        <Text x={66} y={29} width={device.paired ? 148 : 210} maxLines={1} {...type.caption}
          color={color.textSecondary} interactive={false}>{statusLabel(device)}</Text>
        {batteryLevel && <Text x={device.paired ? 214 : 278} y={device.paired ? 20 : 12} width={device.paired ? 48 : 54}
          align="end" maxLines={1}
          {...type.caption} font={type.mono}
          color={device.battery?.charging ? color.success : color.textSecondary} interactive={false}>
          {batteryLevel}
        </Text>}
        {device.paired && (
          <>
            <Action x={270} y={14} width={28} height={28} disabled={!device.connected} press={() => press("ring")}>
              <Icon src="/usr/share/icons/Adwaita/symbolic/status/alarm-symbolic.svg"
                size={14} x={7} y={7} tint={device.connected ? color.textSecondary : color.textMuted} interactive={false} />
            </Action>
            <Action x={304} y={14} width={28} height={28} disabled={!device.connected} press={() => press("ping")}>
              <Icon src="/usr/share/icons/Adwaita/symbolic/actions/mail-send-symbolic.svg"
                size={14} x={7} y={7} tint={device.connected ? color.textSecondary : color.textMuted} interactive={false} />
            </Action>
          </>
        )}
        {!device.paired ? (
          <Action x={space.md} y={54} width={140} height={32} press={() => press("pair")}>
            <Text y={8} width={140} align="center" {...type.label}
              color={color.text} interactive={false}>Pair device</Text>
          </Action>
        ) : (
          ([
            { cmd: "keyboard", label: "Remote Input", icon: "devices/input-keyboard-symbolic", x: 12, width: 124 },
            { cmd: "clipboard", label: "Clipboard", icon: "actions/edit-paste-symbolic", x: 142, width: 92 },
            { cmd: "share", label: "File / URL", icon: "actions/send-to-symbolic", x: 240, width: 92 },
          ] as const).map(({ cmd, label, icon, x, width }) => (
            <Action key={cmd} x={x} y={54} width={width} height={32}
              active={cmd === "share" && shareDevice === device.id}
              disabled={!device.connected}
              press={() => {
                if (cmd === "share") {
                  setShareDevice(shareDevice === device.id ? null : device.id);
                  setShareValue("");
                  setStatus("");
                  setStatusError(false);
                } else press(cmd);
              }}>
              <Icon src={`/usr/share/icons/Adwaita/symbolic/${icon}.svg`}
                size={14} x={8} y={9}
                tint={device.connected ? (cmd === "keyboard" ? color.accent : color.textSecondary) : color.textMuted}
                interactive={false} />
              <Text x={25} y={8} width={width - 31} align="center" maxLines={1} {...type.caption}
                color={color.text} interactive={false}>{label}</Text>
            </Action>
          ))
        )}
      </Rect>;
    })}
    {shareTarget && <Rect x={0} y={composerY} width={344} height={composerHeight}
      radius={radius.container} fill={color.surface} border={hairline}>
      <Text x={space.md} y={8} width={320} maxLines={1} {...type.caption}
        color={color.textSecondary} interactive={false}>
        {`Send to ${shareTarget.name}`}
      </Text>
      <Group x={space.md} y={28} width={320} height={32}>
        <TextField width={282} value={shareValue} onChangeText={setShareValue} onSubmit={submitShare}
          placeholder="File path or URL" autoFocus
          style={({ focused, hovered }) => ({ height: 32, paddingX: space.sm, paddingY: 6,
            radius: radius.control, fill: hovered ? color.surfaceHover : color.surface,
            border: { width: 1, color: focused ? color.accent : color.borderSubtle } })}
          placeholderStyle={{ ...type.body, color: color.textSecondary }}
          textStyle={{ ...type.label, color: color.text }} />
        <Action x={288} y={0} width={32} height={32} press={() => send({ cmd: "pick" })}>
          <Icon src="/usr/share/icons/Adwaita/symbolic/actions/document-open-symbolic.svg"
            size={18} x={7} y={7} tint={color.text} interactive={false} />
        </Action>
      </Group>
      <Action x={space.md} y={66} width={152} height={32}
        press={() => { setShareDevice(null); setShareValue(""); }}>
        <Text y={8} width={152} align="center" {...type.caption}
          color={color.text} interactive={false}>Cancel</Text>
      </Action>
      <Action x={180} y={66} width={152} height={32}
        active={!!shareValue.trim()} disabled={!shareValue.trim()} press={submitShare}>
        <Text y={8} width={152} align="center" {...type.caption}
          color={color.text} interactive={false}>Send</Text>
      </Action>
    </Rect>}
    <Text x={space.xs} y={statusY} width={336} maxLines={1} {...type.caption}
      color={statusError ? color.warning : color.textSecondary} interactive={false}>
      {status || (snapshot?.available ? (more ? "More devices in GSConnect preferences" : "Device status updates live") : "")}
    </Text>
    <Action x={0} y={prefY} width={248} height={40} press={preferences}>
      <Text x={space.md} y={11} width={200} maxLines={1} {...type.label}
        color={color.text} interactive={false}>GSConnect preferences</Text>
      <Icon src="/usr/share/icons/Adwaita/symbolic/actions/go-next-symbolic.svg"
        size={16} x={220} y={12} tint={color.textSecondary} interactive={false} />
    </Action>
    <Action x={256} y={prefY} width={88} height={40} press={() => send({ cmd: "refresh" })}>
      <Icon src="/usr/share/icons/Adwaita/symbolic/actions/view-refresh-symbolic.svg"
        size={14} x={12} y={13} tint={color.text} interactive={false} />
      <Text x={30} y={11} width={50} align="center" maxLines={1} {...type.label}
        color={color.text} interactive={false}>Scan</Text>
    </Action>
  </>;
}

/** Background service: starts GSConnect on session login and triggers discovery on boot & Wi-Fi reconnect. */
export function ConnectService() {
  useEffect(() => {
    const child = spawn("/usr/bin/python3", ["-I", helper, "--daemon"], {
      stdio: ["pipe", "ignore", "ignore"],
    });
    child.on("error", () => {});
    child.stdin.on("error", () => {});
    return () => {
      try { child.stdin.end(); } catch {}
      child.kill();
    };
  }, []);
  return null;
}

const plugin: DesktopPlugin = {
  api: 1,
  service: { render: ConnectService },
  face: { render: Face },
  sheet: { render: ConnectSheet, height: 184 },
};
export default plugin;
