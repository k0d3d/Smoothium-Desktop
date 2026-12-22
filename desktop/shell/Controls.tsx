import { useState, type ComponentProps } from "react";
import { Group, launch, Rect, Text, useIdleInhibit, usePersistentState } from "smoothium";
import { Icon } from "smoothium/ui";
import { settingsCommand } from "../policy/activities.js";
import { busTag } from "../policy/networkAdapters.js";
import { DNS_PROVIDERS, describeDns } from "../policy/dnsProviders.js";
import { usePlugins } from "./Plugins.js";
import { form, session } from "../settings.js";
import { useBattery } from "../system/battery.js";
import { useBluetooth, useBluetoothStatus, setBluetoothPower, connectDevice, disconnectDevice } from "../system/bluetooth.js";
import { setBrightness, useBrightness } from "../system/brightness.js";
import { mediaCommand, useMedia } from "../system/media.js";
import {
  connectWifi,
  disconnectWifi,
  rescanWifi,
  selectWifiAdapter,
  setAdapterEnabled,
  setDnsEncrypted,
  setDnsProvider,
  setWifiEnabled,
  signalLevel,
  useDnsSettings,
  useNetwork,
  useWifiList,
} from "../system/network.js";
import { setPowerProfile, usePowerProfile } from "../system/power.js";
import { setVolume, useVolume } from "../system/sound.js";
import { color, hairline, icons as iconSizes, radius, space, type } from "../ui/tokens.js";
import { Action, Level, Row, Sheet, SymbolIcon } from "./PanelParts.js";
import { standalone } from "./Session.js";
import { useMixer } from "./Mixer.js";

const signalIcons = ["none", "weak", "ok", "good", "excellent"] as const;

function wifiSignalIcon(level: number): string {
  const idx = Math.max(0, Math.min(4, Math.round(level)));
  return `status/network-wireless-signal-${signalIcons[idx]}`;
}

function powerProfileIcon(profile?: string): string {
  if (profile === "performance") return "status/power-profile-performance";
  if (profile === "power-saver") return "status/power-profile-power-saver";
  return "status/power-profile-balanced";
}

function powerProfileLabel(profile?: string): string {
  if (profile === "performance") return "Perf";
  if (profile === "power-saver") return "Saver";
  return "Balanced";
}

function PillSwitch({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <Rect
      x={x}
      y={y}
      width={40}
      height={22}
      radius={radius.pill}
      fill={on ? color.accent : color.surfacePressed}
      border={on ? undefined : hairline}
      interactive={false}
    >
      <Rect
        x={on ? 20 : 2}
        y={2}
        width={18}
        height={18}
        radius={radius.pill}
        fill={on ? color.onAccent : color.text}
        interactive={false}
      />
    </Rect>
  );
}

export function useStatus() {
  const network = useNetwork();
  const bluetooth = useBluetoothStatus();
  const volume = useVolume();
  const wifi = network.wifi;
  const link = network.links[0];
  const adapters = network.adapters ?? [];
  const wifiConnected = link?.kind === "wifi" || adapters.some(a => a.connected);
  const activeAdapter = adapters.find(a => a.device === network.activeAdapter) ?? adapters[0];
  const icons: Record<string, string> = {
    wifi:
      link?.kind === "ethernet"
        ? "devices/network-wired"
        : wifiConnected
          ? wifiSignalIcon(wifi?.level || activeAdapter?.level || 4)
          : wifi?.enabled
            ? "status/network-wireless-signal-none"
            : "status/network-wireless-offline",
    bluetooth: bluetooth === "on" ? "status/bluetooth-active" : "status/bluetooth-disabled",
    sound: `status/audio-volume-${!volume || volume.muted || !volume.volume
      ? "muted"
      : volume.volume > 0.65
        ? "high"
        : volume.volume > 0.3
          ? "medium"
          : "low"}`,
  };
  const labels = {
    wifi: link?.name || (wifi?.enabled ? "Wi-Fi ready" : "Network offline"),
    bluetooth: `Bluetooth · ${bluetooth}`,
    sound: volume ? (volume.muted ? "Muted" : `Volume · ${Math.round(volume.volume * 100)}%`) : "Sound unavailable",
  };
  return { icons, labels, volume, wifi, bluetooth, link, network };
}

