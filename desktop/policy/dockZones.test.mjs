import test from "node:test";
import assert from "node:assert/strict";
import {
  DOCK_HEADER_H,
  defaultDockZones,
  defaultZoneForLayer,
  dockRevealProgress,
  dockedGroups,
  hitTestDockZone,
  normalizeDockZones,
  resolveZoneBox,
  shouldTearOff,
  zonesForOutput,
} from "./dockZones.ts";

const area = { x: 0, y: 0, width: 1860, height: 1080 };

test("defaultDockZones defines non-overlapping Desktop and On-Top zones that fit workArea", () => {
  const zones = defaultDockZones();
  assert.equal(zones.filter((z) => z.layer === "desktop").length, 3);
  assert.equal(zones.filter((z) => z.layer === "ontop").length, 3);

  const resolved = zones.map((z) => resolveZoneBox(z, area));
  for (const r of resolved) {
    assert.ok(r.outer.x >= area.x);
    assert.ok(r.outer.y >= area.y);
    assert.ok(r.outer.x + r.outer.width <= area.x + area.width);
    assert.ok(r.outer.y + r.outer.height <= area.y + area.height);
    assert.equal(r.header.height, DOCK_HEADER_H);
    assert.equal(r.content.y, r.outer.y + DOCK_HEADER_H);
    assert.equal(r.content.height, r.outer.height - DOCK_HEADER_H);
  }

  // Verify no pair of default zones overlaps so all 6 are simultaneously droppable.
  for (let i = 0; i < resolved.length; i++) {
    for (let j = i + 1; j < resolved.length; j++) {
      const a = resolved[i].outer;
      const b = resolved[j].outer;
      const overlap =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      assert.equal(overlap, false, `${resolved[i].zone.id} overlaps ${resolved[j].zone.id}`);
    }
  }
});

test("hitTestDockZone resolves points to exact zones and respects layer and output filters", () => {
  const zones = defaultDockZones();
  const topLeft = resolveZoneBox(defaultZoneForLayer(zones, "DP-1", "desktop"), area);
  const hitDesktop = hitTestDockZone(
    zones,
    area,
    "DP-1",
    topLeft.outer.x + 20,
    topLeft.outer.y + 20,
  );
  assert.equal(hitDesktop?.zone.id, "desktop-top-left");

  // Filtering to ontop skips desktop zones at that point.
  const filteredMiss = hitTestDockZone(
    zones,
    area,
    "DP-1",
    topLeft.outer.x + 20,
    topLeft.outer.y + 20,
    "ontop",
  );
  assert.equal(filteredMiss, null);

  const topRight = resolveZoneBox(defaultZoneForLayer(zones, "DP-1", "ontop"), area);
  const hitOntop = hitTestDockZone(
    zones,
    area,
    "DP-1",
    topRight.outer.x + 30,
    topRight.outer.y + 30,
  );
  assert.equal(hitOntop?.zone.id, "ontop-top-right");
});

test("dockedGroups stacks multiple windows in the same zone and picks the most recently activated tab", () => {
  const docked = {
    10: { zoneId: "ontop-top-right", layer: "ontop", output: "DP-1", activeAt: 100 },
    20: { zoneId: "ontop-top-right", layer: "ontop", output: "DP-1", activeAt: 250 },
    30: { zoneId: "desktop-top-left", layer: "desktop", output: "DP-1", activeAt: 300 },
    40: { zoneId: "ontop-top-right", layer: "ontop", output: "HDMI-1", activeAt: 400 },
  };
  const ontopDP1 = dockedGroups(docked, [10, 20, 30, 40], "DP-1", "ontop");
  assert.deepEqual(ontopDP1.get("ontop-top-right"), { ids: [10, 20], activeId: 20 });
  assert.equal(ontopDP1.size, 1);

  const desktopDP1 = dockedGroups(docked, [10, 20, 30, 40], "DP-1", "desktop");
  assert.deepEqual(desktopDP1.get("desktop-top-left"), { ids: [30], activeId: 30 });
});

test("shouldTearOff, dockRevealProgress, and normalizeDockZones validate drag thresholds", () => {
  assert.equal(shouldTearOff(10, 10), false);
  assert.equal(shouldTearOff(48, 0), true);
  assert.equal(shouldTearOff(35, 35), true);

  // Clicking a dock header tab stays at 0 reveal throughout the 16px deadzone, then fades smoothly to 1.
  assert.equal(dockRevealProgress(0, true), 0);
  assert.equal(dockRevealProgress(12, true), 0);
  assert.equal(dockRevealProgress(16, true), 0);
  const mid = dockRevealProgress(64, true);
  assert.ok(mid > 0.45 && mid < 0.55, `expected ~0.5 mid-ramp, got ${mid}`);
  assert.equal(dockRevealProgress(112, true), 1);
  assert.equal(dockRevealProgress(240, true), 1);

  // Window Action Menu handlebar ramps faster after a tiny 6px deadzone.
  assert.equal(dockRevealProgress(4, false), 0);
  assert.ok(dockRevealProgress(30, false) > 0.4);
  assert.equal(dockRevealProgress(60, false), 1);

  assert.equal(normalizeDockZones(null).length, 6);
  const custom = normalizeDockZones([
    { id: "mini", label: "Mini", layer: "ontop", x: 0.7, y: 0.7, width: 0.25, height: 0.25, output: "DP-1" },
    { id: "bad", label: "Bad", layer: "invalid", x: 0, y: 0, width: 0.5, height: 0.5 },
  ]);
  assert.equal(custom.length, 1);
  assert.equal(zonesForOutput(custom, "DP-1").length, 1);
  assert.equal(zonesForOutput(custom, "HDMI-1").length, 0);
});
