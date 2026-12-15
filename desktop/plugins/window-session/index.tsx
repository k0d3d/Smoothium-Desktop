import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Group, Image, Rect, Text } from "smoothium";
import { Icon } from "smoothium/ui";
import { iconFile, launchApplication, useApplications, type ApplicationInfo } from "../../system/applications.js";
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
  type PendingRestore,
  type WindowSessionStore,
} from "../../policy/windowSession.js";
import type { DesktopPlugin, OverlayProps, ServiceProps } from "../../shell/Plugins.js";

type SurfaceProps = Pick<OverlayProps, "tokens" | "Action" | "notify" | "form" | "settings"> & {
  invoke: (key: string) => void | Promise<void>;
  size: number;
  workspaces?: OverlayProps["workspaces"];
  setHeight?: (height: number) => void;
  setSetting?: (key: string, value: OverlayProps["settings"][string]) => Promise<void>;
};

const dataDir = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "smoothium");
const storePath = join(dataDir, "window-session.json");
const runtimeDir = process.env.XDG_RUNTIME_DIR || dataDir;
const launchedPath = join(runtimeDir, "smoothium-window-session-login.json");

function loadStoreFromDisk(): WindowSessionStore {
  try {
    if (!existsSync(storePath)) return emptyStore();
    return parseStore(readFileSync(storePath, "utf8"));
  } catch {
    return emptyStore();
  }
}

function writeStoreToDisk(next: WindowSessionStore): void {
  try {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const temp = `${storePath}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(temp, storePath);
  } catch (error) {
    console.warn("[window-session] failed to persist store:", error);
  }
}

function hasLaunchedForInstance(instance: string): boolean {
  try {
    if (!existsSync(launchedPath)) return false;
    const parsed = JSON.parse(readFileSync(launchedPath, "utf8")) as { instance?: string };
    return parsed.instance === instance;
  } catch {
    return false;
  }
}

function markLaunchedForInstance(instance: string): void {
  try {
    mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
    const temp = `${launchedPath}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify({ instance, at: Date.now() }), { mode: 0o600 });
    renameSync(temp, launchedPath);
  } catch (error) {
    console.warn("[window-session] failed to write login marker:", error);
  }
}

// Module-local reactive store shared between the background Service and the Panel Sheet.
interface RuntimeState {
  store: WindowSessionStore;
  status: string;
  relaunching: boolean;
}

const listeners = new Set<() => void>();
let runtimeState: RuntimeState = {
  store: loadStoreFromDisk(),
  status: "",
  relaunching: false,
};
let pendingQueue: PendingRestore[] = [];
let relaunchHoldUntil = 0;
let relaunchTimers: ReturnType<typeof setTimeout>[] = [];

function emit() {
  for (const listener of listeners) listener();
}

function setStore(next: WindowSessionStore, persist = true, status = runtimeState.status) {
  runtimeState = { ...runtimeState, store: next, status };
  if (persist) writeStoreToDisk(next);
  emit();
}

function setStatus(status: string, relaunching = runtimeState.relaunching) {
  runtimeState = { ...runtimeState, status, relaunching };
  emit();
}

function useSessionStore(): RuntimeState {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => runtimeState,
  );
}

function cancelRelaunchTimers() {
  for (const timer of relaunchTimers) clearTimeout(timer);
  relaunchTimers = [];
}

function executeSave(
  workspaces: ServiceProps["workspaces"] | undefined,
  apps: readonly ApplicationInfo[],
  notify?: ServiceProps["notify"],
  announce = false,
): number {
  if (!workspaces) return 0;
  const { clients } = workspaces.windows();
  const next = updateSession(runtimeState.store, clients, workspaces.stack, apps, {
    saveGeometry: true,
    saveSnapshot: true,
  });
  const count = next.snapshot.length;
  setStore(next, true, count ? `Saved ${count} ${count === 1 ? "window" : "windows"}` : "No open windows to save");
  if (announce && notify) {
    notify({
      title: "Window Session",
      body: count ? `Saved ${count} ${count === 1 ? "window" : "windows"} and app geometries.` : "No open windows to save.",
    });
  }
  return count;
}

