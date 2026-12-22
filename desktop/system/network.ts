/**
 * The network, from NetworkManager through nmcli: what the machine is connected
 * by, and for the network popup the Wi-Fi networks in reach. Both follow
 * `nmcli monitor`; the networks in reach are read only while the popup shows
 * them, with a rescan now and then, since nothing announces a network
 * appearing or its signal changing.
 */

import { existsSync, mkdirSync, readFileSync, readlinkSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { useEffect, useSyncExternalStore } from "react";
import {
  emptyAdapterPrefs,
  formatAdapterLabel,
  parseAdapterPrefs,
  pickPrimaryAdapter,
  setAdapterPref,
  type AdapterBus,
  type AdapterPrefs,
  type WifiAdapter,
} from "../policy/networkAdapters.js";
import { debounced, follow, Source } from "./source.js";
import { call, type Outcome } from "./exec.js";
import { isDisplayAwake } from "./displays.js";
import { fixtures, later } from "./fixtures.js";
import { keptSource } from "./kept.js";
import { createStore } from "./store.js";
import { detectDns, parseDnsProfile, planDnsModify, type DnsProviderId, type DnsSelection } from "../policy/dnsProviders.js";

/** A connection that is up. */
export interface Link {
  /** The interface, e.g. "enp5s0". */
  device: string;
  kind: "ethernet" | "wifi";
  /** The Wi-Fi network's name, or the wired connection's. */
  name: string;
  /** Its IPv4 address, once it has one. */
  address: string | null;
  /** The router it reaches the rest of the world through. */
  gateway: string | null;
  /** What the header says after the name: the wire's speed ("1gbit"), or the Wi-Fi band ("5ghz"). */
  detail: string;
}

export interface Network {
  /** Whether the state has been read. */
  ready: boolean;
  /** Whether NetworkManager answers at all. */
  managed: boolean;
  /** Wired links first. */
  links: Link[];
  /** The primary Wi-Fi adapter, or null without one. */
  wifi: {
    device: string;
    enabled: boolean;
    /** Bars of signal of the network it is connected to, 1..4; 0 when not connected. */
    level: number;
  } | null;
  /** All Wi-Fi adapters detected on the machine (USB, PCI, etc.). */
  adapters: WifiAdapter[];
  /** Currently selected adapter for scanning/connecting in the Network sheet. */
  activeAdapter: string | null;
  /** False when a link is up but the internet is not reachable through it (a captive portal, no route). */
  online: boolean;
  /** NetworkManager's word for it: "portal" wants a sign-in, "limited" reaches only the local network. */
  connectivity: "full" | "limited" | "portal" | "none" | "unknown";
}

export type { WifiAdapter };

export interface AccessPoint {
  ssid: string;
  /** 0..100. */
  signal: number;
  secured: boolean;
  /** Needs a login the shell cannot ask for (802.1X). */
  enterprise: boolean;
  /** The one the adapter is connected to. */
  active: boolean;
  /** Whether a connection to it is saved, so it connects without asking. */
  known: boolean;
}

export interface WifiList {
  ready: boolean;
  networks: AccessPoint[];
  /** The network being connected to, by name. */
  joining: string | null;
  /** What is under way for a network, by name: connecting, disconnecting, forgetting. */
  busy: { ssid: string; doing: "connect" | "disconnect" | "forget" } | null;
  /** The network whose last connection failed, and why, for a few seconds after. */
  failed: { ssid: string; reason: string } | null;
  /** Whether the adapter is looking for networks right now. */
  scanning: boolean;
}

/** Fields of one line of `nmcli -t`, which separates with ":" and escapes it, and "\", with "\". */
function fields(line: string): string[] {
  const out: string[] = [];
  let field = "";
  for (let at = 0; at < line.length; at++) {
    const char = line[at]!;
    if (char === "\\" && at + 1 < line.length) field += line[++at];
    else if (char === ":") {
      out.push(field);
      field = "";
    } else field += char;
  }
  out.push(field);
  return out;
}

const rows = (output: string): string[][] => output.split("\n").filter(Boolean).map(fields);

/** Bars for a signal of 0..100, as Omarchy's network panel cuts it (wifiIconFor): 0 below 15. */
export function signalLevel(signal: number): number {
  return signal >= 60 ? 4 : signal >= 50 ? 3 : signal >= 40 ? 2 : signal >= 15 ? 1 : 0;
}

/** "1gbit", "2.5gbit", "100mbit" from a speed in Mb/s; empty when unknown. */
function speedText(mbps: number): string {
  if (!(mbps > 0)) return "";
  return mbps >= 1000 ? `${Math.round(mbps / 100) / 10}gbit` : `${mbps}mbit`;
}

/** "2.4ghz", "5ghz", "6ghz" from a frequency in MHz. */
function bandText(mhz: number): string {
  if (mhz >= 2400 && mhz < 2500) return "2.4ghz";
  if (mhz >= 4900 && mhz < 5925) return "5ghz";
  if (mhz >= 5925 && mhz < 7125) return "6ghz";
  return "";
}

function readNumber(path: string): number {
  try {
    return Number(readFileSync(path, "utf8").trim());
  } catch {
    return NaN;
  }
}

/** The kernel's link quality for DEVICE as 0..100, or null: read from /proc, which costs nothing. */
function linkQuality(device: string): number | null {
  try {
    const line = readFileSync("/proc/net/wireless", "utf8").split("\n").find((each) => each.trim().startsWith(`${device}:`));
    const quality = Number(line?.trim().split(/\s+/)[2]?.replace(".", ""));
    return Number.isFinite(quality) ? Math.min(100, Math.round((quality / 70) * 100)) : null;
  } catch {
    return null;
  }
}

const adapterPrefsDir = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "smoothium");
const adapterPrefsPath = join(adapterPrefsDir, "network-adapters.json");

