import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyAdapterPrefs,
  formatAdapterLabel,
  parseAdapterPrefs,
  pickPrimaryAdapter,
  setAdapterPref,
} from "./networkAdapters.ts";

const pciOff = {
  device: "wlp3s0",
  bus: "pci",
  driver: "iwlwifi",
  label: formatAdapterLabel("pci", "iwlwifi", "wlp3s0"),
  state: "disconnected",
  connected: false,
  connection: "",
  autoconnect: false,
  enabled: false,
  level: 0,
};

const usbOn = {
  device: "wlxe84e0698d83a",
  bus: "usb",
  driver: "mt7601u",
  label: formatAdapterLabel("usb", "mt7601u", "wlxe84e0698d83a"),
  state: "connected",
  connected: true,
  connection: "SpacePort 1",
  autoconnect: true,
  enabled: true,
  level: 4,
};

test("pickPrimaryAdapter prefers connected USB card over disconnected PCI card", () => {
  assert.equal(pickPrimaryAdapter([pciOff, usbOn])?.device, "wlxe84e0698d83a");
  assert.equal(pickPrimaryAdapter([pciOff, { ...usbOn, connected: false, level: 0 }])?.device, "wlxe84e0698d83a");
  assert.equal(pickPrimaryAdapter([pciOff])?.device, "wlp3s0");
  assert.equal(pickPrimaryAdapter([]), null);
});

test("adapter preferences persist cleanly and shift preferred card when disabled", () => {
  let prefs = emptyAdapterPrefs();
  prefs = setAdapterPref(prefs, "wlp3s0", false);
  prefs = setAdapterPref(prefs, "wlxe84e0698d83a", true);
  assert.equal(prefs.enabled.wlp3s0, false);
  assert.equal(prefs.enabled.wlxe84e0698d83a, true);
  assert.equal(prefs.preferred, "wlxe84e0698d83a");

  const roundTrip = parseAdapterPrefs(JSON.stringify(prefs));
  assert.deepEqual(roundTrip, prefs);
  assert.deepEqual(parseAdapterPrefs("invalid{"), emptyAdapterPrefs());
});