function executeRelaunch(
  workspaces: ServiceProps["workspaces"] | undefined,
  apps: readonly ApplicationInfo[],
  notify?: ServiceProps["notify"],
  announce = true,
): number {
  if (!workspaces) return 0;
  const { clients } = workspaces.windows();
  const plan = planRelaunch(runtimeState.store, clients, apps);
  if (!plan.launches.length) {
    setStatus("All saved apps are already open", false);
    if (announce && notify) {
      notify({ title: "Window Session", body: "No additional saved apps need relaunching." });
    }
    return 0;
  }

  cancelRelaunchTimers();
  const now = Date.now();
  const ttl = 35_000;
  pendingQueue = plan.queue.map(entry => ({ entry, expiresAt: now + ttl }));
  relaunchHoldUntil = now + 22_000;
  setStatus(`Relaunching ${plan.launches.length} ${plan.launches.length === 1 ? "app" : "apps"}…`, true);

  plan.launches.forEach((item, index) => {
    const timer = setTimeout(() => {
      launchApplication(item.desktopId);
    }, index * 260);
    relaunchTimers.push(timer);
  });

  const finishTimer = setTimeout(() => {
    const stillActive = pendingQueue.filter(p => p.expiresAt > Date.now());
    pendingQueue = stillActive;
    setStatus(
      `Relaunched ${plan.launches.length} ${plan.launches.length === 1 ? "app" : "apps"}`,
      false,
    );
  }, Math.min(8000, plan.launches.length * 260 + 2500));
  relaunchTimers.push(finishTimer);

  if (announce && notify) {
    notify({
      title: "Window Session",
      body: `Relaunching ${plan.launches.length} saved ${plan.launches.length === 1 ? "app" : "apps"}.`,
    });
  }
  return plan.launches.length;
}

