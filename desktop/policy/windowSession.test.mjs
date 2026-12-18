import test from "node:test";
import assert from "node:assert/strict";
import {
  describePlacement,
  emptyStore,
  matchRestore,
  parseStore,
  planRelaunch,
  resolveApp,
  summarizeSnapshot,
  toggleExcluded,
  updateSession,
} from "./windowSession.ts";

const apps = [
  { id: "org.gnome.Nautilus", name: "Files", detail: "", icon: "nautilus", path: "/usr/share/applications/org.gnome.Nautilus.desktop", wmClass: "" },
  { id: "google-chrome", name: "Google Chrome", detail: "", icon: "google-chrome", path: "/usr/share/applications/google-chrome.desktop", wmClass: "Google-chrome" },
  { id: "code", name: "VS Code", detail: "", icon: "code", path: "/usr/share/applications/code.desktop", wmClass: "Code" },
  { id: "zellij-terminal", name: "Zellij", detail: "", icon: "terminal", path: "/home/u/.local/share/applications/zellij-terminal.desktop", wmClass: "foot" },
];

function makeWindow(overrides = {}) {
  return {
    id: 1,
    appId: "Google-chrome",
    title: "Smoothium",
    width: 1200,
    height: 800,
    parent: null,
    workspace: 1,
    workspaceIndex: 0,
    monitor: "DP-1",
    home: "DP-1",
    frame: { x: 0, y: 0, width: 0.5, height: 0.5 },
    box: { x: 40, y: 60, width: 1200, height: 800 },
    tiled: false,
    maximized: false,
    fullscreen: false,
    ...overrides,
  };
}

test("resolveApp matches desktop id, wmClass, and unambiguous reverse-DNS tails", () => {
  assert.equal(resolveApp("Google-chrome", apps).desktopId, "google-chrome");
  assert.equal(resolveApp("org.gnome.Nautilus.desktop", apps).desktopId, "org.gnome.Nautilus");
  assert.equal(resolveApp("nautilus", apps).desktopId, "org.gnome.Nautilus");
  assert.equal(resolveApp("foot", apps).desktopId, "zellij-terminal");
  assert.equal(resolveApp("custom.unknown.App", apps).name, "App");
  assert.equal(resolveApp("custom.unknown.App", apps).desktopId, undefined);
});

test("updateSession captures floating restore box under maximized windows and never wipes snapshot on empty shutdown", () => {
  let store = emptyStore();
  const chrome = makeWindow({
    id: 10,
    appId: "Google-chrome",
    maximized: true,
    box: { x: 0, y: 0, width: 1920, height: 1080 },
    restoreBox: { x: 100, y: 80, width: 1100, height: 740 },
    workspaceIndex: 1,
  });
  const dialog = makeWindow({ id: 11, appId: "Google-chrome", parent: 10, title: "Open File" });
  store = updateSession(store, [chrome, dialog], [10, 11], apps, { now: 1000 });

  assert.equal(store.snapshot.length, 1);
  assert.equal(store.snapshot[0].desktopId, "google-chrome");
  assert.deepEqual(store.snapshot[0].box, { x: 100, y: 80, width: 1100, height: 740 });
  assert.equal(store.snapshot[0].maximized, true);
  assert.equal(store.geometries["google-chrome"].workspaceIndex, 1);

  // Empty window list (e.g. during logout) preserves the previous snapshot.
  const duringShutdown = updateSession(store, [], [], apps, { now: 2000 });
  assert.equal(duringShutdown.snapshot.length, 1);
  assert.equal(duringShutdown.savedAt, 1000);
});

test("planRelaunch deduplicates launches per desktopId, respects exclusions, and skips running apps", () => {
  let store = emptyStore();
  const c1 = makeWindow({ id: 1, appId: "Google-chrome", title: "Docs", workspaceIndex: 0 });
  const c2 = makeWindow({ id: 2, appId: "Google-chrome", title: "Mail", workspaceIndex: 1 });
  const ed = makeWindow({ id: 3, appId: "Code", title: "proscenium", workspaceIndex: 1 });
  const term = makeWindow({ id: 4, appId: "foot", title: "zellij", workspaceIndex: 2 });
  store = updateSession(store, [c1, c2, ed, term], [1, 2, 3, 4], apps, { now: 5000 });
  store = toggleExcluded(store, "zellij-terminal");

  // VS Code is already running (e.g. via autostart), Chrome has 2 saved windows, Zellij is excluded.
  const plan = planRelaunch(store, [makeWindow({ id: 99, appId: "Code" })], apps);
  assert.deepEqual(plan.launches.map(l => l.desktopId), ["google-chrome"]);
  assert.equal(plan.queue.length, 2);
  assert.deepEqual(plan.queue.map(q => q.title), ["Docs", "Mail"]);
});

