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