function loadAdapterPrefs(): AdapterPrefs {
  try {
    if (!existsSync(adapterPrefsPath)) return emptyAdapterPrefs();
    return parseAdapterPrefs(readFileSync(adapterPrefsPath, "utf8"));
  } catch {
    return emptyAdapterPrefs();
  }
}

function saveAdapterPrefs(prefs: AdapterPrefs): void {
  try {
    mkdirSync(adapterPrefsDir, { recursive: true, mode: 0o700 });
    const temp = `${adapterPrefsPath}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(prefs, null, 2), { mode: 0o600 });
    renameSync(temp, adapterPrefsPath);
  } catch (error) {
    console.warn("[network] failed to save adapter preferences:", error);
  }
}

let adapterPrefs: AdapterPrefs = loadAdapterPrefs();
let reconciledAdapters = false;

function inspectAdapterHardware(device: string): { bus: AdapterBus; driver: string } {
  let bus: AdapterBus = "other";
  let driver = "";
  try {
    const sub = basename(readlinkSync(`/sys/class/net/${device}/device/subsystem`));
    if (sub === "usb") bus = "usb";
    else if (sub === "pci") bus = "pci";
  } catch {
    if (device.startsWith("wlx")) bus = "usb";
    else if (device.startsWith("wlp")) bus = "pci";
  }
  try {
    driver = basename(readlinkSync(`/sys/class/net/${device}/device/driver`));
  } catch {
    // Unknown driver name.
  }
  return { bus, driver };
}

async function readNetwork(): Promise<Network> {
  const [devices, radio, general] = await Promise.all([
    call("nmcli", ["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "device", "status"]),
    call("nmcli", ["-t", "-f", "WIFI", "radio"]),
    call("nmcli", ["-t", "-f", "CONNECTIVITY", "general", "status"]),
  ]);
  if (!devices.ok) {
    return { ready: true, managed: false, links: [], wifi: null, adapters: [], activeAdapter: null, online: false, connectivity: "unknown" };
  }
  const all = rows(devices.stdout).map(([device = "", type = "", state = "", name = ""]) => ({ device, type, state, name }));
  const up = all.filter((each) => (each.type === "ethernet" || each.type === "wifi") && each.state === "connected");
  const wifiDevices = all.filter((each) => each.type === "wifi");
  const [shown, wifiMeta, frequency] = await Promise.all([
    Promise.all(up.map((each) => call("nmcli", ["-t", "-f", "IP4.ADDRESS,IP4.GATEWAY", "device", "show", each.device]))),
    Promise.all(wifiDevices.map((each) => call("nmcli", ["-t", "-f", "GENERAL.AUTOCONNECT", "device", "show", each.device]))),
    up.some((each) => each.type === "wifi")
      ? call("nmcli", ["-t", "-f", "IN-USE,FREQ", "device", "wifi", "list", "--rescan", "no"])
      : Promise.resolve(null),
  ]);
  const inUse = rows(frequency?.stdout ?? "").find(([use]) => use?.trim() === "*");
  const links = up
    .map((each, index): Link => {
      const facts = new Map(rows(shown[index]!.stdout).map(([key = "", value = ""]) => [key.replace(/\[\d+\]$/, ""), value]));
      const detail =
        each.type === "ethernet" ? speedText(readNumber(`/sys/class/net/${each.device}/speed`)) : bandText(parseInt(inUse?.[1] ?? "", 10));
      return {
        device: each.device,
        kind: each.type as Link["kind"],
        name: each.name,
        address: facts.get("IP4.ADDRESS")?.split("/")[0] || null,
        gateway: facts.get("IP4.GATEWAY") || null,
        detail,
      };
    })
    .sort((a, b) => Number(a.kind === "wifi") - Number(b.kind === "wifi") || a.device.localeCompare(b.device));

  const radioEnabled = radio.stdout.trim() === "enabled";
  const adapters: WifiAdapter[] = wifiDevices.map((each, index) => {
    const hw = inspectAdapterHardware(each.device);
    const meta = new Map(rows(wifiMeta[index]?.stdout ?? "").map(([k = "", v = ""]) => [k, v]));
    const autoconnect = (meta.get("GENERAL.AUTOCONNECT") ?? "yes").toLowerCase() !== "no";
    const connected = each.state === "connected";
    const savedPref = adapterPrefs.enabled[each.device];
    const enabled = savedPref !== undefined ? savedPref : (connected || autoconnect);
    return {
      device: each.device,
      bus: hw.bus,
      driver: hw.driver,
      label: formatAdapterLabel(hw.bus, hw.driver, each.device),
      state: each.state,
      connected,
      connection: connected ? each.name : "",
      autoconnect,
      enabled: radioEnabled && enabled,
      level: connected ? signalLevel(linkQuality(each.device) ?? 100) : 0,
    };
  });

  // Reconcile remembered disabled cards once per session startup so turned-off NICs stay off.
  if (!reconciledAdapters && adapters.length) {
    reconciledAdapters = true;
    for (const a of adapters) {
      if (adapterPrefs.enabled[a.device] === false && (a.connected || a.autoconnect)) {
        void call("nmcli", ["device", "set", a.device, "autoconnect", "no"], 5).then(() =>
          a.connected ? call("nmcli", ["device", "disconnect", a.device], 10) : undefined,
        );
      }
    }
  }

  const primary = pickPrimaryAdapter(adapters, adapterPrefs.preferred);
  return {
    ready: true,
    managed: true,
    links,
    wifi: primary
      ? {
          device: primary.device,
          enabled: radioEnabled && adapters.some((a) => a.enabled),
          level: primary.connected ? primary.level : 0,
        }
      : null,
    adapters,
    activeAdapter: primary?.device ?? null,
    online: links.length > 0 && !/^(portal|limited|none)$/.test(general.stdout.trim()),
    connectivity: (["full", "limited", "portal", "none"].find((word) => word === general.stdout.trim()) ?? "unknown") as Network["connectivity"],
  };
}

function sampleNetwork(): Network {
  const adapters: WifiAdapter[] = [
    {
      device: "wlan0",
      bus: "usb",
      driver: "mt7601u",
      label: "USB Wi-Fi · mt7601u",
      state: fixtures === "empty" ? "disconnected" : "connected",
      connected: fixtures !== "empty",
      connection: fixtures === "empty" ? "" : "Hearth",
      autoconnect: true,
      enabled: true,
      level: fixtures === "empty" ? 0 : 3,
    },
  ];
  const wifi = { device: "wlan0", enabled: true, level: fixtures === "empty" ? 0 : 3 };
  if (fixtures === "empty") {
    return { ready: true, managed: true, links: [], wifi, adapters, activeAdapter: "wlan0", online: false, connectivity: "none" };
  }
  return {
    ready: true,
    managed: true,
    links: [{ device: "wlan0", kind: "wifi", name: "Hearth", address: "192.168.1.42", gateway: "192.168.1.1", detail: "5ghz" }],
    wifi,
    adapters,
    activeAdapter: "wlan0",
    online: true,
    connectivity: "full",
  };
}

/** How often the connected network's signal is read again; only its bars are kept, so little ever changes. */
const signalSeconds = 30;
const ignoredNmDevices = /^(lo|veth|docker|br-|virbr|podman|cni-)[\w.-]*:/;

const listeners = new Set<() => void>();

const network = keptSource<Network>("network", { ready: false, managed: false, links: [], wifi: null, adapters: [], activeAdapter: null, online: false, connectivity: "unknown" }, (source) => {
  if (fixtures) {
    if (!source.value.ready) source.set(sampleNetwork());
    return () => undefined;
  }
  const read = () => void readNetwork().then((value) => source.set(value));
  const refresh = debounced(() => {
    read();
    for (const listener of listeners) listener();
  }, 150);
  read();
  // nmcli monitor prints a line whenever a device, a connection or connectivity changes.
  const stop = follow("nmcli", ["monitor"], (line) => {
    const trimmed = line.trim();
    if (!trimmed || ignoredNmDevices.test(trimmed)) return;
    refresh();
  });
  const timer = setInterval(() => {
    if (!isDisplayAwake()) return;
    const wifi = source.value.wifi;
    if (!wifi || wifi.level === 0) return;
    const level = signalLevel(linkQuality(wifi.device) ?? 100);
    if (level !== wifi.level) source.set({ ...source.value, wifi: { ...wifi, level } });
  }, signalSeconds * 1000);
  return () => {
    refresh.cancel();
    stop();
    clearInterval(timer);
  };
}, (kept) => ({
  ...kept,
  adapters: Array.isArray(kept.adapters) ? kept.adapters : [],
  activeAdapter: kept.activeAdapter ?? kept.wifi?.device ?? null,
}));

/** What the machine is connected by, current while something shows it. */
export function useNetwork(): Network {
  return useSyncExternalStore(network.subscribe, network.read);
}

async function readWifi(device?: string | null): Promise<AccessPoint[]> {
  const listArgs = ["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", ...(device ? ["ifname", device] : []), "--rescan", "no"];
  const [list, saved] = await Promise.all([
    call("nmcli", listArgs),
    call("nmcli", ["-t", "-f", "NAME,TYPE", "connection", "show"]),
  ]);
  const known = new Set(rows(saved.stdout).filter(([, type]) => type === "802-11-wireless").map(([name]) => name));
  // A network is heard from several access points and bands: keep each name once, at its best.
  const best = new Map<string, AccessPoint>();
  for (const [inUse = "", ssid = "", signal = "0", security = ""] of rows(list.stdout)) {
    if (!ssid) continue;
    const point: AccessPoint = {
      ssid,
      signal: Number(signal) || 0,
      secured: security !== "" && security !== "--",
      enterprise: security.includes("802.1X"),
      active: inUse.trim() === "*",
      known: known.has(ssid),
    };
    const other = best.get(ssid);
    if (!other) best.set(ssid, point);
    else best.set(ssid, { ...(point.signal > other.signal ? point : other), active: point.active || other.active });
  }
  // The connected one, then the saved ones, then by signal; bars rather than the raw signal, so rows keep still.
  return [...best.values()].sort(
    (a, b) =>
      Number(b.active) - Number(a.active) ||
      Number(b.known) - Number(a.known) ||
      signalLevel(b.signal) - signalLevel(a.signal) ||
      a.ssid.localeCompare(b.ssid),
  );
}

/** How often the adapter is asked to look again while the networks are on screen. */
const rescanSeconds = 45;

function sampleWifi(): AccessPoint[] {
  if (fixtures === "empty") return [];
  const point = (ssid: string, signal: number, secured: boolean, known = false, active = false): AccessPoint => ({
    ssid,
    signal,
    secured,
    enterprise: false,
    active,
    known,
  });
  const points = [
    point("Hearth", 72, true, true, true),
    point("Hearth 2.4", 64, true, true),
    point("Café Lumen", 55, false, true),
    point("NETGEAR-5G-Guest", 48, true),
    point("Pretty Fly for a WiFi", 41, true),
    point("xfinitywifi", 30, false),
    point("DIRECT-roku-118-Living-Room-Projector-Screen", 22, true),
  ];
  if (fixtures === "many") {
    for (let index = 0; index < 12; index++) points.push(point(`Neighbour ${index + 1}`, 60 - index * 4, index % 3 !== 0));
  }
  return points;
}

/** How long a row says its connection failed. */
const failedSeconds = 4;

const wifi = keptSource<WifiList>(
  "wifi",
  { ready: false, networks: [], joining: null, busy: null, failed: null, scanning: false },
  (source) => {
    if (fixtures) {
      // A scan's results take a moment to arrive, as they do from the radio.
      source.set({ ...source.value, scanning: true });
      const timer = setTimeout(() => source.set({ ...source.value, ready: true, scanning: false, networks: sampleWifi() }), 900);
      return () => clearTimeout(timer);
    }
    const read = () => void readWifi(network.value.activeAdapter).then((networks) => source.set({ ...source.value, ready: true, networks }));
    const rescan = () => {
      const dev = network.value.activeAdapter;
      source.set({ ...source.value, scanning: true });
      void call("nmcli", ["device", "wifi", "rescan", ...(dev ? ["ifname", dev] : [])], 15).then(() => {
        source.set({ ...source.value, scanning: false });
        read();
      });
    };
    read();
    rescan();
    listeners.add(read);
    const timer = setInterval(rescan, rescanSeconds * 1000);
    return () => {
      listeners.delete(read);
      clearInterval(timer);
    };
  },
  (kept) => ({ ...kept, joining: null, busy: null, failed: null, scanning: false }),
);

/** The Wi-Fi networks in reach, read and rescanned while something shows them (and while ACTIVE: a panel kept hidden does not). */
export function useWifiList(active = true): WifiList {
  return useSyncExternalStore(active ? wifi.subscribe : idle, wifi.read);
}

/** Subscribes to nothing: for a source a hidden panel holds without keeping it running. */
const idle = () => () => {};

/** Turns the Wi-Fi radio on or off. */
export async function setWifiEnabled(on: boolean): Promise<Outcome> {
  if (network.value.wifi) network.set({ ...network.value, wifi: { ...network.value.wifi, enabled: on, level: 0 } });
  if (fixtures) {
    await later(300);
    if (on) network.set(sampleNetwork());
    else network.set({ ...network.value, links: [], online: false, connectivity: "none" });
    return { ok: true, stdout: "", error: "" };
  }
  return call("nmcli", ["radio", "wifi", on ? "on" : "off"], 10);
}

/** Enable or disable a specific Wi-Fi adapter and remember that choice across sessions. */
export async function setAdapterEnabled(device: string, on: boolean): Promise<Outcome> {
  adapterPrefs = setAdapterPref(adapterPrefs, device, on);
  saveAdapterPrefs(adapterPrefs);
  const updatedAdapters = network.value.adapters.map((a) =>
    a.device === device ? { ...a, enabled: on, autoconnect: on, ...(on ? {} : { connected: false, connection: "", level: 0 }) } : a,
  );
  const primary = pickPrimaryAdapter(updatedAdapters, adapterPrefs.preferred);
  network.set({
    ...network.value,
    adapters: updatedAdapters,
    activeAdapter: primary?.device ?? null,
    wifi: primary
      ? { device: primary.device, enabled: updatedAdapters.some((a) => a.enabled), level: primary.connected ? primary.level : 0 }
      : network.value.wifi,
  });
  if (fixtures) return { ok: true, stdout: "", error: "" };
  if (on) {
    await call("nmcli", ["radio", "wifi", "on"], 10);
    await call("nmcli", ["device", "set", device, "autoconnect", "yes"], 8);
    const outcome = await call("nmcli", ["--wait", "15", "device", "connect", device], 20);
    void readNetwork().then((value) => {
      network.set(value);
      for (const listener of listeners) listener();
    });
    return outcome;
  }
  await call("nmcli", ["device", "set", device, "autoconnect", "no"], 8);
  const outcome = await call("nmcli", ["device", "disconnect", device], 12);
  void readNetwork().then((value) => {
    network.set(value);
    for (const listener of listeners) listener();
  });
  return outcome;
}

/** Select which Wi-Fi adapter is active for scanning and connecting. */
export function selectWifiAdapter(device: string): void {
  if (!network.value.adapters.some((a) => a.device === device)) return;
  adapterPrefs = { ...adapterPrefs, preferred: device };
  saveAdapterPrefs(adapterPrefs);
  network.set({ ...network.value, activeAdapter: device });
  for (const listener of listeners) listener();
}

/** Trigger an immediate Wi-Fi rescan on the active adapter. */
export async function rescanWifi(): Promise<void> {
  const dev = network.value.activeAdapter;
  wifi.set({ ...wifi.value, scanning: true });
  await call("nmcli", ["device", "wifi", "rescan", ...(dev ? ["ifname", dev] : [])], 15);
  const networks = await readWifi(dev);
  wifi.set({ ...wifi.value, ready: true, scanning: false, networks });
}

/** nmcli's errors as a person would say them. */
function explain(error: string): string {
  if (/Secrets were required|802-11-wireless-security|password/i.test(error)) return "The password was not accepted.";
  if (/No network with SSID/i.test(error)) return "The network is no longer in reach.";
  if (/timeout|timed out/i.test(error)) return "The network took too long to answer.";
  return error.replace(/^Error:\s*/, "") || "NetworkManager did not say why.";
}

/**
 * Connects to POINT: a saved network by its saved connection, an open one as
 * it is, a secured new one with PASSWORD. A new connection that fails is
 * forgotten again, so a wrong password can be typed anew.
 */
/** Ends what was under way for SSID, saying for a few seconds why it failed if it did. */
function settle(ssid: string, outcome: Outcome): Outcome {
  const failed = outcome.ok ? null : { ssid, reason: /password/i.test(explain(outcome.error)) ? "Wrong password" : "Failed to connect" };
  wifi.set({ ...wifi.value, joining: null, busy: null, failed });
  if (failed) {
    setTimeout(() => {
      if (wifi.value.failed === failed) wifi.set({ ...wifi.value, failed: null });
    }, failedSeconds * 1000);
  }
  return outcome.ok ? outcome : { ...outcome, error: explain(outcome.error) };
}

/** What a sample network does when joined: a moment's wait, and "Pretty Fly for a WiFi" refuses every password. */
async function sampleJoin(point: AccessPoint): Promise<Outcome> {
  await later(1400);
  if (point.ssid.startsWith("Pretty Fly")) return { ok: false, stdout: "", error: "Secrets were required, but not provided" };
  const address = "192.168.1.57";
  network.set({
    ...network.value,
    links: [{ device: "wlan0", kind: "wifi", name: point.ssid, address, gateway: "192.168.1.1", detail: "5ghz" }],
    online: true,
    connectivity: "full",
  });
  wifi.set({
    ...wifi.value,
    networks: wifi.value.networks.map((each) => ({ ...each, active: each.ssid === point.ssid, known: each.known || each.ssid === point.ssid })),
  });
  return { ok: true, stdout: "", error: "" };
}

export async function connectWifi(point: AccessPoint, password?: string, device = network.value.activeAdapter ?? network.value.wifi?.device): Promise<Outcome> {
  wifi.set({ ...wifi.value, joining: point.ssid, busy: { ssid: point.ssid, doing: "connect" }, failed: null });
  if (fixtures) return settle(point.ssid, await sampleJoin(point));
  const wait = ["--wait", "30"];
  const ifArgs = device ? ["ifname", device] : [];
  const outcome = point.known
    ? await call("nmcli", [...wait, "connection", "up", "id", point.ssid, ...ifArgs], 35)
    : await call("nmcli", [...wait, "device", "wifi", "connect", point.ssid, ...ifArgs, ...(password ? ["password", password] : [])], 35);
  if (!outcome.ok && !point.known) await call("nmcli", ["connection", "delete", "id", point.ssid]);
  return settle(point.ssid, outcome);
}

/** Leaves the network the adapter is on, without forgetting it. */
export async function disconnectWifi(point: AccessPoint, device = network.value.activeAdapter ?? network.value.wifi?.device): Promise<Outcome> {
  wifi.set({ ...wifi.value, busy: { ssid: point.ssid, doing: "disconnect" }, failed: null });
  if (fixtures) {
    await later(700);
    network.set({ ...network.value, links: [], online: false, connectivity: "none" });
    wifi.set({ ...wifi.value, networks: wifi.value.networks.map((each) => ({ ...each, active: false })) });
    return settle(point.ssid, { ok: true, stdout: "", error: "" });
  }
  const outcome = device ? await call("nmcli", ["device", "disconnect", device], 15) : { ok: false, stdout: "", error: "No Wi-Fi adapter" };
  return settle(point.ssid, outcome);
}

/** Forgets a saved network: its saved connection is deleted, so it no longer joins by itself. */
export async function forgetWifi(point: AccessPoint): Promise<Outcome> {
  wifi.set({ ...wifi.value, busy: { ssid: point.ssid, doing: "forget" }, failed: null });
  if (fixtures) {
    await later(700);
    wifi.set({ ...wifi.value, networks: wifi.value.networks.map((each) => (each.ssid === point.ssid ? { ...each, known: false } : each)) });
    return settle(point.ssid, { ok: true, stdout: "", error: "" });
  }
  const outcome = await call("nmcli", ["connection", "delete", "id", point.ssid], 15);
  return settle(point.ssid, outcome);
}

export interface Traffic {
  /** Bytes a second, in and out, over the last second; null before two readings. */
  receiving: number | null;
  sending: number | null;
  /** Bytes since the interface came up. */
  received: number | null;
  sent: number | null;
  /** The last round trip to the internet in ms, null without an answer; and the share of the last pings lost, 0..1. */
  ping: number | null;
  loss: number | null;
}

const noTraffic: Traffic = { receiving: null, sending: null, received: null, sent: null, ping: null, loss: null };
/** Pings kept for the loss figure. */
const pingWindow = 10;

/**
 * How much DEVICE moves, read from the kernel's counters each second, and how
 * the internet answers a ping every few seconds; only while the network panel
 * shows them.
 */
function trafficSource(device: string): Source<Traffic> {
  return new Source<Traffic>(noTraffic, (source) => {
    if (fixtures) {
      source.set({ receiving: 182_400, sending: 21_300, received: 1_843_000_000, sent: 212_000_000, ping: 18, loss: 0 });
      return () => undefined;
    }
    let last: { at: number; rx: number; tx: number } | null = null;
    const read = () => {
      const rx = readNumber(`/sys/class/net/${device}/statistics/rx_bytes`);
      const tx = readNumber(`/sys/class/net/${device}/statistics/tx_bytes`);
      if (!Number.isFinite(rx) || !Number.isFinite(tx)) return;
      const at = Date.now();
      const seconds = last ? (at - last.at) / 1000 : 0;
      source.set({
        ...source.value,
        received: rx,
        sent: tx,
        receiving: last && seconds > 0 ? Math.max(0, (rx - last.rx) / seconds) : source.value.receiving,
        sending: last && seconds > 0 ? Math.max(0, (tx - last.tx) / seconds) : source.value.sending,
      });
      last = { at, rx, tx };
    };
    const answers: boolean[] = [];
    const ping = () =>
      void call("ping", ["-n", "-c", "1", "-W", "1", "1.1.1.1"], 3).then((outcome) => {
        const time = outcome.ok ? Number(outcome.stdout.match(/time=([\d.]+)/)?.[1]) : NaN;
        answers.push(Number.isFinite(time));
        if (answers.length > pingWindow) answers.shift();
        source.set({
          ...source.value,
          ping: Number.isFinite(time) ? Math.round(time) : null,
          loss: answers.filter((answered) => !answered).length / answers.length,
        });
      });
    read();
    ping();
    const counters = setInterval(read, 1000);
    const pings = setInterval(ping, 3000);
    return () => {
      clearInterval(counters);
      clearInterval(pings);
    };
  });
}

const traffics = new Map<string, Source<Traffic>>();
const noDevice = new Source<Traffic>(noTraffic, () => () => undefined);

/** DEVICE's traffic and the internet's ping, while something shows them. */
export function useTraffic(device: string | null): Traffic {
  let source = device ? traffics.get(device) : noDevice;
  if (!source) traffics.set(device!, (source = trafficSource(device!)));
  return useSyncExternalStore(source.subscribe, source.read);
}

export interface WifiBandState {
  band: string;
  selected: string;
  available: string[];
  busy: boolean;
}

const bandStore = createStore<WifiBandState>({
  band: fixtures ? "5" : "",
  selected: "auto",
  available: fixtures ? ["2.4", "5", "6"] : [],
  busy: false,
});

function parseBandStatus(raw: string): Pick<WifiBandState, "band" | "selected" | "available"> {
  let band = "";
  let selected = "auto";
  let available: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const key = line.slice(0, tab).trim();
    const val = line.slice(tab + 1).trim();
    if (key === "band") band = val;
    else if (key === "selected") selected = val || "auto";
    else if (key === "available") available = val ? val.split(/\s+/).filter(Boolean) : [];
  }
  return { band, selected, available };
}

async function refreshWifiBand(): Promise<void> {
  if (fixtures) return;
  const outcome = await call("omarchy-network-band", [], 4);
  if (!outcome.ok) return;
  const parsed = parseBandStatus(outcome.stdout);
  const current = bandStore.get();
  if (current.busy && parsed.available.length === 0) return;
  bandStore.update({ band: parsed.band, selected: parsed.selected, available: parsed.available });
}

/** Live Wi-Fi band state ("2.4", "5", "6", and whether "auto" or pinned), updated on open and link events. */
export function useWifiBand(active: boolean, isWifi: boolean): WifiBandState {
  useEffect(() => {
    if (fixtures || !active || !isWifi) return;
    const check = () => void refreshWifiBand();
    check();
    listeners.add(check);
    return () => {
      listeners.delete(check);
    };
  }, [active, isWifi]);
  return bandStore.useStore();
}

export async function setWifiBand(band: string): Promise<Outcome> {
  const prev = bandStore.get();
  if (!band || prev.busy) return { ok: false, stdout: "", error: "" };
  bandStore.update({ selected: band, busy: true });
  if (fixtures) {
    await later(150);
    bandStore.update({ band: band === "auto" ? "5" : band, selected: band, busy: false });
    return { ok: true, stdout: "", error: "" };
  }
  const outcome = await call("omarchy-network-wifi", ["band", band], 15);
  bandStore.update({ selected: outcome.ok ? band : prev.selected, busy: false });
  void refreshWifiBand();
  return outcome;
}

export interface DnsState {
  /** The NetworkManager profile the settings belong to, or null without a connected link. */
  connection: string | null;
  provider: DnsSelection;
  encrypted: boolean;
  busy: boolean;
  error: string;
}

const dnsStore = createStore<DnsState>({
  connection: null,
  provider: "auto",
  encrypted: false,
  busy: false,
  error: "",
});

/** The active NetworkManager profile on DEVICE, or null. */
async function connectionOn(device: string): Promise<string | null> {
  const out = await call("nmcli", ["-t", "-f", "DEVICE,NAME", "connection", "show", "--active"], 4);
  if (!out.ok) return null;
  for (const [dev, name] of rows(out.stdout)) if (dev === device && name) return name;
  return null;
}

async function refreshDns(device: string | null): Promise<void> {
  if (fixtures) return;
  if (dnsStore.get().busy) return;
  const name = device ? await connectionOn(device) : null;
  if (!name) {
    dnsStore.update({ connection: null, provider: "auto", encrypted: false, error: "" });
    return;
  }
  const out = await call(
    "nmcli",
    ["-t", "-f", "ipv4.dns,ipv6.dns,connection.dns-over-tls", "connection", "show", "id", name],
    4,
  );
  if (!out.ok || dnsStore.get().busy) return;
  const detected = detectDns(parseDnsProfile(out.stdout));
  dnsStore.update({ connection: name, provider: detected.provider, encrypted: detected.encrypted, error: "" });
}

/** DNS provider and encryption of the connection on DEVICE, read when the network sheet opens or its link changes. */
export function useDnsSettings(active: boolean, device: string | null): DnsState {
  useEffect(() => {
    if (fixtures) {
      dnsStore.update({ connection: "Hearth", provider: "cloudflare", encrypted: true });
      return;
    }
    if (!active) return;
    void refreshDns(device);
  }, [active, device]);
  return dnsStore.useStore();
}

async function applyDns(device: string | null, provider: DnsProviderId, encrypted: boolean): Promise<Outcome> {
  const prev = dnsStore.get();
  if (prev.busy) return { ok: false, stdout: "", error: "" };
  const name = prev.connection ?? (device ? await connectionOn(device) : null);
  if (!name) {
    const error = "No connected network to configure";
    dnsStore.update({ error });
    return { ok: false, stdout: "", error };
  }
  dnsStore.update({ connection: name, provider, encrypted, busy: true, error: "" });
  if (fixtures) {
    await later(250);
    dnsStore.update({ busy: false });
    return { ok: true, stdout: "", error: "" };
  }
  let modified = await call("nmcli", ["connection", "modify", "id", name, ...planDnsModify(provider, encrypted)], 10);
  // Profiles with IPv6 disabled/ignored reject ipv6.dns; retry with IPv4 only.
  if (!modified.ok && /not allowed|ipv6/i.test(modified.error)) {
    modified = await call("nmcli", ["connection", "modify", "id", name, ...planDnsModify(provider, encrypted, false)], 10);
  }
  let outcome = modified;
  if (modified.ok) {
    // Re-apply to the live link without dropping it; fall back to a reconnect.
    outcome = device ? await call("nmcli", ["device", "reapply", device], 15) : modified;
    if (!outcome.ok && device) outcome = await call("nmcli", ["connection", "up", "id", name], 20);
  }
  if (!outcome.ok) {
    dnsStore.update({ provider: prev.provider, encrypted: prev.encrypted, busy: false, error: outcome.error || "Could not apply DNS" });
    return outcome;
  }
  dnsStore.update({ busy: false, error: "" });
  return outcome;
}

/** Switches the connection on DEVICE to PROVIDER, keeping the current encryption choice. */
export function setDnsProvider(device: string | null, provider: DnsProviderId): Promise<Outcome> {
  return applyDns(device, provider, dnsStore.get().encrypted);
}

/** Turns DNS-over-TLS on or off for the connection on DEVICE. */
export function setDnsEncrypted(device: string | null, encrypted: boolean): Promise<Outcome> {
  const current = dnsStore.get().provider;
  // A custom profile is left alone by presets; encryption alone is not offered for it.
  return applyDns(device, current === "custom" ? "auto" : current, encrypted);
}