test("matchRestore prefers queued session slot (exact title then FIFO) before remembered geometry", () => {
  let store = emptyStore();
  const c1 = makeWindow({ id: 1, appId: "Google-chrome", title: "Docs", workspaceIndex: 0, box: { x: 10, y: 20, width: 900, height: 700 } });
  const c2 = makeWindow({ id: 2, appId: "Google-chrome", title: "Mail", workspaceIndex: 2, box: { x: 200, y: 120, width: 800, height: 600 } });
  store = updateSession(store, [c1, c2], [1, 2], apps, { now: 1000 });

  const queue = store.snapshot.map(entry => ({ entry, expiresAt: 60000 }));
  const hitMail = matchRestore(
    makeWindow({ id: 50, appId: "Google-chrome", title: "Mail" }),
    apps,
    queue,
    store.geometries,
    { now: 2000, rememberGeometry: true, rememberMonitor: true, rememberWorkspace: false },
  );
  assert.equal(hitMail?.source, "session");
  assert.equal(hitMail?.consumedIndex, 1);
  assert.equal(hitMail?.spec.workspaceIndex, 2);

  // When queue is empty, falls back to remembered geometry honoring rememberWorkspace=false.
  const fallback = matchRestore(
    makeWindow({ id: 51, appId: "Google-chrome", title: "New Tab" }),
    apps,
    [],
    store.geometries,
    { now: 2000, rememberGeometry: true, rememberMonitor: true, rememberWorkspace: false },
  );
  assert.equal(fallback?.source, "geometry");
  assert.equal(fallback?.spec.workspaceIndex, undefined);
  assert.equal(fallback?.spec.output, "DP-1");
});

test("parseStore round-trips cleanly and rejects corrupted input", () => {
  let store = emptyStore();
  store = updateSession(store, [makeWindow({ pinned: 0, tiled: true })], [1], apps, { now: 1234 });
  store = toggleExcluded(store, "code");
  const restored = parseStore(JSON.stringify(store));
  assert.deepEqual(restored, store);
  assert.deepEqual(parseStore("{not valid json"), emptyStore());
  assert.equal(describePlacement(store.snapshot[0]), "WS 1 · DP-1 · Left");
  assert.equal(summarizeSnapshot(store.snapshot).length, 1);
});

test("windowSession ignores portal dialogs, HUD bars, and compact secondary prompts of maximized apps", () => {
  let store = emptyStore();
  const mainWin = makeWindow({
    id: 10,
    appId: "openscreen",
    title: "Openscreen",
    width: 1200,
    height: 800,
    box: { x: 100, y: 100, width: 1200, height: 800 },
    maximized: true,
  });
  const portal = makeWindow({
    id: 11,
    appId: "xdg-desktop-portal-gtk",
    title: "Save File",
    width: 850,
    height: 620,
    box: { x: 200, y: 200, width: 850, height: 620 },
  });
  const hud = makeWindow({
    id: 12,
    appId: "openscreen",
    title: "Openscreen",
    width: 680,
    height: 82,
    box: { x: 300, y: 900, width: 680, height: 82 },
  });
  store = updateSession(store, [mainWin, portal, hud], [10, 11, 12], apps, { now: 5000 });
  assert.ok(store.geometries["openscreen"]);
  assert.equal(store.geometries["xdg-desktop-portal-gtk"], undefined);
  assert.equal(store.snapshot.length, 1);

  // Floating HUD bar must NOT inherit main window's maximized geometry
  assert.equal(
    matchRestore(hud, apps, [], store.geometries, {
      rememberGeometry: true,
      rememberMonitor: true,
      rememberWorkspace: false,
      existingClients: [mainWin, hud],
    }),
    null,
  );

  // Compact exit confirmation prompt spawned while main window is open must NOT be maximized
  const prompt = makeWindow({
    id: 13,
    appId: "openscreen",
    title: "Openscreen",
    width: 460,
    height: 240,
    box: { x: 400, y: 400, width: 460, height: 240 },
  });
  assert.equal(
    matchRestore(prompt, apps, [], store.geometries, {
      rememberGeometry: true,
      rememberMonitor: true,
      rememberWorkspace: false,
      existingClients: [mainWin, prompt],
    }),
    null,
  );

  // Stale portal entries saved in older window-session.json files are scrubbed on parseStore()
  const dirty = JSON.stringify({
    version: 1,
    savedAt: 5000,
    geometries: {
      "xdg-desktop-portal-gtk": {
        key: "xdg-desktop-portal-gtk",
        appId: "xdg-desktop-portal-gtk",
        name: "Portal",
        output: "DP-1",
        workspaceIndex: 0,
        box: { x: 0, y: 0, width: 900, height: 1000 },
        tiled: false,
        maximized: true,
        fullscreen: false,
        updatedAt: 5000,
      },
    },
    snapshot: [],
    excluded: [],
  });
  assert.equal(parseStore(dirty).geometries["xdg-desktop-portal-gtk"], undefined);
});

