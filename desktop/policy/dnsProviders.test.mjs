import test from "node:test";
import assert from "node:assert/strict";
import { describeDns, detectDns, parseDnsProfile, planDnsModify } from "./dnsProviders.ts";

test("parseDnsProfile reads element lines, escaped IPv6 and over-TLS mode", () => {
  const raw = [
    "ipv4.dns[1]:1.1.1.1",
    "ipv4.dns[2]:1.0.0.1",
    "ipv6.dns[1]:2606\\:4700\\:4700\\:\\:1111",
    "connection.dns-over-tls:2 (yes)",
  ].join("\n");
  const p = parseDnsProfile(raw);
  assert.deepEqual(p.ipv4, ["1.1.1.1", "1.0.0.1"]);
  assert.deepEqual(p.ipv6, ["2606:4700:4700::1111"]);
  assert.equal(p.overTls, 2);
});

test("detectDns recognises presets, automatic and custom servers", () => {
  assert.deepEqual(detectDns({ ipv4: [], ipv6: [], overTls: -1 }), { provider: "auto", encrypted: false, servers: [] });
  assert.equal(detectDns({ ipv4: ["8.8.4.4", "8.8.8.8"], ipv6: [], overTls: 2 }).provider, "google");
  assert.equal(detectDns({ ipv4: ["1.1.1.1", "1.0.0.1"], ipv6: [], overTls: 0 }).encrypted, false);
  assert.deepEqual(detectDns({ ipv4: ["9.9.9.9"], ipv6: [], overTls: 1 }), {
    provider: "custom", encrypted: true, servers: ["9.9.9.9"],
  });
});

test("planDnsModify builds nmcli arguments that round-trip through detectDns", () => {
  const args = planDnsModify("cloudflare", true);
  const get = (k) => args[args.indexOf(k) + 1];
  assert.equal(get("ipv4.dns"), "1.1.1.1 1.0.0.1");
  assert.equal(get("ipv4.ignore-auto-dns"), "yes");
  assert.equal(get("connection.dns-over-tls"), "2");
  const auto = planDnsModify("auto", false);
  assert.equal(auto[auto.indexOf("ipv4.dns") + 1], "");
  assert.equal(auto[auto.indexOf("connection.dns-over-tls") + 1], "-1");
  assert.equal(describeDns({ provider: "google", encrypted: true, servers: [] }), "Google · encrypted (TLS)");
  assert.equal(describeDns({ provider: "auto", encrypted: false, servers: [] }), "Automatic · not encrypted");
});