/** Headless background service: remembers geometry, restores newly mapped windows, and optionally relaunches on login. */
export function SessionService({ workspaces, settings, notify, subscribe }: ServiceProps) {
  const apps = useApplications();
  const appsRef = useRef(apps);
  appsRef.current = apps;
  const workspacesRef = useRef(workspaces);
  workspacesRef.current = workspaces;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const initialized = useRef(false);
  const knownIds = useRef(new Set<number>());
  const prevCount = useRef(0);
  const lastSignature = useRef("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressSaveUntil = useRef(0);

  // Subscribe to plugin actions ("save", "relaunch").
  useEffect(() => subscribe(key => {
    if (key === "save") executeSave(workspacesRef.current, appsRef.current, notify, true);
    else if (key === "relaunch") executeRelaunch(workspacesRef.current, appsRef.current, notify, true);
  }), [subscribe, notify]);

  // Clean up timers on disable/unmount.
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    cancelRelaunchTimers();
  }, []);

  // Optional automatic relaunch on fresh standalone login (once per compositor instance).
  useEffect(() => {
    const instance = workspaces.instance;
    if (!instance || !workspaces.standalone) return;
    if (!settings["relaunch-on-login"]) return;
    if (!apps.length) return; // Wait for desktop entry index to load
    if (!runtimeState.store.snapshot.length) return;
    if (hasLaunchedForInstance(instance)) return;

    markLaunchedForInstance(instance);
    const delayMs = Math.max(0, Math.min(30, Number(settings["relaunch-delay"] ?? 2))) * 1000;
    const timer = setTimeout(() => {
      executeRelaunch(workspacesRef.current, appsRef.current, notify, true);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [workspaces.instance, workspaces.standalone, settings["relaunch-on-login"], settings["relaunch-delay"], apps.length, notify]);

  // Observe windows: restore newly opened windows and debounced-save geometry/snapshot.
  const { clients } = workspaces.windows();
  const signature = clients
    .filter(c => c.parent === null && c.appId)
    .map(c => [
      c.id,
      c.appId,
      c.workspaceIndex,
      c.home || c.monitor,
      c.box.x,
      c.box.y,
      c.box.width,
      c.box.height,
      c.tiled ? 1 : 0,
      c.pinned ?? "",
      c.maximized ? 1 : 0,
      c.fullscreen ? 1 : 0,
    ].join(","))
    .join("|");

  useEffect(() => {
    const liveClients = workspacesRef.current.windows().clients;
    const presentIds = new Set(liveClients.map(c => c.id));

    for (const id of [...knownIds.current]) {
      if (!presentIds.has(id)) knownIds.current.delete(id);
    }

    if (!initialized.current) {
      for (const c of liveClients) {
        if (c.parent === null && c.appId) knownIds.current.add(c.id);
      }
      initialized.current = true;
      prevCount.current = liveClients.filter(c => c.parent === null && c.appId).length;
      lastSignature.current = signature;
      return;
    }

    // Restore newly opened top-level windows once they advertise an appId.
    const now = Date.now();
    pendingQueue = pendingQueue.filter(p => p.expiresAt > now);
    const rememberGeometry = settingsRef.current["remember-geometry"] !== false;
    const rememberMonitor = settingsRef.current["remember-monitor"] !== false;
    const rememberWorkspace = settingsRef.current["remember-workspace"] === true;

    for (const c of liveClients) {
      if (c.parent !== null || !c.appId || !c.appId.trim()) continue;
      if (knownIds.current.has(c.id)) continue;
      knownIds.current.add(c.id);

      const match = matchRestore(c, appsRef.current, pendingQueue, runtimeState.store.geometries, {
        now,
        rememberGeometry,
        rememberMonitor,
        rememberWorkspace,
      });
      if (match) {
        if (match.consumedIndex !== undefined) {
          pendingQueue.splice(match.consumedIndex, 1);
          if (!pendingQueue.length) relaunchHoldUntil = Math.min(relaunchHoldUntil, now + 2000);
        }
        suppressSaveUntil.current = now + 900;
        workspacesRef.current.restore?.(c.id, match.spec);
      }
    }

    if (signature === lastSignature.current) return;
    lastSignature.current = signature;

    const topCount = liveClients.filter(c => c.parent === null && c.appId).length;
    const shrunk = topCount < prevCount.current;
    prevCount.current = topCount;

    const wantsGeometry = settingsRef.current["remember-geometry"] !== false;
    const wantsAutoSave = settingsRef.current["auto-save-session"] !== false;
    if (!wantsGeometry && !wantsAutoSave) return;

    if (saveTimer.current) clearTimeout(saveTimer.current);
    // Use a longer grace window when windows close so logout cascades don't truncate the snapshot.
    const waitMs = Math.max(shrunk ? 3000 : 900, Math.max(0, suppressSaveUntil.current - Date.now()));
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      const ws = workspacesRef.current;
      const latest = ws.windows().clients;
      const holdingSnapshot = Date.now() < relaunchHoldUntil && pendingQueue.length > 0;
      const saveSnapshot = settingsRef.current["auto-save-session"] !== false && !holdingSnapshot;
      const saveGeometry = settingsRef.current["remember-geometry"] !== false;
      if (!saveSnapshot && !saveGeometry) return;
      const next = updateSession(runtimeState.store, latest, ws.stack, appsRef.current, {
        saveGeometry,
        saveSnapshot,
      });
      setStore(next, true);
    }, waitMs);
  }, [signature]);

  return null;
}

/** Panel face: window-restore glyph with a subtle accent dot when login relaunch is enabled. */
export function Face({ size, tokens, settings }: SurfaceProps) {
  const { color, icons, radius } = tokens;
  const glyph = Math.min(icons.control, Math.max(14, size - 14));
  const at = Math.round((size - glyph) / 2);
  const active = settings["relaunch-on-login"] === true;
  return (
    <Group width={size} height={size}>
      <Icon
        src="/usr/share/icons/Adwaita/symbolic/ui/window-restore-symbolic.svg"
        size={glyph}
        x={at}
        y={at}
        tint={color.text}
        interactive={false}
      />
      {active && (
        <Rect
          x={size - 8}
          y={4}
          width={5}
          height={5}
          radius={radius.pill}
          fill={color.accent}
          interactive={false}
        />
      )}
    </Group>
  );
}

function formatSavedTime(savedAt: number): string {
  if (!savedAt) return "Not saved yet";
  const d = new Date(savedAt);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `Saved ${hh}:${mm}`;
}

