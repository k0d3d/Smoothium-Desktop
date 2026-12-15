export type AdapterBus = "usb" | "pci" | "other";

export interface WifiAdapter {
  device: string;
  bus: AdapterBus;
  driver: string;
  label: string;
  state: string;
  connected: boolean;
  connection: string;
  autoconnect: boolean;
  /** Effective desired state (remembered preference or live autoconnect/connected state). */
  enabled: boolean;
  /** 0..4 signal bars when connected, else 0. */
  level: number;
}

export interface AdapterPrefs {
  version: 1;
  /** Per-interface remembered on/off preference. */
  enabled: Record<string, boolean>;
  /** Preferred active interface when scanning/connecting. */
  preferred?: string;
}

export function emptyAdapterPrefs(): AdapterPrefs {
  return { version: 1, enabled: {} };
}

export function parseAdapterPrefs(text: string): AdapterPrefs {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (!raw || typeof raw !== "object") return emptyAdapterPrefs();
    const enabled: Record<string, boolean> = {};
    if (raw.enabled && typeof raw.enabled === "object") {
      for (const [k, v] of Object.entries(raw.enabled as Record<string, unknown>)) {
        if (typeof k === "string" && k.trim() && typeof v === "boolean") enabled[k.trim()] = v;
      }
    }
    const preferred = typeof raw.preferred === "string" && raw.preferred.trim() ? raw.preferred.trim() : undefined;
    return { version: 1, enabled, ...(preferred ? { preferred } : {}) };
  } catch {
    return emptyAdapterPrefs();
  }
}

export function setAdapterPref(prefs: AdapterPrefs, device: string, on: boolean): AdapterPrefs {
  const nextEnabled = { ...prefs.enabled, [device]: on };
  const preferred = on
    ? device
    : prefs.preferred === device
      ? Object.entries(nextEnabled).find(([, v]) => v)?.[0]
      : prefs.preferred;
  return { version: 1, enabled: nextEnabled, ...(preferred ? { preferred } : {}) };
}

export function formatAdapterLabel(bus: AdapterBus, driver: string, device: string): string {
  const prefix = bus === "usb" ? "USB Wi-Fi" : bus === "pci" ? "PCI Wi-Fi" : "Wi-Fi";
  return driver ? `${prefix} · ${driver}` : `${prefix} · ${device}`;
}

export function busTag(bus: AdapterBus): string {
  return bus === "usb" ? "USB" : bus === "pci" ? "PCI" : "NIC";
}

/**
 * Pick the primary Wi-Fi adapter to represent in the Quick Controls header and
 * default scans: prefer an actually connected adapter, then the user's preferred
 * enabled adapter, then any enabled adapter, then first available.
 */
export function pickPrimaryAdapter(
  adapters: readonly WifiAdapter[],
  preferred?: string,
): WifiAdapter | null {
  if (!adapters.length) return null;
  if (preferred) {
    const exactConnected = adapters.find(a => a.device === preferred && a.connected && a.enabled);
    if (exactConnected) return exactConnected;
  }
  const connected = adapters.find(a => a.connected);
  if (connected) return connected;
  if (preferred) {
    const exactEnabled = adapters.find(a => a.device === preferred && a.enabled);
    if (exactEnabled) return exactEnabled;
  }
  const enabled = adapters.find(a => a.enabled);
  if (enabled) return enabled;
  return adapters[0]!;
}
