/**
 * DNS choices for the Network sheet. Applied per NetworkManager connection
 * profile (so each Wi-Fi network remembers its own DNS), with encryption via
 * systemd-resolved's DNS-over-TLS (`connection.dns-over-tls`).
 */

export type DnsProviderId = "auto" | "cloudflare" | "google";
export type DnsSelection = DnsProviderId | "custom";

export interface DnsProvider {
  id: DnsProviderId;
  label: string;
  detail: string;
  ipv4: readonly string[];
  ipv6: readonly string[];
}

export const DNS_PROVIDERS: readonly DnsProvider[] = [
  { id: "auto", label: "Automatic", detail: "Network's own (DHCP)", ipv4: [], ipv6: [] },
  {
    id: "cloudflare",
    label: "Cloudflare",
    detail: "1.1.1.1 · fast, no-log",
    ipv4: ["1.1.1.1", "1.0.0.1"],
    ipv6: ["2606:4700:4700::1111", "2606:4700:4700::1001"],
  },
  {
    id: "google",
    label: "Google",
    detail: "8.8.8.8 · reliable",
    ipv4: ["8.8.8.8", "8.8.4.4"],
    ipv6: ["2001:4860:4860::8888", "2001:4860:4860::8844"],
  },
];

export interface DnsSettings {
  provider: DnsSelection;
  /** DNS-over-TLS requested (NetworkManager `connection.dns-over-tls` of 1 or 2). */
  encrypted: boolean;
  /** Servers configured on the profile, when it is not one of the presets. */
  servers: string[];
}

export function providerById(id: DnsSelection): DnsProvider | undefined {
  return DNS_PROVIDERS.find((p) => p.id === id);
}

/** nmcli -t escapes ":" and "\" in values. */
export function unescapeNmcli(value: string): string {
  return value.replace(/\\(.)/g, "$1");
}

/**
 * Parses `nmcli -t -f ipv4.dns,ipv6.dns,connection.dns-over-tls connection show`
 * output. Lists print one `key[N]:value` line per element.
 */
export function parseDnsProfile(raw: string): { ipv4: string[]; ipv6: string[]; overTls: number } {
  const ipv4: string[] = [];
  const ipv6: string[] = [];
  let overTls = -1;
  for (const line of raw.split(/\r?\n/)) {
    const cut = line.indexOf(":");
    if (cut < 0) continue;
    const key = line.slice(0, cut);
    const value = unescapeNmcli(line.slice(cut + 1)).trim();
    if (/^ipv4\.dns(\[\d+\])?$/.test(key)) {
      for (const part of value.split(/[,\s]+/)) if (part && part !== "--") ipv4.push(part);
    } else if (/^ipv6\.dns(\[\d+\])?$/.test(key)) {
      for (const part of value.split(/[,\s]+/)) if (part && part !== "--") ipv6.push(part);
    } else if (key === "connection.dns-over-tls") {
      const n = Number.parseInt(value, 10);
      if (Number.isFinite(n)) overTls = n;
    }
  }
  return { ipv4, ipv6, overTls };
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/** Which preset (or custom servers) a profile currently uses. */
export function detectDns(profile: { ipv4: string[]; ipv6: string[]; overTls: number }): DnsSettings {
  const encrypted = profile.overTls === 1 || profile.overTls === 2;
  const servers = [...profile.ipv4, ...profile.ipv6];
  if (!servers.length) return { provider: "auto", encrypted, servers: [] };
  for (const preset of DNS_PROVIDERS) {
    if (preset.id === "auto") continue;
    if (sameSet(profile.ipv4, preset.ipv4)) return { provider: preset.id, encrypted, servers: [] };
  }
  return { provider: "custom", encrypted, servers };
}

/**
 * `nmcli connection modify` property arguments that switch a profile to
 * PROVIDER. Encrypted presets use strict DNS-over-TLS (`yes`): a network that
 * blocks port 853 fails closed rather than silently falling back. Automatic DNS
 * can only be opportunistic, as DHCP servers rarely speak TLS. IPV6 false leaves
 * the IPv6 properties alone, for profiles whose IPv6 method is disabled/ignore.
 */
export function planDnsModify(provider: DnsProviderId, encrypted: boolean, ipv6 = true): string[] {
  const preset = providerById(provider);
  const tls = ["connection.dns-over-tls"];
  if (!preset || preset.id === "auto") {
    return [
      "ipv4.dns", "", "ipv4.ignore-auto-dns", "no",
      ...(ipv6 ? ["ipv6.dns", "", "ipv6.ignore-auto-dns", "no"] : []),
      ...tls, encrypted ? "1" : "-1",
    ];
  }
  return [
    "ipv4.dns", preset.ipv4.join(" "), "ipv4.ignore-auto-dns", "yes",
    ...(ipv6 ? ["ipv6.dns", preset.ipv6.join(" "), "ipv6.ignore-auto-dns", "yes"] : []),
    ...tls, encrypted ? "2" : "0",
  ];
}

/** One-line status under the DNS section. */
export function describeDns(settings: DnsSettings): string {
  const preset = providerById(settings.provider);
  const name = settings.provider === "custom" ? "Custom servers" : (preset?.label ?? "Automatic");
  if (settings.encrypted) {
    return settings.provider === "auto" ? `${name} · encrypted if supported` : `${name} · encrypted (TLS)`;
  }
  return `${name} · not encrypted`;
}