/** Interactive popover sheet for saving, inspecting, filtering, and relaunching saved window sessions. */
export function SessionSheet({ tokens, Action, notify, settings, workspaces, setHeight, setSetting }: SurfaceProps) {
  const { color, hairline, radius, space, type } = tokens;
  const { store, status, relaunching } = useSessionStore();
  const apps = useApplications();
  const [scroll, setScroll] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);

  const grouped = useMemo(() => summarizeSnapshot(store.snapshot), [store.snapshot]);
  const excludedSet = useMemo(() => new Set(store.excluded), [store.excluded]);
  const geomCount = Object.keys(store.geometries).length;
  const relaunchOnLogin = settings["relaunch-on-login"] === true;

  const maxVisible = 5;
  const maxScroll = Math.max(0, grouped.length - maxVisible);
  const clampedScroll = Math.min(scroll, maxScroll);
  const visible = grouped.slice(clampedScroll, clampedScroll + maxVisible);

  const width = 344;
  const toggleH = 48;
  const actionsY = toggleH + space.sm;
  const actionsH = 40;
  const listHeaderY = actionsY + actionsH + space.md;
  const listY = listHeaderY + 22;
  const rowH = 48;
  const rowStep = rowH + 6;
  const listH = visible.length > 0 ? visible.length * rowStep - 6 : 64;
  const footerY = listY + listH + space.md;
  const footerH = 36;
  const totalHeight = footerY + footerH;

  useEffect(() => {
    setHeight?.(totalHeight);
  }, [setHeight, totalHeight]);

  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 3500);
    return () => clearTimeout(t);
  }, [confirmClear]);

  function onToggleLogin() {
    void setSetting?.("relaunch-on-login", !relaunchOnLogin);
  }

  function onSaveNow() {
    setConfirmClear(false);
    executeSave(workspaces, apps, notify, true);
  }

  function onRelaunch() {
    setConfirmClear(false);
    executeRelaunch(workspaces, apps, notify, true);
  }

  function onToggleApp(key: string) {
    setConfirmClear(false);
    const next = toggleExcluded(store, key);
    setStore(next, true);
  }

  function onClear() {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    setScroll(0);
    setStore(emptyStore(), true, "Saved session cleared");
    notify({ title: "Window Session", body: "Cleared saved session and remembered geometries." });
  }

  const includedCount = grouped.filter(g => !excludedSet.has(g.key)).length;

  return (
    <Group
      width={width}
      height={totalHeight}
      onWheel={e => {
        if (maxScroll <= 0) return;
        setScroll(s => Math.max(0, Math.min(maxScroll, s + Math.sign(e.delta))));
      }}
    >
      {/* Relaunch on login toggle row */}
      <Action y={0} width={width} height={toggleH} active={relaunchOnLogin} press={onToggleLogin}>
        <Text x={space.md} y={9} width={240} maxLines={1} {...type.label} color={color.text} interactive={false}>
          Relaunch apps on login
        </Text>
        <Text x={space.md} y={27} width={240} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
          {relaunchOnLogin
            ? `${includedCount} ${includedCount === 1 ? "app" : "apps"} queued for next login`
            : "Only remember window size & position"}
        </Text>
        <Rect
          x={width - 52}
          y={13}
          width={40}
          height={22}
          radius={radius.pill}
          fill={relaunchOnLogin ? color.accent : color.surfacePressed}
          border={relaunchOnLogin ? undefined : hairline}
          interactive={false}
        >
          <Rect
            x={relaunchOnLogin ? 20 : 2}
            y={2}
            width={18}
            height={18}
            radius={radius.pill}
            fill={relaunchOnLogin ? color.onAccent : color.text}
            interactive={false}
          />
        </Rect>
      </Action>

      {/* Primary actions: Save now & Relaunch */}
      <Action x={0} y={actionsY} width={168} height={actionsH} press={onSaveNow}>
        <Text y={11} width={168} align="center" {...type.label} color={color.text} interactive={false}>
          Save snapshot
        </Text>
      </Action>
      <Action
        x={176}
        y={actionsY}
        width={168}
        height={actionsH}
        active={relaunching}
        press={onRelaunch}
      >
        <Text y={11} width={168} align="center" {...type.label}
          color={grouped.length ? color.text : color.textMuted} interactive={false}>
          {relaunching ? "Relaunching…" : "Relaunch now"}
        </Text>
      </Action>

      {/* Section header */}
      <Text x={4} y={listHeaderY} width={190} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
        Saved session ({grouped.length})
      </Text>
      <Text
        x={196}
        y={listHeaderY}
        width={144}
        align="end"
        maxLines={1}
        {...type.caption}
        font={type.mono}
        color={color.textMuted}
        interactive={false}
      >
        {formatSavedTime(store.savedAt)}
      </Text>

      {/* Saved app rows */}
      {visible.length === 0 ? (
        <Rect y={listY} width={width} height={64} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
          <Text x={space.md} y={13} width={width - space.lg} {...type.label} color={color.text} interactive={false}>
            No saved session yet
          </Text>
          <Text x={space.md} y={34} width={width - space.lg} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
            Open windows auto-save, or press Save snapshot.
          </Text>
        </Rect>
      ) : (
        visible.map((item, i) => {
          const excluded = excludedSet.has(item.key);
          const resolved = resolveApp(item.appId, apps);
          const iconPath = resolved.icon ? iconFile(resolved.icon) : null;
          const canLaunch = Boolean(item.desktopId || resolved.desktopId);
          return (
            <Action
              key={item.key}
              y={listY + i * rowStep}
              width={width}
              height={rowH}
              press={() => onToggleApp(item.key)}
            >
              {iconPath ? (
                <Image x={10} y={12} width={24} height={24} src={iconPath} fit="contain" interactive={false} />
              ) : (
                <Rect x={10} y={12} width={24} height={24} radius={radius.micro} fill={color.surfacePressed} interactive={false}>
                  <Text y={5} width={24} align="center" {...type.micro} color={color.textSecondary} interactive={false}>
                    {item.name.slice(0, 2).toUpperCase()}
                  </Text>
                </Rect>
              )}
              <Text
                x={44}
                y={8}
                width={212}
                maxLines={1}
                {...type.label}
                color={excluded ? color.textMuted : color.text}
                interactive={false}
              >
                {item.count > 1 ? `${item.name} ×${item.count}` : item.name}
              </Text>
              <Text
                x={44}
                y={26}
                width={212}
                maxLines={1}
                {...type.caption}
                font={type.mono}
                color={color.textSecondary}
                interactive={false}
              >
                {describePlacement(item.primary)}
              </Text>
              <Rect
                x={width - 74}
                y={13}
                width={62}
                height={22}
                radius={radius.pill}
                fill={!canLaunch || excluded ? color.surfacePressed : color.accent + "28"}
                border={!canLaunch || excluded ? hairline : { width: 1, color: color.accent }}
                interactive={false}
              >
                <Text
                  y={4}
                  width={62}
                  align="center"
                  {...type.micro}
                  color={!canLaunch || excluded ? color.textMuted : color.accent}
                  interactive={false}
                >
                  {!canLaunch ? "Geom" : excluded ? "Skip" : "Login"}
                </Text>
              </Rect>
            </Action>
          );
        })
      )}

      {/* Footer: geometry count / status + two-step Clear */}
      <Text
        x={4}
        y={footerY + 10}
        width={220}
        maxLines={1}
        {...type.caption}
        font={type.mono}
        color={color.textSecondary}
        interactive={false}
      >
        {status || `${geomCount} remembered ${geomCount === 1 ? "app" : "apps"}${maxScroll > 0 ? ` · ${clampedScroll + 1}/${maxScroll + 1}` : ""}`}
      </Text>
      <Action x={width - 108} y={footerY} width={108} height={footerH} active={confirmClear} press={onClear}>
        <Text
          y={9}
          width={108}
          align="center"
          {...type.caption}
          color={confirmClear ? color.danger : color.textSecondary}
          interactive={false}
        >
          {confirmClear ? "Confirm clear" : "Clear saved…"}
        </Text>
      </Action>
    </Group>
  );
}

const plugin: DesktopPlugin = {
  api: 1,
  service: { render: SessionService },
  face: { render: Face },
  sheet: { render: SessionSheet, height: 240 },
};

export default plugin;
