// Profile merging: a captured profile written before a setting existed must
// still get every default, and the dock metrics must stay consistent with it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function profile(options) {
  process.env.DESKTOP_BASELINE = "0";
  process.env.DESKTOP_CONFIG = "/nonexistent/smoothium/desktop.json";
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
  assert.equal(settings.dockRailWidth, 48);
  assert.equal(settings.dockInset, 4);
  assert.equal(settings.dockReserve, 56);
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

test("reserved work area matches the slim rail geometry", async () => {
  profile(undefined);
  const [{RAIL}, s] = await Promise.all([import("./policy/panelLayout.ts"), import("./settings.ts?rail-geometry")]);
  assert.equal(s.dockWidth, RAIL.size - RAIL.paddingStart - RAIL.paddingEnd);
  assert.equal(s.dockRailWidth, RAIL.size);
  assert.equal(s.dockInset, RAIL.margin);
  assert.equal(s.dockReserve, RAIL.size + RAIL.margin + 4);
});

test("legacy dock preferences do not shrink the panel", async () => {
  profile({dock: {visible: true, iconSize: 24}});
  const shown = await import("./settings.ts?dock-shown");
  assert.equal(shown.dockWidth, 40);
  assert.equal(shown.dockRailWidth, 48);
  assert.equal(shown.dockInset, 4);
  assert.equal(shown.dockReserve, 56);
  profile({dock: {visible: false, iconSize: 24}});
  const hidden = await import("./settings.ts?dock-hidden");
  assert.equal(hidden.dockWidth, 40);
  assert.equal(hidden.dockRailWidth, 48);
  assert.equal(hidden.dockReserve, 56);
});

test("panel geometry comes from the profile file so a saved change can reload", async () => {
  const dir = mkdtempSync(join(tmpdir(), "smoothium-profile-"));
  const file = join(dir, "desktop.json");
  try {
    writeFileSync(file, JSON.stringify({panel: {edge: "top", size: 56, iconSize: 24,
      paddingStart: 8, paddingEnd: 4, margin: 6, windowGap: 10}}));
    process.env.DESKTOP_BASELINE = "0";
    delete process.env.DESKTOP_OPTIONS;
    process.env.DESKTOP_CONFIG = file;
    const settings = await import("./settings.ts?file-profile");
    assert.equal(settings.panel.edge, "top");
    assert.equal(settings.panel.size, 56);
    assert.equal(settings.panel.iconSize, 24);
    assert.equal(settings.panel.paddingStart, 8);
    assert.equal(settings.panel.paddingEnd, 4);
    assert.equal(settings.panel.margin, 6);
    assert.equal(settings.dockWidth, 44);
    assert.equal(settings.dockRailWidth, 56);
    assert.equal(settings.dockInset, 6);
    assert.equal(settings.dockReserve, 72);
    assert.equal(settings.dockIconSize, 24);
  } finally {
    delete process.env.DESKTOP_OPTIONS;
    delete process.env.DESKTOP_CONFIG;
    rmSync(dir, {recursive: true, force: true});
  }
});
