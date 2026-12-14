import test from "node:test";
import assert from "node:assert/strict";
import {
  configsFor, differs, fromMonitorsXml, nextMode, place,
} from "./displayLayout.ts";

const primary = {x: 1920, y: 0, width: 1920, height: 1080};
const other = {width: 1920, height: 1080};

test("placement aligns edges of the other display to the primary", () => {
  assert.deepEqual(place(primary, other, "left"), {x: 0, y: 0});
  assert.deepEqual(place(primary, other, "right"), {x: 3840, y: 0});
  assert.deepEqual(place(primary, other, "above"), {x: 1920, y: -1080});
  assert.deepEqual(place(primary, other, "below"), {x: 1920, y: 1080});
  assert.deepEqual(place({x: 0, y: 0, width: 1280, height: 720}, {width: 1920, height: 1080}, "left"),
    {x: -1920, y: 0});
});

test("saved positions, modes and scales become one configuration per known output", () => {
  const outputs = [{name: "HDMI-A-1"}, {name: "DP-3"}];
  const configs = configsFor(outputs, {
    "HDMI-A-1": {x: 1920, y: 0, enabled: true, scale: 1, mode: {width: 1920, height: 1080, refresh: 60000}},
    "DP-3": {x: 0, y: 0, enabled: false, scale: 1.5},
    "GONE-1": {x: 0, y: 0, enabled: true, scale: 1},
  });
  assert.deepEqual(configs, [
    {output: "HDMI-A-1", x: 1920, y: 0, enabled: true, scale: 1, mode: {width: 1920, height: 1080, refresh: 60000}},
    {output: "DP-3", x: 0, y: 0, enabled: false, scale: 1.5},
  ]);
});

test("a configuration is only sent when it differs from what the outputs report", () => {
  const output = (over) => ({
    name: "DP-3", x: 0, y: 0, width: 1920, height: 1080, scale: 1, enabled: true,
    currentMode: {width: 1920, height: 1080, refresh: 60000}, ...over,
  });
  const saved = {"DP-3": {x: 0, y: 0, enabled: true, scale: 1, mode: {width: 1920, height: 1080, refresh: 60000}}};
  assert.equal(differs([output({})], saved), false);
  assert.equal(differs([output({x: 1920})], saved), true);
  assert.equal(differs([output({scale: 2})], saved), true);
  assert.equal(differs([output({enabled: false})], saved), true);
  assert.equal(differs([output({currentMode: {width: 1280, height: 720, refresh: 60000}})], saved), true);
  assert.equal(differs([output({currentMode: {width: 1920, height: 1080, refresh: 59940}})], saved), false);
  assert.equal(differs([output({name: "HDMI-A-1"})], saved), false);
});

test("a reconnected output auto-placed at the row end is sent its saved position", () => {
  const output = (name, over) => ({
    name, x: 0, y: 0, width: 1920, height: 1080, scale: 1, enabled: true,
    currentMode: {width: 1920, height: 1080, refresh: 60000}, ...over,
  });
  const saved = {
    "DP-3": {x: 0, y: 0, enabled: true, scale: 1, mode: {width: 1920, height: 1080, refresh: 60000}},
    "HDMI-A-1": {x: 1920, y: 0, enabled: true, scale: 1, mode: {width: 1920, height: 1080, refresh: 60000}},
  };
  // HDMI kept its custom x=1920 while DP-3 was away; the fresh DP-3 lands at
  // the end of the row (x=3840) until the shell reapplies the saved layout.
  const live = [output("HDMI-A-1", {x: 1920}), output("DP-3", {x: 3840})];
  assert.equal(differs(live, saved), true);
  assert.deepEqual(configsFor(live, saved).map(({output, x, y}) => ({output, x, y})),
    [{output: "DP-3", x: 0, y: 0}, {output: "HDMI-A-1", x: 1920, y: 0}]);
});

test("the resolution control cycles distinct sizes and wraps", () => {
  const modes = [
    {width: 1920, height: 1080, refresh: 60000},
    {width: 1920, height: 1080, refresh: 50000},
    {width: 1280, height: 720, refresh: 60000},
  ];
  assert.deepEqual(nextMode(modes, {width: 1920, height: 1080}), {width: 1280, height: 720, refresh: 60000});
  assert.deepEqual(nextMode(modes, {width: 1280, height: 720}), {width: 1920, height: 1080, refresh: 60000});
  assert.equal(nextMode([], {width: 1, height: 1}), undefined);
});

test("GNOME's monitor layout maps to the compositor's connector names", () => {
  const xml = `<monitors version="2">
    <configuration>
      <layoutmode>logical</layoutmode>
      <logicalmonitor><x>0</x><y>0</y><scale>1</scale><monitor>
        <monitorspec><connector>DP-3</connector></monitorspec>
        <mode><width>1920</width><height>1080</height><rate>60.000</rate></mode>
      </monitor></logicalmonitor>
      <logicalmonitor><x>1920</x><y>0</y><scale>1</scale><primary>yes</primary><monitor>
        <monitorspec><connector>HDMI-1</connector></monitorspec>
        <mode><width>1920</width><height>1080</height><rate>59.940</rate></mode>
      </monitor></logicalmonitor>
    </configuration>
    <configuration>
      <logicalmonitor><x>0</x><y>0</y><scale>1</scale><primary>yes</primary><monitor>
        <monitorspec><connector>HDMI-1</connector></monitorspec>
        <mode><width>1920</width><height>1080</height><rate>60.000</rate></mode>
      </monitor></logicalmonitor>
    </configuration>
  </monitors>`;
  const layout = fromMonitorsXml(xml, ["HDMI-A-1", "DP-3"]);
  assert.equal(layout.primary, "HDMI-A-1");
  assert.deepEqual(layout.displays["HDMI-A-1"], {x: 1920, y: 0, enabled: true, scale: 1,
    mode: {width: 1920, height: 1080, refresh: 59940}});
  assert.deepEqual(layout.displays["DP-3"], {x: 0, y: 0, enabled: true, scale: 1,
    mode: {width: 1920, height: 1080, refresh: 60000}});
});

test("a layout with no matching connector is ignored", () => {
  const xml = `<monitors><configuration><logicalmonitor><x>0</x><y>0</y>
    <monitor><monitorspec><connector>DP-9</connector></monitorspec></monitor>
  </logicalmonitor></configuration></monitors>`;
  assert.deepEqual(fromMonitorsXml(xml, ["HDMI-A-1"]), {displays: {}, primary: null});
  assert.deepEqual(fromMonitorsXml("not xml", ["HDMI-A-1"]), {displays: {}, primary: null});
});
