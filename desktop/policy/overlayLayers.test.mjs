import test from "node:test";
import assert from "node:assert/strict";
import {isOverlayBlocked, overlayStack} from "./overlayLayers.ts";

test("capture overlays stack above modal overlays even when registered first", () => {
  const enabled = [
    {id: "screenshot", overlayLayer: "capture"},
    {id: "switcher", overlayLayer: "modal"},
  ];
  assert.deepEqual(overlayStack(enabled).map(plugin => plugin.id), ["switcher", "screenshot"]);
});

test("overlay order within a layer follows enablement order", () => {
  const enabled = [{id: "first"}, {id: "second", overlayLayer: "modal"}];
  assert.deepEqual(overlayStack(enabled).map(plugin => plugin.id), ["first", "second"]);
});

test("capture overlays stay unblocked over Overview while modal overlays remain blocked", () => {
  assert.equal(isOverlayBlocked("modal", true, false), true);
  assert.equal(isOverlayBlocked(undefined, true, false), true);
  assert.equal(isOverlayBlocked("capture", true, false), false);
  assert.equal(isOverlayBlocked("capture", true, true), true);
});