test("updateSession preserves floating restoreBox when a workspace switches to tiled Columns or Sliding Tiles", () => {
  const floatingBox = { x: 140, y: 90, width: 860, height: 620 };
  const tileBox = { x: 16, y: 16, width: 920, height: 1048 };
  const floatingClient = {
    id: 1, parent: null, appId: "foot", title: "Shell",
    width: 860, height: 620,
    workspace: 1, workspaceIndex: 0, monitor: "DP-1", home: "DP-1",
    box: floatingBox, restoreBox: floatingBox,
    tiled: false, maximized: false, fullscreen: false,
    frame: { x: 0, y: 0, width: 0.5, height: 0.5 },
  };
  const s1 = updateSession(emptyStore(), [floatingClient], [1], apps, { now: 1000 });
  assert.deepEqual(s1.geometries["zellij-terminal"].box, floatingBox);

  // When tiled in Sliding Tiles, box is tileBox while restoreBox (from floatingBackup) stays floatingBox.
  const tiledClient = { ...floatingClient, box: tileBox, restoreBox: floatingBox, tiled: true };
  const s2 = updateSession(s1, [tiledClient], [1], apps, { now: 2000 });
  assert.deepEqual(s2.geometries["zellij-terminal"].box, floatingBox);

  // Even without restoreBox on the tiled snapshot, previous remembered floating box is preserved.
  const tiledNoBackup = { ...floatingClient, box: tileBox, restoreBox: undefined, tiled: true };
  const s3 = updateSession(s1, [tiledNoBackup], [1], apps, { now: 3000 });
  assert.deepEqual(s3.geometries["zellij-terminal"].box, floatingBox);

  // Docked windows persist their dock zone + layer while preserving floating restoreBox across round-trip.
  const dockedClient = {
    ...floatingClient,
    box: { x: 1200, y: 40, width: 520, height: 420 },
    restoreBox: floatingBox,
    dock: { zoneId: "ontop-top-right", layer: "ontop" },
  };
  const s4 = updateSession(s1, [dockedClient], [1], apps, { now: 4000 });
  assert.deepEqual(s4.geometries["zellij-terminal"].dock, { zoneId: "ontop-top-right", layer: "ontop" });
  assert.deepEqual(s4.geometries["zellij-terminal"].box, floatingBox);
  const parsed = parseStore(JSON.stringify(s4));
  assert.deepEqual(parsed.geometries["zellij-terminal"].dock, { zoneId: "ontop-top-right", layer: "ontop" });
  assert.match(describePlacement(parsed.snapshot[0]), /On-Top Dock/);

  // Temporarily rescuing a tiled window onto another monitor while its home output is offline
  // must preserve the remembered home monitor, floating box, and tiled status.
  const rescuedSnapshot = {
    ...floatingClient,
    monitor: "DP-2",
    home: "DP-1",
    box: { x: 40, y: 40, width: 700, height: 500 },
    restoreBox: undefined,
    tiled: false,
  };
  const s5 = updateSession(s2, [rescuedSnapshot], [1], apps, { now: 5000 });
  assert.equal(s5.geometries["zellij-terminal"].output, "DP-1");
  assert.deepEqual(s5.geometries["zellij-terminal"].box, floatingBox);
  assert.equal(s5.geometries["zellij-terminal"].tiled, true);
});
