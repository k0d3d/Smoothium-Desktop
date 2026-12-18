import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyAudioPrefs,
  parseAudioPrefs,
  planAudioReconcile,
  setDefaultAudioDevice,
  setDeviceAudioPref,
} from "./audioPrefs.ts";

test("parseAudioPrefs round-trips device volumes, mute, and defaults and ignores corrupt input", () => {
  assert.deepEqual(parseAudioPrefs("not-json"), emptyAudioPrefs());
  let prefs = emptyAudioPrefs();
  prefs = setDeviceAudioPref(
    prefs,
    "alsa_output.pci-0000_e5_00.6.analog-stereo",
    { volume: 0.76, muted: false, kind: "sink", description: "Speakers" },
    1000,
  );
  prefs = setDeviceAudioPref(
    prefs,
    "bluez_output.4C:72:74:A0:14:E8",
    { volume: 0.35, muted: true, kind: "sink", description: "kora strom" },
    2000,
  );
  prefs = setDefaultAudioDevice(prefs, "sink", "alsa_output.pci-0000_e5_00.6.analog-stereo");
  prefs = setDefaultAudioDevice(prefs, "source", "bluez_input.4C:72:74:A0:14:E8");

  const parsed = parseAudioPrefs(JSON.stringify(prefs));
  assert.equal(parsed.defaultSink, "alsa_output.pci-0000_e5_00.6.analog-stereo");
  assert.equal(parsed.defaultSource, "bluez_input.4C:72:74:A0:14:E8");
  assert.equal(parsed.devices["bluez_output.4C:72:74:A0:14:E8"]?.volume, 0.35);
  assert.equal(parsed.devices["bluez_output.4C:72:74:A0:14:E8"]?.muted, true);
});

test("planAudioReconcile restores remembered volumes on startup and Bluetooth reconnect without fighting external changes", () => {
  let prefs = emptyAudioPrefs();
  prefs = setDeviceAudioPref(
    prefs,
    "alsa_output.speakers",
    { volume: 0.72, muted: false, kind: "sink", description: "Speakers" },
    1000,
  );
  prefs = setDeviceAudioPref(
    prefs,
    "bluez_output.headphones",
    { volume: 0.34, muted: false, kind: "sink", description: "Headphones" },
    1000,
  );
  prefs = setDefaultAudioDevice(prefs, "sink", "alsa_output.speakers");

  // 1. Fresh startup: HDMI accidentally active, speakers reset to 1.0 -> restore speakers volume & default.
  const startup = planAudioReconcile(
    prefs,
    [
      { id: "10", nodeName: "alsa_output.speakers", name: "Speakers", kind: "sink", active: false, volume: 1.0, muted: false },
      { id: "11", nodeName: "alsa_output.hdmi", name: "HDMI", kind: "sink", active: true, volume: 0.5, muted: false },
    ],
    new Set(),
    { isStartup: true, now: 2000 },
  );
  assert.deepEqual(startup.apply, [{ id: "10", nodeName: "alsa_output.speakers", kind: "sink", volume: 0.72 }]);
  assert.deepEqual(startup.setDefault, [{ id: "10", nodeName: "alsa_output.speakers", kind: "sink" }]);
  // New HDMI device was seeded into prefs.
  assert.equal(startup.nextPrefs.devices["alsa_output.hdmi"]?.volume, 0.5);

  // 2. Mid-session Bluetooth reconnect: new runtime ID "99", WirePlumber reset vol to 0.8 and made it default.
  // Should restore headphones volume to 0.34 WITHOUT overriding WirePlumber's default sink!
  const btConnect = planAudioReconcile(
    startup.nextPrefs,
    [
      { id: "10", nodeName: "alsa_output.speakers", name: "Speakers", kind: "sink", active: false, volume: 0.72, muted: false },
      { id: "11", nodeName: "alsa_output.hdmi", name: "HDMI", kind: "sink", active: false, volume: 0.5, muted: false },
      { id: "99", nodeName: "bluez_output.headphones", name: "Headphones", kind: "sink", active: true, volume: 0.8, muted: false },
    ],
    startup.nextSeenIds,
    { isStartup: false, now: 3000 },
  );
  assert.deepEqual(btConnect.apply, [{ id: "99", nodeName: "bluez_output.headphones", kind: "sink", volume: 0.34 }]);
  assert.deepEqual(btConnect.setDefault, []);

  // 3. During restore cooldown, echo of old 0.8 volume must NOT overwrite saved 0.34.
  const duringCooldown = planAudioReconcile(
    btConnect.nextPrefs,
    [
      { id: "99", nodeName: "bluez_output.headphones", name: "Headphones", kind: "sink", active: true, volume: 0.8, muted: false },
    ],
    btConnect.nextSeenIds,
    { isStartup: false, restoringNames: new Set(["bluez_output.headphones"]), now: 3100 },
  );
  assert.equal(duringCooldown.changed, false);
  assert.equal(duringCooldown.nextPrefs.devices["bluez_output.headphones"]?.volume, 0.34);

  // 4. After cooldown, user adjusts headphones with hardware volume buttons to 0.45 -> saved!
  const hardwareButton = planAudioReconcile(
    btConnect.nextPrefs,
    [
      { id: "99", nodeName: "bluez_output.headphones", name: "Headphones", kind: "sink", active: true, volume: 0.45, muted: false },
    ],
    btConnect.nextSeenIds,
    { isStartup: false, now: 5000 },
  );
  assert.equal(hardwareButton.changed, true);
  assert.equal(hardwareButton.nextPrefs.devices["bluez_output.headphones"]?.volume, 0.45);
});