type Props = Pick<ComponentProps<typeof Sheet>, "rail" | "anchor" | "close" | "page"> & {
  status: ReturnType<typeof useStatus>;
  lock: () => void;
  open: (key: string | null) => void;
  onScreenshot: () => void;
};

export function Controls({ status, open, lock, onScreenshot, ...common }: Props) {
  const { page, close } = common;
  const plugins = usePlugins().filter(p => p.contributes.includes("quick-settings"));
  const { wifi, volume, bluetooth, link, icons, network } = status;
  const devices = useBluetooth(page === "bluetooth" || page === "quick");
  const networks = useWifiList(page === "wifi");
  const dns = useDnsSettings(page === "wifi", link?.device ?? network.activeAdapter ?? wifi?.device ?? null);
  const battery = useBattery();
  const light = useBrightness();
  const power = usePowerProfile(page === "quick" || page === "power");
  const media = useMedia();
  const [quiet, setQuiet] = usePersistentState("desktop.quiet", false);
  const [awake, setAwake] = useState(session.stayAwake && process.env.DESKTOP_IDLE_SECONDS === undefined);
  useIdleInhibit(awake);
  const editor = process.env.DESKTOP_EDITOR;
  const back = () => open("quick");

  function settings(name?: string) {
    const command = settingsCommand(name);
    if (command) launch(command);
    close();
  }

  const settingsButton = (name?: string) => (
    <Action
      press={() => {
        if (name) settings(name);
        else if (editor) open("settings");
      }}
    >
      <SymbolIcon name="categories/preferences-system" size={iconSizes.control} />
    </Action>
  );

  const mixer = useMixer(page === "sound");
  const titles: Record<string, string> = {
    quick: "Quick controls",
    wifi: "Network",
    bluetooth: "Bluetooth",
    sound: "Sound",
    power: "Power",
    logout: "Log out?",
    reboot: "Restart?",
    shutdown: "Shut down?",
    display: "Display",
  };
  if (!titles[page]) return null;
  const sheetProps = { ...common, title: titles[page], back: page === "quick" ? undefined : back };

  if (page === "sound") {
    return (
      <Sheet {...sheetProps} page={mixer.page} action={settingsButton("sound")} bodyHeight={mixer.height}>
        {mixer.body}
      </Sheet>
    );
  }

  // Multi-NIC Network / Wi-Fi sheet
  if (page === "wifi") {
    const adapters = network.adapters ?? [];
    const activeDev = network.activeAdapter ?? adapters[0]?.device ?? null;
    const activeCard = adapters.find(a => a.device === activeDev) ?? adapters[0];
    const radioOn = !!wifi?.enabled;
    const multiCard = adapters.length > 1;
    let y = 0;

    // Top global radio row + rescan
    const radioY = y;
    y += 48 + space.sm;

    // Adapter cards section (shows all detected USB/PCI Wi-Fi NICs with independent switches)
    const adaptersHeaderY = y;
    const adapterRowH = 54;
    const adapterStep = adapterRowH + 6;
    const adaptersListY = adapters.length ? adaptersHeaderY + 22 : y;
    if (adapters.length) {
      y = adaptersListY + adapters.length * adapterStep + space.sm;
    }

    // Networks section
    const netHeaderY = y;
    const netListY = netHeaderY + 24;
    const visibleNetworks = activeCard?.enabled ? networks.networks : [];
    const netRowH = 44;
    const netStep = netRowH + 6;
    const netListH = visibleNetworks.length ? visibleNetworks.length * netStep - 6 : 56;
    // DNS section: provider segments + encrypted toggle + status line.
    const dnsHeaderY = netListY + netListH + space.lg;
    const dnsSegY = dnsHeaderY + 24;
    const dnsEncY = dnsSegY + 40 + 6;
    const dnsNoteY = dnsEncY + 44 + 4;
    const dnsDevice = link?.device ?? network.activeAdapter ?? wifi?.device ?? null;
    const dnsReady = !!dns.connection && !dns.busy;
    const bodyHeight = dnsNoteY + 20;

    return (
      <Sheet {...sheetProps} action={settingsButton(!adapters.length ? "network" : "wifi")} bodyHeight={bodyHeight}>
        {/* Master Wi-Fi radio toggle + rescan */}
        <Action y={radioY} width={296} height={44} active={radioOn} press={() => void setWifiEnabled(!radioOn)}>
          <SymbolIcon name={radioOn ? "devices/network-wireless" : "status/network-wireless-offline"} size={16} x={6} target={44} />
          <Text x={46} y={13} width={186} {...type.label} color={color.text} interactive={false}>
            Wi-Fi Radio
          </Text>
          <PillSwitch x={246} y={11} on={radioOn} />
        </Action>
        <Action x={304} y={radioY} width={40} height={44} disabled={!radioOn || networks.scanning} press={() => void rescanWifi()}>
          <SymbolIcon name="actions/view-refresh" size={16} target={40} />
        </Action>

        {/* Network Adapters (USB / PCI) */}
        {adapters.length > 0 && (
          <>
            <Text x={4} y={adaptersHeaderY} width={220} {...type.caption} color={color.textSecondary} interactive={false}>
              {multiCard ? `Adapters (${adapters.length}) · remembered` : "Adapter"}
            </Text>
            {adapters.map((card, i) => {
              const rowY = adaptersListY + i * adapterStep;
              const selected = card.device === activeDev;
              const statusText = card.connected
                ? `Connected · ${card.connection}`
                : card.enabled
                  ? "Ready"
                  : "Off · remembered";
              return (
                <Group key={card.device} y={rowY} width={344} height={adapterRowH}>
                  <Action
                    width={284}
                    height={adapterRowH}
                    active={selected && card.enabled}
                    press={() => {
                      if (card.enabled) selectWifiAdapter(card.device);
                      else void setAdapterEnabled(card.device, true);
                    }}
                  >
                    <Rect
                      x={10}
                      y={16}
                      width={34}
                      height={22}
                      radius={radius.micro}
                      fill={card.connected ? color.accent + "28" : color.surfacePressed}
                      border={card.connected ? { width: 1, color: color.accent } : hairline}
                      interactive={false}
                    >
                      <Text
                        y={4}
                        width={34}
                        align="center"
                        {...type.micro}
                        font={type.mono}
                        color={card.connected ? color.accent : color.textSecondary}
                        interactive={false}
                      >
                        {busTag(card.bus)}
                      </Text>
                    </Rect>
                    <Text
                      x={52}
                      y={9}
                      width={220}
                      maxLines={1}
                      {...type.label}
                      color={card.enabled ? color.text : color.textMuted}
                      interactive={false}
                    >
                      {card.label}
                    </Text>
                    <Text
                      x={52}
                      y={28}
                      width={220}
                      maxLines={1}
                      {...type.caption}
                      color={card.connected ? color.accent : color.textSecondary}
                      interactive={false}
                    >
                      {statusText}
                    </Text>
                  </Action>
                  <Action
                    x={290}
                    y={5}
                    width={54}
                    height={44}
                    plain
                    press={() => void setAdapterEnabled(card.device, !card.enabled)}
                  >
                    <PillSwitch x={7} y={11} on={card.enabled} />
                  </Action>
                </Group>
              );
            })}
          </>
        )}

        {/* Networks list for the active adapter */}
        <Text x={4} y={netHeaderY} width={220} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
          {networks.failed?.reason
            ? networks.failed.reason
            : activeCard
              ? `Networks · ${busTag(activeCard.bus)}`
              : "Networks"}
        </Text>
        <Text x={224} y={netHeaderY} width={116} align="end" {...type.micro} font={type.mono} color={color.textMuted} interactive={false}>
          {networks.scanning ? "Scanning…" : networks.joining ? "Connecting…" : `${visibleNetworks.length} found`}
        </Text>

        {!visibleNetworks.length ? (
          <Rect y={netListY} width={344} height={56} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
            <Text x={space.md} y={18} width={320} {...type.caption} color={color.textSecondary} interactive={false}>
              {!radioOn
                ? "Wi-Fi radio is off."
                : activeCard && !activeCard.enabled
                  ? `${activeCard.label} is turned off.`
                  : networks.scanning
                    ? "Scanning for nearby networks…"
                    : "No networks in range."}
            </Text>
          </Rect>
        ) : (
          visibleNetworks.map((point, i) => (
            <Action
              key={point.ssid}
              y={netListY + i * netStep}
              width={344}
              height={netRowH}
              active={point.active}
              press={() => {
                if (point.active) void disconnectWifi(point, activeDev);
                else if (!point.known && point.secured) settings("wifi");
                else void connectWifi(point, undefined, activeDev);
              }}
            >
              <SymbolIcon name={wifiSignalIcon(signalLevel(point.signal))} size={16} x={6} target={44} />
              <Text x={46} y={12} width={194} maxLines={1} {...type.label} color={color.text} interactive={false}>
                {point.ssid}
              </Text>
              {point.secured && (
                <Icon
                  src="/usr/share/icons/Adwaita/symbolic/status/network-wireless-encrypted-symbolic.svg"
                  size={12}
                  x={248}
                  y={16}
                  tint={color.textMuted}
                  interactive={false}
                />
              )}
              <Text
                x={264}
                y={14}
                width={68}
                align="end"
                {...type.micro}
                font={type.mono}
                color={point.active ? color.accent : color.textSecondary}
                interactive={false}
              >
                {point.active ? "Connected" : point.known ? "Saved" : `${point.signal}%`}
              </Text>
            </Action>
          ))
        )}

        {/* DNS: Cloudflare / Google presets with optional DNS-over-TLS */}
        <Text x={4} y={dnsHeaderY} width={120} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
          DNS
        </Text>
        <Text x={124} y={dnsHeaderY} width={216} align="end" maxLines={1} {...type.micro} font={type.mono}
          color={color.textMuted} interactive={false}>
          {dns.busy ? "Applying…" : dns.connection ? dns.connection : "No connection"}
        </Text>
        {DNS_PROVIDERS.map((p, i) => (
          <Action key={p.id} x={i * 116} y={dnsSegY} width={112} height={40}
            active={dns.provider === p.id} disabled={!dnsReady}
            press={() => void setDnsProvider(dnsDevice, p.id)}>
            <Text y={12} width={112} align="center" maxLines={1} {...type.label}
              color={color.text} interactive={false}>
              {p.label}
            </Text>
          </Action>
        ))}
        <Action y={dnsEncY} width={344} height={44} active={dns.encrypted} disabled={!dnsReady}
          press={() => void setDnsEncrypted(dnsDevice, !dns.encrypted)}>
          <SymbolIcon name={dns.encrypted ? "status/channel-secure" : "status/channel-insecure"} size={16} x={6} target={44} />
          <Text x={46} y={7} width={196} maxLines={1} {...type.label} color={color.text} interactive={false}>
            Encrypted DNS
          </Text>
          <Text x={46} y={24} width={230} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
            {dns.provider === "auto" ? "DNS-over-TLS when the network supports it" : "DNS-over-TLS (port 853)"}
          </Text>
          <PillSwitch x={292} y={11} on={dns.encrypted} />
        </Action>
        <Text x={4} y={dnsNoteY} width={336} maxLines={1} {...type.micro}
          color={dns.error ? color.warning : color.textMuted} interactive={false}>
          {dns.error || (dns.connection ? describeDns({ provider: dns.provider, encrypted: dns.encrypted, servers: [] }) : "Connect to a network to set DNS")}
        </Text>
      </Sheet>
    );
  }

  // Bluetooth sheet
  if (page === "bluetooth") {
    const enabled = bluetooth === "on";
    const available = ["on", "off"].includes(bluetooth);
    const list = devices.devices;
    const connectedCount = list.filter(d => d.connected).length;
    return (
      <Sheet {...sheetProps} action={settingsButton("bluetooth")} bodyHeight={88 + Math.max(1, list.length) * 50}>
        <Action y={0} width={344} height={44} active={enabled} press={() => (!available ? settings("bluetooth") : void setBluetoothPower(!enabled))}>
          <SymbolIcon name={icons.bluetooth} size={16} x={6} target={44} />
          <Text x={46} y={13} width={220} {...type.label} color={color.text} interactive={false}>
            Bluetooth · {available ? (enabled ? "On" : "Off") : "Unavailable"}
          </Text>
          <PillSwitch x={292} y={11} on={enabled} />
        </Action>
        <Text x={4} y={56} width={336} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
          {devices.devices.find(d => d.failed)?.failed || `${connectedCount} connected`}
        </Text>
        {!list.length ? (
          <Rect y={80} width={344} height={52} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
            <Text x={space.md} y={17} width={312} {...type.caption} color={color.textSecondary} interactive={false}>
              No paired Bluetooth devices.
            </Text>
          </Rect>
        ) : (
          list.map((device, i) => (
            <Action
              key={device.address}
              y={80 + i * 50}
              width={344}
              height={44}
              active={device.connected}
              press={() => void (device.connected ? disconnectDevice(device) : connectDevice(device))}
            >
              <Text x={14} y={12} width={236} maxLines={1} {...type.label} color={color.text} interactive={false}>
                {device.name}
              </Text>
              <Text x={254} y={13} width={76} align="end" {...type.micro} font={type.mono}
                color={device.connected ? color.accent : color.textSecondary} interactive={false}>
                {device.battery !== null ? `${device.battery}%` : device.connected ? "Connected" : "Pair"}
              </Text>
            </Action>
          ))
        )}
      </Sheet>
    );
  }

  if (page === "display") {
    return (
      <Sheet {...sheetProps} bodyHeight={96}>
        <Row y={0} icon="devices/computer" label="Displays" press={() => open("displays")} />
        <Row y={48} icon="devices/camera-photo" label="Screenshot" press={onScreenshot} />
      </Sheet>
    );
  }

  // Redesigned Power Menu with icons, power profile segmented selector, and clear confirmations
  if (page === "power") {
    const profiles = power?.available?.length ? power.available : [];
    const hasProfiles = profiles.length > 0;
    let y = 0;
    const profY = y;
    if (hasProfiles) y += 72;

    const awakeY = y;
    y += 50;
    const divY = y;
    y += 12;

    const actions: { key: string; icon: string; label: string; detail: string; danger?: boolean; press: () => void }[] = [
      { key: "lock", icon: "status/system-lock-screen", label: "Lock screen", detail: "Super+L", press: () => { close(); lock(); } },
      { key: "suspend", icon: "status/weather-clear-night", label: "Suspend", detail: "Sleep to RAM", press: () => { close(); launch(["systemctl", "suspend"]); } },
      ...(standalone ? [{ key: "logout", icon: "actions/system-log-out", label: "Log out…", detail: "End Smoothium session", press: () => open("logout") }] : []),
      { key: "reboot", icon: "actions/system-reboot", label: "Restart…", detail: "Reboot computer", press: () => open("reboot") },
      { key: "shutdown", icon: "actions/system-shutdown", label: "Shut down…", detail: "Power off computer", danger: true, press: () => open("shutdown") },
    ];
    const rowH = 50;
    const rowStep = rowH + 6;
    const bodyHeight = y + actions.length * rowStep - 6;

    return (
      <Sheet {...sheetProps} bodyHeight={bodyHeight}>
        {hasProfiles && (
          <Group y={profY} width={344} height={64}>
            <Text x={4} y={0} width={200} {...type.caption} color={color.textSecondary} interactive={false}>
              Power mode
            </Text>
            {profiles.map((prof, i) => {
              const colW = Math.floor((344 - (profiles.length - 1) * 6) / profiles.length);
              const active = power?.current === prof;
              return (
                <Action
                  key={prof}
                  x={i * (colW + 6)}
                  y={22}
                  width={colW}
                  height={40}
                  active={active}
                  press={() => void setPowerProfile(prof)}
                >
                  <SymbolIcon name={powerProfileIcon(prof)} size={15} x={6} target={40} />
                  <Text x={38} y={11} width={colW - 44} maxLines={1} {...type.caption} color={color.text} interactive={false}>
                    {powerProfileLabel(prof)}
                  </Text>
                </Action>
              );
            })}
          </Group>
        )}

        <Action y={awakeY} width={344} height={44} active={awake} press={() => setAwake(!awake)}>
          <SymbolIcon name="devices/computer" size={16} x={6} target={44} />
          <Text x={46} y={13} width={220} {...type.label} color={color.text} interactive={false}>
            Stay awake
          </Text>
          <PillSwitch x={292} y={11} on={awake} />
        </Action>

        <Rect y={divY} width={344} height={1} fill={color.borderSubtle} interactive={false} />

        {actions.map((item, i) => (
          <Action key={item.key} y={divY + 12 + i * rowStep} width={344} height={rowH} press={item.press}>
            <Rect
              x={10}
              y={9}
              width={32}
              height={32}
              radius={radius.control}
              fill={item.danger ? color.danger + "22" : color.surfaceHover}
              border={item.danger ? { width: 1, color: color.danger + "66" } : hairline}
              interactive={false}
            >
              <Icon
                src={`/usr/share/icons/Adwaita/symbolic/${item.icon}-symbolic.svg`}
                size={16}
                x={8}
                y={8}
                tint={item.danger ? color.danger : color.text}
                interactive={false}
              />
            </Rect>
            <Text
              x={52}
              y={8}
              width={276}
              maxLines={1}
              {...type.label}
              weight={600}
              color={item.danger ? color.danger : color.text}
              interactive={false}
            >
              {item.label}
            </Text>
            <Text x={52} y={27} width={276} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
              {item.detail}
            </Text>
          </Action>
        ))}
      </Sheet>
    );
  }

  // Confirmations for Log out, Restart, and Shut down
  if (page === "logout" || page === "reboot" || page === "shutdown") {
    const meta = {
      logout: {
        icon: "actions/system-log-out",
        body: "End your Smoothium session? Unsaved work may be lost.",
        action: "Log out",
        run: () => {
          if (standalone && process.ppid > 1 && process.ppid === Number(process.env.SMOOTHIUM_PARENT)) {
            process.kill(process.ppid, "SIGTERM");
          }
        },
      },
      reboot: {
        icon: "actions/system-reboot",
        body: "Restart the computer now? Unsaved work may be lost.",
        action: "Restart",
        run: () => { close(); launch(["systemctl", "reboot"]); },
      },
      shutdown: {
        icon: "actions/system-shutdown",
        body: "Power off the computer now? Unsaved work may be lost.",
        action: "Shut down",
        run: () => { close(); launch(["systemctl", "poweroff"]); },
      },
    }[page];
    return (
      <Sheet {...sheetProps} bodyHeight={116}>
        <Rect width={344} height={58} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
          <Icon
            src={`/usr/share/icons/Adwaita/symbolic/${meta.icon}-symbolic.svg`}
            size={20}
            x={16}
            y={19}
            tint={page === "shutdown" ? color.danger : color.text}
            interactive={false}
          />
          <Text x={48} y={12} width={282} maxLines={2} {...type.body} color={color.text} interactive={false}>
            {meta.body}
          </Text>
        </Rect>
        <Action y={72} width={168} height={40} press={back}>
          <Text y={11} width={168} align="center" {...type.label} color={color.text} interactive={false}>
            Cancel
          </Text>
        </Action>
        <Action x={176} y={72} width={168} height={40} active={page !== "shutdown"} press={meta.run}>
          <Text
            y={11}
            width={168}
            align="center"
            {...type.label}
            weight={600}
            color={page === "shutdown" ? color.danger : color.text}
            interactive={false}
          >
            {meta.action}
          </Text>
        </Action>
      </Sheet>
    );
  }

  // Redesigned Quick Controls home sheet
  const connectedBt = devices.devices.find(d => d.connected);
  const adapters = network.adapters ?? [];
  const activeWifiCard = adapters.find(a => a.connected) ?? adapters.find(a => a.enabled);
  const wifiSubtitle = link
    ? adapters.length > 1 && activeWifiCard
      ? `${link.name} · ${busTag(activeWifiCard.bus)}`
      : link.name
    : wifi?.enabled
      ? "Not connected"
      : "Off";
  const hasLight = light !== null;
  let y = 0;
  const tilesY = y;
  y += 68 + space.md;
  const quickRowY = y;
  y += 58 + space.md;
  const volY = y;
  y += 46;
  const brightY = y;
  if (hasLight) y += 46;
  const mediaY = y + 4;
  if (media) y = mediaY + 64 + space.sm;
  const footerY = y + 4;
  const bodyHeight = footerY + 42 + plugins.length * 48;

  const quickActions = [
    { icon: "devices/camera-photo", label: "Shot", press: onScreenshot, active: false },
    { icon: quiet ? "status/notifications-disabled" : "legacy/preferences-system-notifications", label: "Quiet", press: () => setQuiet(!quiet), active: quiet },
    { icon: "devices/computer", label: "Displays", press: () => open("displays"), active: false },
    { icon: powerProfileIcon(power?.current), label: powerProfileLabel(power?.current), press: () => open("power"), active: power?.current === "performance" },
  ];

  return (
    <Sheet {...sheetProps} action={settingsButton()} bodyHeight={bodyHeight}>
      {/* Top Connectivity Cards: Wi-Fi & Bluetooth */}
      {(["wifi", "bluetooth"] as const).map((key, i) => {
        const active = i ? bluetooth === "on" : Boolean(link || wifi?.enabled);
        return (
          <Action key={key} width={168} height={68} x={i * 176} y={tilesY} active={active} press={() => open(key)}>
            <Rect
              x={12}
              y={16}
              width={36}
              height={36}
              radius={radius.control}
              fill={active ? (form ? color.accent + "2E" : color.surfacePressed) : color.surface}
              border={hairline}
              interactive={false}
            />
            <SymbolIcon name={icons[key]} x={10} y={14} size={iconSizes.control} />
            <Text x={56} y={15} width={86} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
              {i ? "Bluetooth" : link?.kind === "ethernet" ? "Wired" : "Wi-Fi"}
            </Text>
            <Text x={56} y={35} width={86} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
              {i ? connectedBt?.name || (bluetooth === "on" ? "On" : "Off") : wifiSubtitle}
            </Text>
            <SymbolIcon name="actions/go-next" size={12} x={132} y={14} />
          </Action>
        );
      })}

      {/* 4-column labelled quick action tiles */}
      {quickActions.map((item, i) => (
        <Action key={item.label} x={i * 88} y={quickRowY} width={80} height={58} active={item.active} press={item.press}>
          <Icon
            src={`/usr/share/icons/Adwaita/symbolic/${item.icon}-symbolic.svg`}
            size={18}
            x={31}
            y={11}
            tint={item.active ? color.accent : color.text}
            interactive={false}
          />
          <Text
            x={4}
            y={35}
            width={72}
            align="center"
            maxLines={1}
            {...type.micro}
            color={item.active ? color.text : color.textSecondary}
            interactive={false}
          >
            {item.label}
          </Text>
        </Action>
      ))}

      {/* Volume slider + optional Brightness slider (hidden on desktops without backlight) */}
      <Level y={volY} value={volume?.volume} muted={volume?.muted} icon={icons.sound} change={setVolume} detail={() => open("sound")} />
      {hasLight && (
        <Level
          y={brightY}
          value={light.percent / 100}
          icon="status/display-brightness"
          change={v => setBrightness(v * 100, 5)}
          detail={() => open("display")}
        />
      )}

      {/* Media player card */}
      {media && (
        <Rect y={mediaY} width={344} height={60} radius={radius.container} fill={color.surface} border={hairline}>
          <Text x={14} y={11} width={182} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
            {media.title || media.identity}
          </Text>
          <Text x={14} y={32} width={182} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
            {media.artist || media.identity}
          </Text>
          {(["Previous", "PlayPause", "Next"] as const).map((action, i) => (
            <Action key={action} x={208 + i * 44} y={10} width={38} height={40} press={() => mediaCommand(action)}>
              <SymbolIcon
                size={16}
                target={38}
                name={"actions/media-" + ["skip-backward", media.playing ? "playback-pause" : "playback-start", "skip-forward"][i]}
              />
            </Action>
          ))}
        </Rect>
      )}

      {/* Icon-equipped Footer Utility Bar */}
      <Action
        y={footerY}
        width={136}
        height={40}
        press={() => {
          if (battery) open("power");
          else if (editor) open("settings");
          else open("sound");
        }}
      >
        <SymbolIcon name={battery ? "status/battery-good" : "categories/preferences-system"} size={15} x={6} target={40} />
        <Text x={40} y={11} width={88} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
          {battery ? `${battery.percent}%` : editor ? "Settings" : "Sound"}
        </Text>
      </Action>
      <Action x={144} y={footerY} width={96} height={40} press={() => { close(); lock(); }}>
        <SymbolIcon name="status/system-lock-screen" size={15} x={4} target={40} />
        <Text x={38} y={11} width={52} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
          Lock
        </Text>
      </Action>
      <Action x={248} y={footerY} width={96} height={40} press={() => open("power")}>
        <SymbolIcon name="actions/system-shutdown" size={15} x={4} target={40} />
        <Text x={38} y={11} width={52} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
          Power
        </Text>
      </Action>

      {plugins.map((p, i) => (
        <Row key={p.id} y={footerY + 48 + i * 48} label={p.name} press={() => open(p.key)} />
      ))}
    </Sheet>
  );
}
