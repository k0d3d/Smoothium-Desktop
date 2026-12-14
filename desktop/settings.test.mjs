// Profile merging: a captured profile written before a setting existed must
// still get every default, and the dock metrics must stay consistent with it.
import assert from "node:assert/strict";
import { test } from "node:test";

function profile(options) {
  process.env.DESKTOP_BASELINE = "0";
  if (options === undefined) delete process.env.DESKTOP_OPTIONS;
  else process.env.DESKTOP_OPTIONS = JSON.stringify(options);
}

test("without a profile the fallbacks are the design defaults", async () => {
  profile(undefined);
  const settings = await import("./settings.ts?defaults");
  assert.equal(settings.dock.iconSize, 32);
  assert.equal(settings.theme.accent, "#89b4ff");
  assert.equal(settings.theme.glass, true);
  assert.equal(settings.theme.uiFont, "Inter");
  assert.equal(settings.theme.monoFont, "JetBrains Mono");
  assert.equal(settings.theme.reduceMotion, false);
  assert.equal(settings.theme.radius, 12);
  assert.equal(settings.placement.edge, "right");
  assert.equal(settings.dockWidth, 40);
  assert.equal(settings.dockRailWidth, 64);
  assert.equal(settings.dockReserve, 80);
});

test("a partial profile keeps the new theme defaults", async () => {
  profile({theme: {accent: "#ff8800", compact: true}});
  const settings = await import("./settings.ts?partial");
  assert.equal(settings.theme.accent, "#ff8800");
  assert.equal(settings.theme.compact, true);
  assert.equal(settings.theme.glass, true);
  assert.equal(settings.theme.uiFont, "Inter");
  assert.equal(settings.theme.monoFont, "JetBrains Mono");
  assert.equal(settings.theme.reduceMotion, false);
  assert.equal(settings.theme.radius, 12);
  assert.equal(settings.form, false);
});

test("a profile that sets one group leaves the others untouched", async () => {
  profile({theme: {glass: false, uiFont: "Cantarell"}, dock: {iconSize: 24}});
  const settings = await import("./settings.ts?group");
  assert.equal(settings.theme.glass, false);
  assert.equal(settings.theme.uiFont, "Cantarell");
  assert.equal(settings.theme.monoFont, "JetBrains Mono");
  assert.equal(settings.dock.iconSize, 24);
  assert.equal(settings.dock.opacity, 93);
  assert.equal(settings.panel.refreshSeconds, 5);
});

test("legacy dock preferences do not shrink the panel", async () => {
  profile({dock: {visible: true, iconSize: 24}});
  const shown = await import("./settings.ts?dock-shown");
  assert.equal(shown.dockWidth, 40);
  assert.equal(shown.dockRailWidth, 64);
  assert.equal(shown.dockInset, 16);
  assert.equal(shown.dockReserve, 80);
  profile({dock: {visible: false, iconSize: 24}});
  const hidden = await import("./settings.ts?dock-hidden");
  assert.equal(hidden.dockWidth, 40);
  assert.equal(hidden.dockRailWidth, 64);
  assert.equal(hidden.dockReserve, 80);
});
