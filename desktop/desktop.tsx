import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  close, configureOutputs, copyData, encodePng, focus, GestureBinding, Group, hasFeature, Image, instant, launch, PointerBinding, Rect, Reserve,
  Mirror, Screen, screenshot, Shortcut, Text, translate, tween, useCompositorInstance, useFocusedWindow, useOutputs, usePersistentReducer,
  usePersistentState, useInput, useShares, useWindows, WheelBinding, Window, type Rectangle,
  type StageDragEvent, type StageResizeEvent, type StageWheelEvent,
} from "smoothium";
import { FocusScope } from "smoothium/ui";
import { Overview } from "./shell/Overview.js";
import { PluginHelp, PluginHost, PluginLauncher, PluginOverview, type LauncherActions } from "./shell/Plugins.js";
import { dragTarget, vertical, type View } from "./policy/activities.js";
import { wheelDirections, wheelState } from "./policy/wheel.js";
import { baseline, placement, dockReserve, session, theme, tilingSettings } from "./settings.js";
import { blur, border, color, elevation, glassFill, hairline, radius, type } from "./ui/tokens.js";
import { Panel } from "./shell/Panel.js";
import { Osd } from "./shell/Osd.js";
import { Services, useIndicators } from "./shell/Services.js";
import { Session, standalone } from "./shell/Session.js";
import { notify } from "./system/notifications.js";
import { SharePicker } from "./shell/SharePicker.js";
import { HotCorners } from "./shell/HotCorners.js";
import { Displays } from "./shell/Displays.js";
import { Settings } from "./shell/Settings.js";
import { configsFor, differs, fromMonitorsXml, type SavedDisplay, type SavedDisplays } from "./policy/displayLayout.js";
import { arrange, divider, edge, edgeBand, effectiveWorkspaceLayoutMode, fit, frame, initial, isAuxiliaryClient, layoutIndex, reduce, swipeDelta, tiles, tiling } from "./policy/workspaces.js";
import {
  consumeIntoColumn, cycleColumnWidth, expelFromColumn, focusAdjacentColumn, focusInColumn,
  findWindowColumn, layoutModeLabel, layoutStrip, moveColumn, nextLayoutMode, panStripCamera, resizeColumnPixelWidth,
  resizeStackWindow, scrollStripToWindow, stripsEqual, syncStrip, widthPresetValue, type LayoutMode, type SlidingStrip,
} from "./policy/slidingTiles.js";
import {
  defaultZoneForLayer, dockRevealProgress, dockedGroups, dockLayerLabel, hitTestDockZone, normalizeDockZones,
  resolveZoneBox, shouldTearOff, type DockLayer,
} from "./policy/dockZones.js";
import { DockDropOverlay, DockZoneHeader, type DockDragState } from "./shell/DockOverlay.js";
import { WindowMenu } from "./shell/WindowMenu.js";
import { Switchboard, useVisits, type Trigger } from "./shell/Switchboard.js";

const slide = !theme.reduceMotion && theme.slideMs ? tween(theme.slideMs/1000, [0.22, 1, 0.36, 1]) : instant;
console.info(`[desktop] policy: ${baseline ? "baseline" : "personal"}`);
const wallpaper = process.env.DESKTOP_WALLPAPER;
const hasWallpaper = wallpaper && existsSync(wallpaper);
export default function Desktop() {
  return <Session>{(lock,busy) => <Shell lock={lock} busy={busy} />}</Session>;
}

function Shell({lock,busy}: {lock:()=>void;busy:boolean}) {
  const all = useOutputs();
  const outputs = all.filter(output => output.enabled);
  const [displays, setDisplays] = usePersistentState<SavedDisplays>("desktop.displays", {});
  const [primaryName, setPrimaryName] = usePersistentState("desktop.primary", "");
  const primary = outputs.find(output => output.name === primaryName) ?? outputs[0] ?? all[0];
  const [identify, setIdentify] = useState(0);
  const edgeHold = useRef<{side: -1 | 1; id: number} | null>(null);
  const edgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const edgeSwitched = useRef(false);
  const [edgeHint, setEdgeHint] = useState<{
    output: string;
    side: -1 | 1;
    targetIndex: number;
    isNew: boolean;
    startedAt: number;
  } | null>(null);
  const windows = useWindows();
  const shares = useShares();
  const tray = useIndicators();
  const sharingPrompt = busy || shares.some(share=>share.source===null);
  // Resizes, titles and output work-area updates should not reset placement.
  const membership = JSON.stringify(windows.map(w => [w.id, w.parent]));
  const topology = JSON.stringify(outputs.map(o => o.name));
  const connected = JSON.stringify(all.map(o => o.name));
  const instance = useCompositorInstance();
  const focused = useFocusedWindow();
  const [state, dispatch] = usePersistentReducer("desktop.v1", reduce, initial);
  const [slidingStrips, setSlidingStrips] = usePersistentState<Record<string, SlidingStrip>>("desktop.sliding.v1", {});
  const [layoutToast, setLayoutToast] = useState<{ text: string; output?: string; until: number } | null>(null);
  const layoutToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const panOverride = useRef<{ key: string; focusedId: number | null } | null>(null);
  const pendingFocus = useRef<{ id: number; prevFocused: number | null; until: number } | null>(null);
  const prevFocusedRoot = useRef<number | null>(null);
  const [popup, open] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState<{ output: string; section?: string } | null>(null);
  const [utility, setUtility] = usePersistentState<{kind: "settings" | "displays"; output: string; instance: string} | null>("desktop.utility", null);
  const activeUtility = utility && instance !== null && utility.instance === instance ? utility : null;
  const [chromeOutput, setChromeOutput] = useState("");
  const [pointerOutput, setPointerOutput] = useState("");
  const [view, setViewState] = useState<View>("desktop");
  const [viewOutputName, setViewOutputName] = useState<string | null>(null);
  function setView(next: View, preferredOutput?: string) {
    if (next === "desktop") {
      setViewOutputName(null);
    } else if (view === "desktop") {
      const chosen =
        preferredOutput ??
        outputs.find(o => o.name === pointerOutput)?.name ??
        outputs.find(o => o.name === (focused !== null && state.owner[focused] === state.active ? state.monitor?.[focused] : undefined))?.name ??
        primary?.name ??
        null;
      setViewOutputName(chosen);
    }
    setViewState(next);
  }
  const superTap = useRef(false);
  useInput(() => { superTap.current = false; });
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [preview, setPreview] = useState<{
    output: string;
    box: Rectangle;
    label: string;
  } | null>(null);
  const [drag, setDrag] = useState<{id:number; source:string; box:Rectangle} | null>(null);
  const [resizingId, setResizingId] = useState<number | null>(null);
  const [showDesktopByOutput, setShowDesktopByOutput] = useState<Record<string, boolean>>({});
  const [ontopHiddenByOutput, setOntopHiddenByOutput] = useState<Record<string, boolean>>({});
  const isShowDesktop = (outputName: string) => !!showDesktopByOutput[outputName];
  const isOntopHidden = (outputName: string) => !!ontopHiddenByOutput[outputName];
  function clearShowDesktop(outputName?: string) {
    if (!outputName) return;
    setShowDesktopByOutput(prev => (prev[outputName] ? { ...prev, [outputName]: false } : prev));
  }
  function clearOntopHidden(outputName?: string) {
    if (!outputName) return;
    setOntopHiddenByOutput(prev => (prev[outputName] ? { ...prev, [outputName]: false } : prev));
  }
  const [windowMenu, setWindowMenu] = useState<{ id: number; output: string; x: number; y: number } | null>(null);
  const [dockDrag, setDockDrag] = useState<DockDragState | null>(null);
  const [dockHeaderSnap, setDockHeaderSnap] = useState<Record<string, number>>({});
  const dockDragRef = useRef<DockDragState | null>(null);
  dockDragRef.current = dockDrag;
  const dockDragOrigin = useRef<{
    windowId: number;
    sourceOutput: string;
    x: number;
    y: number;
    fromHeader: boolean;
    zoneKey?: string;
    sourceZoneId?: string;
  } | null>(null);
  const superRightDown = useRef<{ window: number; output: string; x: number; y: number } | null>(null);
  const dockZones = useMemo(() => normalizeDockZones(tilingSettings.dockZones), []);
  const history = useVisits(windows.find(w => w.id === focused)?.appId);
  const swipe = useRef({ x: 0, y: 0 });
  const [progress, setProgress] = useState<number | null>(null);
  useLayoutEffect(() => {
    open(null);
    if (!dockDragRef.current && !dockDragOrigin.current) setWindowMenu(null);
  }, [view, trigger, state.active, focused, membership]);
  useLayoutEffect(() => {
    if (sharingPrompt) { open(null); setWindowMenu(null); setDockDrag(null); dockDragOrigin.current = null; setView("desktop"); setTrigger(null); setHelpOpen(null); }
  }, [sharingPrompt]);

  const prevEnabledOutputs = useRef<string[]>([]);
  const graceOutputsRef = useRef<Set<string>>(new Set());
  const graceTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const [graceRevision, setGraceRevision] = useState(0);
  const OUTPUT_DISCONNECT_GRACE_MS = 2000;

  useLayoutEffect(() => {
    const enabledNames = outputs.map(o => o.name);
    const enabledSet = new Set(enabledNames);
    const allSet = new Set(all.map(o => o.name));

    // Clear grace for any output that reconnected or is still present (manually disabled in Displays).
    for (const name of [...graceOutputsRef.current]) {
      if (enabledSet.has(name) || allSet.has(name)) {
        graceOutputsRef.current.delete(name);
        const timer = graceTimersRef.current.get(name);
        if (timer) {
          clearTimeout(timer);
          graceTimersRef.current.delete(name);
        }
      }
    }

    // Hold physically disconnected outputs briefly so monitor power-off/standby/HDMI bounces
    // do not dump tiled windows or dock areas onto another monitor.
    for (const prev of prevEnabledOutputs.current) {
      if (!enabledSet.has(prev) && !allSet.has(prev) && !graceOutputsRef.current.has(prev)) {
        graceOutputsRef.current.add(prev);
        const timer = setTimeout(() => {
          graceTimersRef.current.delete(prev);
          if (graceOutputsRef.current.delete(prev)) {
            setGraceRevision(n => n + 1);
          }
        }, OUTPUT_DISCONNECT_GRACE_MS);
        graceTimersRef.current.set(prev, timer);
      }
    }
    prevEnabledOutputs.current = enabledNames;

    if (instance !== null) dispatch({
      type: "sync",
      instance,
      ids: windows.map(w => w.id),
      outputs: enabledNames,
      graceOutputs: [...graceOutputsRef.current],
      parents: Object.fromEntries(windows.filter(w => w.parent !== null).map(w => [w.id, w.parent!])),
    });
  }, [instance, membership, topology, connected, graceRevision]);

  useLayoutEffect(() => {
    if (focused !== null) {
      const rootId = state.root[focused] ?? focused;
      if (state.docked?.[rootId]) {
        dispatch({ type: "dockActivate", id: rootId });
      } else if (state.owner[focused] === state.active) {
        clearShowDesktop(state.monitor?.[focused]);
        dispatch({ type: "raise", id: focused });
      }
    }
  }, [focused, state.owner, state.active]);

  // Take GNOME's saved monitor layout once, then keep this desktop's own.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !standalone || Object.keys(displays).length) return;
    seeded.current = true;
    void readFile(join(homedir(), ".config/monitors.xml"), "utf8").then(xml => {
      const layout = fromMonitorsXml(xml, all.map(output => output.name));
      if (!Object.keys(layout.displays).length) return;
      setDisplays(layout.displays);
      if (layout.primary) setPrimaryName(layout.primary);
    }).catch(() => {});
  }, [all, displays, setDisplays, setPrimaryName]);

  const applied = useRef("");
  const appliedTopology = useRef("");
  useEffect(() => {
    if (!hasFeature("output-config")) return;
    // A reconnect is new hardware, even when the saved config is byte-identical:
    // the compositor auto-places the output before this effect runs.
    if (appliedTopology.current !== connected) {
      appliedTopology.current = connected;
      applied.current = "";
    }
    if (!differs(all, displays)) return;
    const configs = configsFor(all, displays);
    const key = JSON.stringify(configs);
    if (!configs.length || key === applied.current) return;
    applied.current = key;
    const ok = configureOutputs(configs);
    console.info(`[displays] ${ok ? "applied" : "rejected"} ${configs.map(config =>
      `${config.output} ${config.x},${config.y}${config.enabled === false ? " off" : ` ${config.scale}x`}`).join("; ")}`);
  }, [all, displays, connected]);

  // Persisted boxes are local to their monitor. Only a live grab spans the layout.
  useLayoutEffect(() => {
    setDrag(null);
    setResizingId(null);
    setPreview(null);
    clearEdgeHold();
    setDockDrag(null);
    setWindowMenu(null);
    dockDragOrigin.current = null;
  }, [topology, view, sharingPrompt, state.active, trigger]);
  useLayoutEffect(() => {
    setDrag(null);
    setResizingId(null);
    setPreview(null);
    clearEdgeHold();
  }, [membership]);

  useEffect(() => {
    if (!identify) return;
    const timer = setTimeout(() => setIdentify(0), 3000);
    return () => clearTimeout(timer);
  }, [identify]);

  useEffect(() => () => {
    if (edgeTimer.current) clearTimeout(edgeTimer.current);
    if (layoutToastTimer.current) clearTimeout(layoutToastTimer.current);
    for (const timer of graceTimersRef.current.values()) clearTimeout(timer);
    graceTimersRef.current.clear();
  }, []);

  function flashLayoutHud(text: string, outputName?: string) {
    if (layoutToastTimer.current) clearTimeout(layoutToastTimer.current);
    const until = Date.now() + 1200;
    setLayoutToast({ text, output: outputName, until });
    layoutToastTimer.current = setTimeout(() => setLayoutToast(null), 1200);
  }

  // A headless run can save what the desktop looks like, for design checks.
  useEffect(() => {
    const directory = process.env.DESKTOP_SHOT;
    if (!directory) return;
    const timer = setTimeout(async () => {
      for (const output of outputs) {
        const png = await encodePng(await screenshot({output: output.name}));
        await writeFile(join(directory, `${output.name}.png`), png);
        console.info(`[shot] ${join(directory, `${output.name}.png`)}`);
      }
    }, Number(process.env.DESKTOP_SHOT_MS || 1500));
    return () => clearTimeout(timer);
  }, [outputs.length]);


  async function captureScreen() {
    const target = outputs.find(o => o.name === pointerOutput) ?? primary;
    if (!target) return;
    try {
      const png = await encodePng(await screenshot({output: target.name}));
      const directory = join(process.env.XDG_PICTURES_DIR || join(homedir(), "Pictures"), "Screenshots");
      await mkdir(directory, {recursive: true});
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const file = join(directory, `Smoothium-${stamp}.png`);
      await writeFile(file, png, {mode:0o600});
      await copyData("image/png", png);
      notify({title: "Screenshot saved", body: file}, {always: true});
      console.info(`[screenshot] ${file}`);
    } catch (error) {
      notify({title: "Screenshot failed", body: String(error)}, {always: true});
    }
  }

  async function captureWindow(id: number) {
    try {
      const png = await encodePng(await screenshot({ window: id }));
      const directory = join(process.env.XDG_PICTURES_DIR || join(homedir(), "Pictures"), "Screenshots");
      await mkdir(directory, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const file = join(directory, `Smoothium-Window-${stamp}.png`);
      await writeFile(file, png, { mode: 0o600 });
      await copyData("image/png", png);
      notify({ title: "Window screenshot saved", body: file }, { always: true });
      console.info(`[screenshot:window] ${file}`);
    } catch (error) {
      notify({ title: "Window screenshot failed", body: String(error) }, { always: true });
    }
  }

  function changeDisplay(name: string, update: Partial<SavedDisplay>) {
    setDisplays(old => {
      const output = all.find(item => item.name === name);
      const base: SavedDisplay = old[name] ?? (output
        ? {x: output.x, y: output.y, enabled: output.enabled, scale: output.scale, mode: {...output.currentMode}}
        : {x: 0, y: 0, enabled: true, scale: 1});
      return {...old, [name]: {...base, ...update}};
    });
  }

  const current =
    focused !== null &&
    (state.owner[focused] === state.active || !!state.docked?.[state.root[focused] ?? focused])
      ? focused
      : null;
  const currentRoot = current !== null ? (state.root[current] ?? current) : null;
  const index = state.order.indexOf(state.active);
  const monitor = current === null ? undefined : state.monitor?.[current];
  const activeOutput = outputs.find(o => o.name === monitor) ?? primary;

  const defaultLayoutMode: LayoutMode = tilingSettings.mode ?? (baseline ? "floating" : tiling.auto ? "columns" : "floating");
  const defaultColumnWidth = widthPresetValue(tilingSettings.defaultWidth);
  const pointerTarget = outputs.find(o => o.name === pointerOutput) ?? activeOutput;
  const activeLayoutMode = activeOutput
    ? effectiveWorkspaceLayoutMode(state, state.active, activeOutput.name, defaultLayoutMode).mode
    : defaultLayoutMode;
  const pointerLayoutMode = pointerTarget
    ? effectiveWorkspaceLayoutMode(state, state.active, pointerTarget.name, defaultLayoutMode).mode
    : activeLayoutMode;
  const stripKey = (workspace: number, outputName: string) => `${workspace}:${outputName}`;

  function effectiveFocusedId(): number | null {
    const pending = pendingFocus.current;
    if (
      pending &&
      focused === pending.prevFocused &&
      Date.now() < pending.until &&
      state.owner[pending.id] !== undefined
    ) {
      return pending.id;
    }
    return focused;
  }

  function slidingMembers(workspace: number, outputName: string): number[] {
    return windows
      .filter(w =>
        state.owner[w.id] === workspace &&
        state.monitor[w.id] === outputName &&
        state.root[w.id] === w.id &&
        !state.docked?.[w.id] &&
        !state.boxes[w.id] &&
        !state.modes[w.id]?.fullscreen &&
        !state.modes[w.id]?.maximized &&
        !isAuxiliaryClient(w),
      )
      .map(w => w.id);
  }

  function revealSlidingWindow(
    id: number | null | undefined,
    overrides?: { workspace?: number; output?: string; clearPan?: boolean },
  ) {
    if (id === null || id === undefined) return;
    const rootId = state.root[id] ?? id;
    if (state.docked?.[rootId]) return;
    const ws = overrides?.workspace ?? state.owner[rootId];
    const outName = overrides?.output ?? state.monitor?.[rootId];
    if (!ws || !outName) return;
    const out = outputs.find(o => o.name === outName);
    if (!out) return;
    const { mode: wsMode, sourceOutput } = effectiveWorkspaceLayoutMode(state, ws, out.name, defaultLayoutMode);
    if (wsMode !== "sliding") return;
    const members = slidingMembers(ws, out.name);
    if (!members.includes(rootId)) return;
    const key = stripKey(ws, out.name);
    const outerGap = tilingSettings.outerGap ?? tiling.outerGap;
    const innerGap = tilingSettings.innerGap ?? tiling.innerGap;
    const centerActive = !!tilingSettings.centerActive;
    if (overrides?.clearPan !== false && panOverride.current?.key === key) {
      panOverride.current = null;
    }
    setSlidingStrips(old => {
      const baseStrip = old[key] ?? (sourceOutput !== out.name ? old[stripKey(ws, sourceOutput)] : undefined);
      // A brand-new window has no column yet: anchor it after the previously
      // focused window instead of appending it at the end of the strip.
      const insertAfter = baseStrip && findWindowColumn(baseStrip, rootId) ? rootId : prevFocusedRoot.current;
      const synced = syncStrip(baseStrip, members, rootId, defaultColumnWidth, insertAfter);
      const scrolled = scrollStripToWindow(synced, rootId, out.workArea, outerGap, innerGap, centerActive);
      if (stripsEqual(old[key], scrolled)) return old;
      return { ...old, [key]: scrolled };
    });
  }

  function focusWindow(
    id: number | null,
    overrides?: { workspace?: number; output?: string },
  ) {
    if (id !== null) {
      panOverride.current = null;
      pendingFocus.current = id !== focused ? { id, prevFocused: focused, until: Date.now() + 500 } : null;
      revealSlidingWindow(id, overrides);
    } else {
      pendingFocus.current = null;
    }
    focus(id);
  }

  useLayoutEffect(() => {
    if (pendingFocus.current) {
      if (focused === pendingFocus.current.id || focused !== pendingFocus.current.prevFocused) {
        pendingFocus.current = null;
      }
    }
    if (focused === null) {
      if (panOverride.current && panOverride.current.focusedId !== null) {
        panOverride.current = null;
      }
      return;
    }
    const rootId = state.root[focused] ?? focused;
    const ws = state.owner[rootId];
    const outName = state.monitor?.[rootId];
    const key = ws && outName ? stripKey(ws, outName) : null;
    if (panOverride.current && (panOverride.current.key !== key || panOverride.current.focusedId !== rootId)) {
      panOverride.current = null;
    }
    if (!panOverride.current || panOverride.current.key !== key || panOverride.current.focusedId !== rootId) {
      revealSlidingWindow(focused, { clearPan: false });
    }
    prevFocusedRoot.current = rootId;
  }, [focused, state.owner, state.monitor, state.active, state.workspaceModes, topology]);

  function switchBy(delta: number, moving = false) {
    const target = state.order[index + delta];
    if (!delta || !target || (moving && current === null)) return;
    clearShowDesktop(pointerTarget?.name ?? activeOutput?.name);
    dispatch({ type: "switch", delta, move: moving ? current! : undefined });
    const nextFocus = moving
      ? current
      : state.stack.findLast(id => state.owner[id] === target && !state.docked?.[state.root[id] ?? id]) ?? null;
    focusWindow(nextFocus, moving ? undefined : { workspace: target });
  }

  function resolvedStrip(workspace: number, outputName: string, area: Rectangle, sourceOutput?: string) {
    const key = stripKey(workspace, outputName);
    const resolvedSource = sourceOutput ?? effectiveWorkspaceLayoutMode(state, workspace, outputName, defaultLayoutMode).sourceOutput;
    const members = slidingMembers(workspace, outputName);
    const activeFocusId = effectiveFocusedId();
    const activeFocusRoot = activeFocusId !== null ? (state.root[activeFocusId] ?? activeFocusId) : null;
    const focusHere = activeFocusRoot !== null && members.includes(activeFocusRoot) ? activeFocusRoot : null;
    const baseStrip = slidingStrips[key] ?? (resolvedSource !== outputName ? slidingStrips[stripKey(workspace, resolvedSource)] : undefined);
    const insertAfter = focusHere !== null && baseStrip && findWindowColumn(baseStrip, focusHere)
      ? focusHere : prevFocusedRoot.current;
    const synced = syncStrip(baseStrip, members, focusHere, defaultColumnWidth, insertAfter);
    const panningHere = panOverride.current?.key === key && panOverride.current.focusedId === activeFocusRoot;
    const laid = layoutStrip(
      synced,
      area,
      tilingSettings.outerGap ?? tiling.outerGap,
      tilingSettings.innerGap ?? tiling.innerGap,
      panningHere ? null : focusHere,
      !!tilingSettings.centerActive,
    );
    return { key, members, synced, laid };
  }

  function mutateActiveStrip(
    transform: (strip: SlidingStrip, area: Rectangle, outerGap: number, innerGap: number) => SlidingStrip,
    keepPan = false,
    out = activeOutput,
  ) {
    if (!out) return;
    const key = stripKey(state.active, out.name);
    const { sourceOutput } = effectiveWorkspaceLayoutMode(state, state.active, out.name, defaultLayoutMode);
    const members = slidingMembers(state.active, out.name);
    const focusHere = currentRoot !== null && members.includes(currentRoot) ? currentRoot : null;
    const outerGap = tilingSettings.outerGap ?? tiling.outerGap;
    const innerGap = tilingSettings.innerGap ?? tiling.innerGap;
    const centerActive = !!tilingSettings.centerActive;
    if (keepPan) panOverride.current = { key, focusedId: currentRoot };
    else panOverride.current = null;
    setSlidingStrips(old => {
      const baseStrip = old[key] ?? (sourceOutput !== out.name ? old[stripKey(state.active, sourceOutput)] : undefined);
      const synced = syncStrip(baseStrip, members, focusHere, defaultColumnWidth);
      const updated = transform(synced, out.workArea, outerGap, innerGap);
      const next = keepPan
        ? updated
        : scrollStripToWindow(updated, focusHere, out.workArea, outerGap, innerGap, centerActive);
      if (stripsEqual(old[key], next)) return old;
      return { ...old, [key]: next };
    });
  }

  const switchWheel = useRef(wheelState());
  function wheelSwitch(event: StageWheelEvent) {
    for (const direction of wheelDirections(switchWheel.current, event, performance.now()))
      switchBy(direction);
  }

  const slidingWheelState = useRef(wheelState());
  function wheelSlide(event: StageWheelEvent) {
    if (pointerLayoutMode !== "sliding" || !pointerTarget) return;
    const key = stripKey(state.active, pointerTarget.name);
    const alreadyPanning = panOverride.current?.key === key && panOverride.current.focusedId === currentRoot;
    let seedCamera: number | undefined = alreadyPanning
      ? undefined
      : resolvedStrip(state.active, pointerTarget.name, pointerTarget.workArea).laid.camera;
    for (const direction of wheelDirections(slidingWheelState.current, event, performance.now(), 40)) {
      const initialCamera = seedCamera;
      seedCamera = undefined;
      mutateActiveStrip((strip, area, outerGap, innerGap) => {
        const seeded = initialCamera !== undefined ? { ...strip, camera: initialCamera } : strip;
        return panStripCamera(seeded, area, outerGap, innerGap, direction * Math.round(area.width * 0.22));
      }, true, pointerTarget);
    }
  }

  function setWorkspaceLayout(mode: LayoutMode, target = pointerTarget) {
    if (!target) return;
    panOverride.current = null;
    const ws = state.active;
    const prevMode = effectiveWorkspaceLayoutMode(state, ws, target.name, defaultLayoutMode).mode;
    const tileIds = windows
      .filter(w =>
        state.owner[w.id] === ws &&
        state.monitor[w.id] === target.name &&
        state.root[w.id] === w.id &&
        !isAuxiliaryClient(w),
      )
      .map(w => w.id);
    const tileSet = new Set(tileIds);
    let floatingBoxes: Record<number, Rectangle> | undefined;
    let fallbackBoxes: Record<number, Rectangle> | undefined;
    if (mode !== "floating" && prevMode === "floating") {
      floatingBoxes = {};
      const placements = arrange(state, windows, target.workArea, target.name, ws, false);
      for (const id of tileIds) {
        if (placements[id] && !state.modes[id]?.maximized) floatingBoxes[id] = placements[id].box;
      }
    } else if (mode === "floating") {
      fallbackBoxes = {};
      const area = target.workArea;
      let idx = 0;
      for (const w of windows) {
        if (!tileSet.has(w.id)) continue;
        if (state.boxes[w.id] || state.floatingBackup?.[w.id]?.box || state.modes[w.id]?.maximized) continue;
        let width = Math.min(Math.max(480, Math.round(area.width * 0.65)), Math.max(320, area.width - 64));
        let height = Math.min(Math.max(360, Math.round(area.height * 0.72)), Math.max(240, area.height - 64));
        if (w.maxWidth && w.maxWidth > 0) width = Math.min(width, w.maxWidth);
        if (w.maxHeight && w.maxHeight > 0) height = Math.min(height, w.maxHeight);
        if (w.minWidth && w.minWidth > 0) width = Math.max(width, w.minWidth);
        if (w.minHeight && w.minHeight > 0) height = Math.max(height, w.minHeight);
        const shift = 28 * (idx++ % 6);
        const x = Math.round(area.x + (area.width - width) / 2) + shift;
        const y = Math.round(area.y + (area.height - height) / 2) + shift;
        fallbackBoxes[w.id] = fit({ x, y, width, height }, area);
      }
    }
    dispatch({
      type: "workspaceMode",
      workspace: ws,
      output: target.name,
      mode,
      prevMode,
      tileIds,
      floatingBoxes,
      fallbackBoxes,
    });
    const hudSuffix = outputs.length > 1 ? `${target.name} · WS ${index + 1}` : `WS ${index + 1}`;
    flashLayoutHud(`${layoutModeLabel(mode)} · ${hudSuffix}`, target.name);
  }

  function cycleWorkspaceLayout() {
    if (!pointerTarget) return;
    setWorkspaceLayout(nextLayoutMode(pointerLayoutMode), pointerTarget);
  }

  function handleCycleColumnWidth() {
    if (activeLayoutMode !== "sliding" || currentRoot === null) return;
    let pct = 50;
    mutateActiveStrip(strip => {
      const next = cycleColumnWidth(strip, currentRoot);
      pct = Math.round(next.width * 100);
      return next.strip;
    });
    flashLayoutHud(`Column width · ${pct}%`);
  }

  function handleHorizontalFocus(delta: -1 | 1) {
    if (activeLayoutMode === "sliding") {
      const out = activeOutput;
      if (!out) return;
      const { synced } = resolvedStrip(state.active, out.name, out.workArea);
      const targetId = focusAdjacentColumn(synced, currentRoot, delta);
      if (targetId !== null) {
        focusWindow(targetId, { workspace: state.active, output: out.name });
      }
      return;
    }
    if (current === null || !activeOutput) return;
    const area = activeOutput.workArea;
    if (activeLayoutMode === "floating") {
      const half = tiles(area, 0, 0.5)[delta < 0 ? 0 : 1];
      if (half) dispatch({ type: "place", id: current, box: half });
    } else {
      dispatch({ type: "snap", id: current, side: delta < 0 ? 0 : 1 });
    }
  }

  function handleVerticalColumnFocus(delta: -1 | 1): boolean {
    if (activeLayoutMode !== "sliding" || !activeOutput) return false;
    const { synced } = resolvedStrip(state.active, activeOutput.name, activeOutput.workArea);
    const targetId = focusInColumn(synced, currentRoot, delta);
    if (targetId === null) return false;
    focusWindow(targetId, { workspace: state.active, output: activeOutput.name });
    return true;
  }

  function handleToggleTile() {
    if (current === null || !activeOutput) return;
    if (activeLayoutMode === "sliding") {
      if (state.boxes[current] || state.modes[current]?.maximized) {
        dispatch({ type: "tile", id: current });
        flashLayoutHud("Tiled in strip");
      } else {
        const { laid } = resolvedStrip(state.active, activeOutput.name, activeOutput.workArea);
        const box = laid.screenBoxes[current];
        if (box) {
          dispatch({ type: "place", id: current, box });
          flashLayoutHud("Floating");
        }
      }
      return;
    }
    dispatch({ type: "tile", id: current });
  }

  function dockWindowTo(id: number, layer: DockLayer, zoneId?: string, outputName?: string) {
    const rootId = state.root[id] ?? id;
    if (!state.owner[rootId]) return;
    const targetOut =
      outputs.find(o => o.name === (outputName ?? state.monitor[rootId] ?? pointerTarget?.name)) ??
      activeOutput;
    if (!targetOut) return;
    const zone =
      (zoneId ? dockZones.find(z => z.id === zoneId) : undefined) ??
      defaultZoneForLayer(dockZones, targetOut.name, layer);
    let floatingBox: Rectangle | undefined;
    if (!state.boxes[rootId] && !state.floatingBackup?.[rootId]?.box && !state.modes[rootId]?.maximized) {
      const ws = state.owner[rootId];
      const placements = arrange(state, windows, targetOut.workArea, targetOut.name, ws, false);
      floatingBox = placements[rootId]?.box;
    }
    dispatch({
      type: "dock",
      id: rootId,
      zoneId: zone.id,
      layer: zone.layer,
      output: targetOut.name,
      floatingBox,
    });
    if (zone.layer === "ontop") clearOntopHidden(targetOut.name);
    focus(rootId);
    flashLayoutHud(`Docked · ${zone.label} (${dockLayerLabel(zone.layer)})`, targetOut.name);
  }

  function undockWindowById(id: number, box?: Rectangle, outputName?: string) {
    const rootId = state.root[id] ?? id;
    if (!state.docked?.[rootId]) return;
    const targetOut = outputName ?? state.docked[rootId]!.output;
    clearShowDesktop(targetOut);
    dispatch({
      type: "undock",
      id: rootId,
      workspace: state.active,
      output: targetOut,
      box,
      defaultLayoutMode,
    });
    focus(rootId);
    flashLayoutHud(`Undocked · WS ${index + 1}`, targetOut);
  }

  function toggleDockForWindow(id: number | null, layer: DockLayer) {
    if (id === null) return;
    const rootId = state.root[id] ?? id;
    const existing = state.docked?.[rootId];
    if (existing) {
      if (existing.layer === layer) undockWindowById(rootId);
      else dockWindowTo(rootId, layer, undefined, existing.output);
    } else {
      dockWindowTo(rootId, layer);
    }
  }

  function toggleShowDesktopMode() {
    setWindowMenu(null);
    const target = pointerTarget ?? activeOutput;
    if (!target) return;
    const outName = target.name;
    setShowDesktopByOutput(prev => {
      const next = !prev[outName];
      const suffix = outputs.length > 1 ? ` · ${outName}` : "";
      flashLayoutHud(`${next ? "Show Desktop" : "Workspaces Restored"}${suffix}`, outName);
      return { ...prev, [outName]: next };
    });
  }

  function toggleOnTopDocksMode() {
    setWindowMenu(null);
    const target = pointerTarget ?? activeOutput;
    if (!target) return;
    const outName = target.name;
    setOntopHiddenByOutput(prev => {
      const next = !prev[outName];
      const suffix = outputs.length > 1 ? ` · ${outName}` : "";
      flashLayoutHud(`${next ? "On-Top Docks Hidden" : "On-Top Docks Shown"}${suffix}`, outName);
      return { ...prev, [outName]: next };
    });
  }

  function resolveDockHover(globalX: number, globalY: number) {
    const out = outputs.find(
      o => globalX >= o.x && globalX <= o.x + o.width && globalY >= o.y && globalY <= o.y + o.height,
    );
    if (!out) return null;
    const hit = hitTestDockZone(dockZones, out.workArea, out.name, globalX - out.x, globalY - out.y);
    return hit ? { output: out.name, zone: hit.zone } : null;
  }

  function cancelDockDrag() {
    const origin = dockDragOrigin.current;
    dockDragOrigin.current = null;
    if (origin?.zoneKey) {
      setDockHeaderSnap(prev => ({ ...prev, [origin.zoneKey!]: ((prev[origin.zoneKey!] ?? 0) + 1) % 2 }));
    }
    setDockDrag(null);
    setWindowMenu(null);
  }

  function startDockDrag(
    windowId: number,
    sourceOutput: string,
    globalX: number,
    globalY: number,
    fromHeader: boolean,
    zoneKey?: string,
    sourceZoneId?: string,
  ) {
    // Wait until the pointer crosses the drag deadzone before revealing DockDropOverlay,
    // so clicking stacked tabs on a dock header never flashes other dock zones.
    dockDragOrigin.current = {
      windowId,
      sourceOutput,
      x: globalX,
      y: globalY,
      fromHeader,
      zoneKey,
      sourceZoneId,
    };
    setDockDrag(null);
  }

  function updateDockDrag(globalX: number, globalY: number) {
    const origin = dockDragOrigin.current;
    if (!origin) return;
    const dist = Math.hypot(globalX - origin.x, globalY - origin.y);
    const baseReveal = dockRevealProgress(dist, origin.fromHeader);
    if (baseReveal <= 0) {
      if (dockDragRef.current) setDockDrag(null);
      return;
    }
    const hovered = resolveDockHover(globalX, globalY);
    const hoveringOther =
      !!hovered &&
      !(hovered.output === origin.sourceOutput && hovered.zone.id === origin.sourceZoneId);
    const reveal = hoveringOther ? Math.max(baseReveal, 0.85) : baseReveal;
    setDockDrag({
      windowId: origin.windowId,
      sourceOutput: origin.sourceOutput,
      sourceZoneId: origin.sourceZoneId,
      reveal,
      globalX,
      globalY,
      hovered,
    });
  }

  function endDockDrag(windowId: number, globalX: number, globalY: number) {
    const origin = dockDragOrigin.current;
    dockDragOrigin.current = null;
    if (origin?.zoneKey) {
      setDockHeaderSnap(prev => ({ ...prev, [origin.zoneKey!]: ((prev[origin.zoneKey!] ?? 0) + 1) % 2 }));
    }
    setDockDrag(null);
    if (!origin) {
      setWindowMenu(null);
      return;
    }
    const dist = Math.hypot(globalX - origin.x, globalY - origin.y);
    const reveal = dockRevealProgress(dist, origin.fromHeader);
    // Short tap / jitter inside deadzone: keep current state without flashing or undocking.
    if (reveal <= 0) {
      if (!origin.fromHeader) setWindowMenu(null);
      return;
    }
    setWindowMenu(null);
    const hovered = resolveDockHover(globalX, globalY);
    if (hovered) {
      const sameZone =
        hovered.output === origin.sourceOutput && hovered.zone.id === origin.sourceZoneId;
      if (!sameZone) {
        dockWindowTo(windowId, hovered.zone.layer, hovered.zone.id, hovered.output);
      }
      return;
    }
    if (origin.fromHeader && shouldTearOff(globalX - origin.x, globalY - origin.y)) {
      const dropOut =
        outputs.find(o => globalX >= o.x && globalX <= o.x + o.width && globalY >= o.y && globalY <= o.y + o.height) ??
        activeOutput;
      if (dropOut) {
        const backup = state.floatingBackup?.[windowId]?.box;
        const w = backup?.width ?? Math.round(dropOut.workArea.width * 0.55);
        const h = backup?.height ?? Math.round(dropOut.workArea.height * 0.65);
        const box = fit(
          { x: globalX - dropOut.x - Math.round(w / 2), y: globalY - dropOut.y - 24, width: w, height: h },
          dropOut.workArea,
        );
        undockWindowById(windowId, box, dropOut.name);
      }
    }
  }

  function finish(id?: number) {
    setView("desktop");
    setTrigger(null);
    setWindowMenu(null);
    if (id === undefined || !state.owner[id]) return;
    const rootId = state.root[id] ?? id;
    if (state.docked?.[rootId]) {
      dispatch({ type: "dockActivate", id: rootId });
      if (state.docked[rootId]!.layer === "ontop") clearOntopHidden(state.docked[rootId]!.output);
      pendingFocus.current = id !== focused ? { id, prevFocused: focused, until: Date.now() + 500 } : null;
      focus(id);
      return;
    }
    clearShowDesktop(state.monitor?.[rootId]);
    dispatch({type:"switch", delta:state.order.indexOf(state.owner[id])-index});
    focusWindow(id);
  }

  function sendToMonitor(direction: number) {
    if (current === null) return;
    const candidates = outputs.filter(o => (o.x - activeOutput.x) * direction > 0);
    const target = candidates.sort((a, b) => direction * (a.x - b.x))[0];
    if (target) dispatch({ type: "monitor", id: current, output: target.name });
  }

  function toggle(mode: "fullscreen" | "maximized", value?: boolean) {
    if (current !== null) dispatch({type:"mode", id:current, mode, value:value ?? !state.modes[current]?.[mode]});
  }

  function clearEdgeHold() {
    if (edgeTimer.current) clearTimeout(edgeTimer.current);
    edgeTimer.current = null;
    edgeHold.current = null;
    setEdgeHint(null);
  }

  const EDGE_HOLD_MS = 1500;

  /** Holding a dragged window in a screen-edge band moves it to that workspace. */
  function armEdgeHold(side: -1 | 0 | 1, id: number, output: string) {
    if (!side) {
      if (edgeHold.current) clearEdgeHold();
      return;
    }
    const targetIdx = index + side;
    const targetWs = state.order[targetIdx];
    if (edgeSwitched.current || !targetWs) return;
    if (edgeHold.current?.side === side && edgeHold.current.id === id) return;
    if (edgeTimer.current) clearTimeout(edgeTimer.current);
    const isNew =
      targetIdx === state.order.length - 1 &&
      !Object.values(state.owner).includes(targetWs);
    edgeHold.current = { side, id };
    setEdgeHint({ output, side, targetIndex: targetIdx, isNew, startedAt: Date.now() });
    edgeTimer.current = setTimeout(() => {
      edgeTimer.current = null;
      edgeHold.current = null;
      edgeSwitched.current = true;
      setEdgeHint(null);
      dispatch({ type: "switch", delta: side, move: id });
      focus(id);
      flashLayoutHud(`Moved to Workspace ${targetIdx + 1}`, output);
    }, EDGE_HOLD_MS);
  }

  if (!primary || instance !== state.instance || !state.modes) return null;
  const popupOutput = outputs.find(o => o.name === chromeOutput) ?? activeOutput;
  const utilityOutput = activeUtility ? (outputs.find(o => o.name === activeUtility.output) ?? primary) : null;
  const overviewOutput = outputs.find(o => o.name === pointerOutput) ?? activeOutput;
  const pinnedViewOutput =
    (view !== "desktop" && viewOutputName ? outputs.find(o => o.name === viewOutputName) : null) ??
    overviewOutput;
  const servicesOutput = overviewOutput ?? primary;
  const servicesFront = state.stack.findLast(id => state.owner[id] === state.active &&
    state.monitor[id] === servicesOutput.name);
  const servicesFullscreen = servicesFront !== undefined && state.modes[state.root[servicesFront]]?.fullscreen;
  function openOn(output: string, name: string | null) {
    if (name === "settings" || name === "displays") {
      open(null);
      if (instance !== null) setUtility({kind: name, output, instance});
      return;
    }
    if (name) setChromeOutput(output);
    open(name);
  }
  const pluginTarget = outputs.find(o=>o.name===pointerOutput) ?? primary;
  const pluginWorkspaces = {
    active:state.active,order:state.order,stack:state.stack,instance,standalone,activate:finish,
    visit:(id:number)=>{if(state.order.includes(id)) switchBy(state.order.indexOf(id)-index);},
    move:(id:number,workspace:number,output?:string)=>{
      if(state.order.includes(workspace)) dispatch({type:"move",id,workspace,output});
    },
    reorder:(workspace:number,toIndex:number)=>{
      if(state.order.includes(workspace)) dispatch({type:"reorder",workspace,toIndex});
    },
    restore:(id:number,spec:{
      workspaceIndex?:number; output?:string;
      box?:{x:number;y:number;width?:number;height?:number};
      maximized?:boolean; fullscreen?:boolean; pinned?:0|1; tiled?:boolean;
      dock?:{zoneId:string;layer:DockLayer};
    })=>{
      dispatch({type:"restore",id,outputs:outputs.map(o=>o.name),defaultLayoutMode,...spec});
    },
    windows:()=>{
      // Same output-local frames as the desktop, projected onto the whole monitor map.
      const x=Math.min(...outputs.map(o=>o.x)), y=Math.min(...outputs.map(o=>o.y));
      const width=Math.max(...outputs.map(o=>o.x+o.width))-x;
      const height=Math.max(...outputs.map(o=>o.y+o.height))-y;
      const wsClients=state.order.flatMap((workspace,workspaceIndex)=>outputs.flatMap(output=>{
        const area=output.workArea;
        const {mode:wsMode,sourceOutput}=effectiveWorkspaceLayoutMode(state,workspace,output.name,defaultLayoutMode);
        const slidingInfo=wsMode==="sliding" ? resolvedStrip(workspace,output.name,area,sourceOutput) : null;
        const placements=arrange(state,windows,area,output.name,workspace,wsMode==="columns");
        return windows.flatMap(w=>{
          if(!placements[w.id]) return [];
          const slidingBox=slidingInfo?.laid.screenBoxes[w.id];
          const placement=slidingBox ? {box:slidingBox,tiled:true} : placements[w.id];
          const {box,tiled}=frame(state,w.id,placement,area,output,w);
          const mode=state.modes[w.id];
          const savedBox=state.boxes[w.id] ?? state.floatingBackup?.[w.id]?.box;
          return [{
            ...w,workspace,workspaceIndex,monitor:output.name,
            home:state.home?.[w.id] || output.name,
            box,restoreBox:savedBox ? {...savedBox} : undefined,
            tiled,pinned:state.pinned?.[w.id],
            maximized:!!mode?.maximized,fullscreen:!!mode?.fullscreen,
            frame:{x:(output.x+box.x-x)/width,y:(output.y+box.y-y)/height,
              width:box.width/width,height:box.height/height},
          }];
        });
      }));
      const dockedClients=outputs.flatMap(output=>{
        return windows.flatMap(w=>{
          const dock=state.docked?.[w.id];
          if(!dock || dock.output!==output.name) return [];
          const zone=dockZones.find(z=>z.id===dock.zoneId) ?? defaultZoneForLayer(dockZones,output.name,dock.layer);
          const resolved=resolveZoneBox(zone,output.workArea);
          const box=resolved.content;
          const savedBox=state.floatingBackup?.[w.id]?.box;
          const ws=state.owner[w.id] ?? state.active;
          const wsIdx=Math.max(0,state.order.indexOf(ws));
          return [{
            ...w,workspace:ws,workspaceIndex:wsIdx,monitor:output.name,
            home:dock.homeOutput || state.home?.[w.id] || output.name,
            box,restoreBox:savedBox ? {...savedBox} : undefined,
            tiled:false,pinned:undefined,
            maximized:false,fullscreen:false,
            dock:{zoneId:dock.zoneId,layer:dock.layer,...(dock.opacity !== undefined ? {opacity:dock.opacity} : {})},
            frame:{x:(output.x+box.x-x)/width,y:(output.y+box.y-y)/height,
              width:box.width/width,height:box.height/height},
          }];
        });
      });
      return {clients:[...wsClients,...dockedClients],aspect:width/height};
    },
  };
  const openDefaultTerminal = () => {
    const parts = (process.env.DESKTOP_TERMINAL || session.terminal || "zellij terminal").trim().split(/\s+/).filter(Boolean);
    launch(parts.length > 1 ? parts : (parts[0] || "zellij"));
  };
  function openHelp(section?: string) {
    const target = pointerTarget ?? activeOutput ?? primary;
    if (!target) return;
    open(null);
    setWindowMenu(null);
    setView("desktop");
    setTrigger(null);
    setHelpOpen({ output: target.name, section });
  }
  function toggleHelp() {
    if (helpOpen) setHelpOpen(null);
    else openHelp();
  }
  const launcherShell: LauncherActions = {
    lock: () => { finish(); lock(); },
    openSettings: () => { finish(); openOn(overviewOutput.name, "settings"); },
    openDisplays: () => { finish(); openOn(overviewOutput.name, "displays"); },
    openQuickControls: () => { finish(); setTimeout(() => openOn(overviewOutput.name, "quick"), 20); },
    openCalendar: () => { finish(); setTimeout(() => openOn(overviewOutput.name, "calendar"), 20); },
    captureScreen: () => { finish(); setTimeout(() => void captureScreen(), 160); },
    toggleMaximize: () => { finish(); toggle("maximized"); },
    toggleFullscreen: () => { finish(); toggle("fullscreen"); },
    toggleTile: () => { finish(); handleToggleTile(); },
    cycleTilingLayout: () => {
      finish();
      if (activeLayoutMode === "sliding") handleCycleColumnWidth();
      else dispatch({ type: "layout", output: activeOutput.name });
    },
    cycleWorkspaceLayout: () => { finish(); cycleWorkspaceLayout(); },
    setWorkspaceLayout: (mode) => { finish(); setWorkspaceLayout(mode); },
    cycleColumnWidth: () => { finish(); handleCycleColumnWidth(); },
    stackWindow: () => {
      finish();
      if (activeLayoutMode === "sliding" && currentRoot !== null) {
        mutateActiveStrip(s => consumeIntoColumn(s, currentRoot, -1));
        flashLayoutHud("Stacked into column");
      }
    },
    unstackWindow: () => {
      finish();
      if (activeLayoutMode === "sliding" && currentRoot !== null) {
        mutateActiveStrip(s => expelFromColumn(s, currentRoot));
        flashLayoutHud("Unstacked to new column");
      }
    },
    toggleShowDesktop: () => { finish(); toggleShowDesktopMode(); },
    toggleOnTopDocks: () => { finish(); toggleOnTopDocksMode(); },
    dockWindowOnTop: () => { finish(); if (current !== null) dockWindowTo(current, "ontop"); },
    dockWindowToDesktop: () => { finish(); if (current !== null) dockWindowTo(current, "desktop"); },
    undockWindow: () => { finish(); if (current !== null) undockWindowById(current); },
    captureFocusedWindow: () => { finish(); if (current !== null) setTimeout(() => void captureWindow(current), 140); },
    openTerminal: () => { finish(); openDefaultTerminal(); },
    openHelp: () => { finish(); openHelp(); },
  };
  const pluginBlocked = sharingPrompt || !!trigger || view!=="desktop" || !!helpOpen;
  return (
    <PluginHost outputs={outputs} target={pluginTarget} blocked={pluginBlocked} captureBlocked={sharingPrompt}
      workspaces={pluginWorkspaces}
      open={key=>openOn(overviewOutput.name,key)}
      openHelp={openHelp}>
      {outputs.map(output => <Reserve key={output.name} output={output.name}
        {...(placement.edge==="free" ? {} : {[placement.edge ?? "right"]:dockReserve})} />)}
      {outputs.map(output => {
        const outFront = state.stack.findLast(
          id => state.owner[id] === state.active && state.monitor[id] === output.name && !state.docked?.[state.root[id] ?? id],
        );
        const outShowDesktop = isShowDesktop(output.name);
        const outOntopHidden = isOntopHidden(output.name);
        const outFullscreen = !outShowDesktop && outFront !== undefined && !!state.modes[state.root[outFront]]?.fullscreen;
        const hideOntop = outOntopHidden || outFullscreen;
        const renderDockLayer = (layer: DockLayer, hidden: boolean) => {
          const groups = dockedGroups(state.docked, state.stack, output.name, layer);
          if (!groups.size) return null;
          return (
            <Group
              key={`dock-layer:${layer}`}
              width={output.width}
              height={output.height}
              opacity={hidden ? 0 : 1}
              interactive={!hidden}
              transform={[translate(0, hidden ? (layer === "ontop" ? -20 : 12) : 0)]}
              transition={slide}
            >
              {[...groups.entries()].map(([zoneId, { ids, activeId }]) => {
                const zone =
                  dockZones.find(z => z.id === zoneId) ??
                  defaultZoneForLayer(dockZones, output.name, layer);
                const resolved = resolveZoneBox(zone, output.workArea);
                const zoneKey = `${output.name}:${layer}:${zoneId}`;
                const dockOpacity = state.docked?.[activeId]?.opacity ?? 1;
                const snapBump = (dockHeaderSnap[zoneKey] ?? 0) * 0.001;
                return (
                  <Group key={`dock-zone:${layer}:${zoneId}`} width={output.width} height={output.height}>
                    <DockZoneHeader
                      zone={zone}
                      header={resolved.header}
                      windowIds={ids}
                      activeId={activeId}
                      windows={windows}
                      focused={current === activeId}
                      opacity={dockOpacity}
                      snapBump={snapBump}
                      onSelectTab={id => {
                        dispatch({ type: "dockActivate", id });
                        focus(id);
                      }}
                      onOpacity={(id, op) => dispatch({ type: "dockOpacity", id, opacity: op })}
                      onUndock={id => undockWindowById(id)}
                      onFlipLayer={id => dockWindowTo(id, layer === "ontop" ? "desktop" : "ontop", undefined, output.name)}
                      onHeaderDragStart={(id, e) => {
                        const gx = output.x + resolved.header.x + e.x + (e.grabX ?? 60);
                        const gy = output.y + resolved.header.y + e.y + (e.grabY ?? 14);
                        startDockDrag(id, output.name, gx, gy, true, zoneKey, zone.id);
                      }}
                      onHeaderDrag={(_id, e) => {
                        const gx = output.x + resolved.header.x + e.x + (e.grabX ?? 60);
                        const gy = output.y + resolved.header.y + e.y + (e.grabY ?? 14);
                        updateDockDrag(gx, gy);
                      }}
                      onHeaderDragEnd={(id, e) => {
                        const gx = output.x + resolved.header.x + e.x + (e.grabX ?? 60);
                        const gy = output.y + resolved.header.y + e.y + (e.grabY ?? 14);
                        endDockDrag(id, gx, gy);
                      }}
                    />
                    <Window
                      key={activeId}
                      window={activeId}
                      {...resolved.content}
                      opacity={dockOpacity}
                      tiled={false}
                      movable={false}
                      resizable={false}
                      resizeBorder={0}
                      interactive={!hidden}
                      radius={theme.radius}
                      shadow={elevation.window}
                      border={{ width: 1, color: current === activeId ? theme.accent : color.border }}
                      transition={slide}
                      onPointerEnter={() => setPointerOutput(output.name)}
                      onActivateRequest={() => {
                        dispatch({ type: "dockActivate", id: activeId });
                        focus(activeId);
                      }}
                    />
                  </Group>
                );
              })}
            </Group>
          );
        };
        return (
        <Screen key={output.name} output={output.name}>
          {/* Layer 0: Wallpaper / Output Ground */}
          <Rect width={output.width} height={output.height}
            fill={{ from: "#243049", to: "#48335d", angle: 125 }}
            onPointerEnter={() => setPointerOutput(output.name)} />
          {hasWallpaper && <Image src={wallpaper} fit="cover" width={output.width} height={output.height} interactive={false} />}
          {/* Layer 1: Desktop Dock Layer (widgets surface over wallpaper, revealed by Super+D) */}
          {renderDockLayer("desktop", false)}
          {/* Layer 2: Workspace Layer (hideable per monitor via Show Desktop Super+D) */}
          <Group width={output.width} height={output.height}
            opacity={outShowDesktop ? 0 : 1}
            interactive={!outShowDesktop}
            transform={[translate(0, outShowDesktop ? 36 : 0)]}
            transition={slide}>
          {state.order.map((workspace, position) => {
            const { mode: wsMode, sourceOutput } = effectiveWorkspaceLayoutMode(state, workspace, output.name, defaultLayoutMode);
            const area = output.workArea;
            const slidingInfo = wsMode === "sliding" ? resolvedStrip(workspace, output.name, area, sourceOutput) : null;
            const placements = arrange(state, windows, area, output.name, workspace, wsMode === "columns");
            const active = workspace === state.active;
            const stripIds = slidingInfo ? new Set(Object.keys(slidingInfo.laid.screenBoxes).map(Number)) : null;
            const renderWindowNode = (id: number) => {
              const inStrip = !!stripIds?.has(id);
              const placement = inStrip
                ? (slidingInfo?.laid.screenBoxes[id] ? { box: slidingInfo.laid.screenBoxes[id]!, tiled: true } : undefined)
                : placements[id];
              if (!placement) return null;
              const mode = state.modes[id];
              const clientWin = windows.find(w => w.id === id);
              const { box, tiled } = frame(state, id, placement, area, output, clientWin);
              const fixed = mode?.fullscreen || mode?.maximized;
              const manipulating = drag?.id === id || resizingId === id;
              const snap = (e: StageDragEvent) =>
                state.root[id] === id ? edge(area, e.x + (e.grabX ?? 0), e.y + (e.grabY ?? 0)) : null;
              function resize(e: StageResizeEvent, end: boolean) {
                if (inStrip && e.edges && (e.edges & 3)) {
                  // Vertical drags redistribute the stack by weight instead of
                  // detaching the window to floating.
                  const key = stripKey(workspace, output.name);
                  const outerGap = tilingSettings.outerGap ?? tiling.outerGap;
                  const innerGap = tilingSettings.innerGap ?? tiling.innerGap;
                  setSlidingStrips(old => {
                    const baseStrip = old[key] ?? (sourceOutput !== output.name ? old[stripKey(workspace, sourceOutput)] : undefined);
                    const synced = syncStrip(baseStrip, slidingMembers(workspace, output.name), id, defaultColumnWidth);
                    return { ...old, [key]: resizeStackWindow(synced, id, e.height, area, outerGap, innerGap) };
                  });
                  return;
                }
                if (inStrip && e.edges && (e.edges & (4 | 8))) {
                  const key = stripKey(workspace, output.name);
                  const outerGap = tilingSettings.outerGap ?? tiling.outerGap;
                  const innerGap = tilingSettings.innerGap ?? tiling.innerGap;
                  setSlidingStrips(old => {
                    const baseStrip = old[key] ?? (sourceOutput !== output.name ? old[stripKey(workspace, sourceOutput)] : undefined);
                    const synced = syncStrip(baseStrip, slidingMembers(workspace, output.name), id, defaultColumnWidth);
                    return { ...old, [key]: resizeColumnPixelWidth(synced, id, e.width, area, outerGap, innerGap) };
                  });
                  return;
                }
                const left = box.x === area.x + tiling.outerGap;
                if (tiled && !inStrip && e.edges && (e.edges & (left ? 8 : 4))) {
                  const client = (first: boolean) => windows.find(w => placements[w.id]?.tiled &&
                    (placements[w.id].box.x === area.x + tiling.outerGap) === first);
                  const ratio = divider(area, left ? e.x + e.width : e.x - tiling.innerGap, client(true), client(false));
                  dispatch({type:"split", output:output.name, ratio});
                } else if (end || tiled) {
                  // Ignore zero-delta clicks (e.g. Super+Right-Click opening Window Action Menu) so tiled windows never detach.
                  if (tiled && Math.abs(e.width - box.width) <= 2 && Math.abs(e.height - box.height) <= 2) return;
                  const {x,y,width,height} = e;
                  dispatch({type:"place", id, box:{x, y, width, height}});
                }
              }
              return (
                <Window key={id} window={id} {...box} tiled={tiled} movable={!mode?.fullscreen}
                  transition={manipulating ? instant : slide}
                  onPointerEnter={() => setPointerOutput(output.name)}
                  maximized={!!mode?.maximized && !mode.fullscreen} fullscreen={!!mode?.fullscreen}
                  resizable={fixed ? false : tiled ? "request" : true} resizeBorder={fixed ? 0 : 6}
                  interactive={active && !outShowDesktop} radius={fixed ? 0 : theme.radius} shadow={fixed ? undefined : elevation.window}
                  border={{ width: fixed ? 0 : 1, color: current === id ? theme.accent : color.border }}
                  onMaximizeRequest={({value}) => dispatch({type:"mode", id, mode:"maximized", value:!!value})}
                  onFullscreenRequest={({value}) => dispatch({type:"mode", id, mode:"fullscreen", value:!!value})}
                  onActivateRequest={() => {
                    clearShowDesktop(output.name);
                    if (!active) dispatch({ type: "switch", delta: position - index });
                    focusWindow(id, { workspace, output: output.name });
                  }}
                  onDragStart={() => { clearEdgeHold(); edgeSwitched.current = false; }}
                  onDrag={e => {
                    setDrag({id,source:output.name,box:{...box,x:output.x+e.x,y:output.y+e.y}});
                    if (dragTarget(outputs,output,e)?.output !== output) {
                      clearEdgeHold();
                      setPreview(null);
                      return;
                    }
                    const side = snap(e);
                    const snapRatio = wsMode === "columns" ? state.splits[workspace]?.[output.name] : 0.5;
                    const target = side === null ? null : side === "top" ? area :
                      tiles(area, wsMode === "columns" ? layoutIndex(state, output.name, workspace) : 0, snapRatio)[side];
                    const snapLabel =
                      side === "top"
                        ? "Release to Maximize"
                        : side === 0
                          ? wsMode === "columns"
                            ? "Release to Tile Left"
                            : "Release to Snap Left"
                          : side === 1
                            ? wsMode === "columns"
                              ? "Release to Tile Right"
                              : "Release to Snap Right"
                            : "";
                    setPreview(target ? { output: output.name, box: target, label: snapLabel } : null);
                    armEdgeHold(edgeBand(area, e.x + (e.grabX ?? 0), tiling.edge), id, output.name);
                  }}
                  onDragEnd={e => {
                    clearEdgeHold();
                    edgeSwitched.current = false;
                    setPreview(null);
                    setDrag(null);
                    const drop = dragTarget(outputs,output,e);
                    if (!drop) return;
                    setPointerOutput(drop.output.name);
                    if (drop.output !== output || mode?.maximized) {
                      const restored = mode?.maximized ? state.boxes[id] : undefined;
                      const width = mode?.maximized ? restored?.width ?? Math.round(area.width*.75) : box.width;
                      const height = mode?.maximized ? restored?.height ?? Math.round(area.height*.75) : box.height;
                      const x = drop.pointerX - (e.grabX ?? 0)*width/box.width;
                      const y = drop.pointerY - (e.grabY ?? 0)*height/box.height;
                      dispatch({type:"monitor",id,output:drop.output.name,box:{x,y,width,height}});
                      focus(id);
                      return;
                    }
                    const side = snap(e);
                    if (side === "top") dispatch({type:"mode", id, mode:"maximized", value:true});
                    else if (side !== null) {
                      if (wsMode === "columns") dispatch({type:"snap", id, side});
                      else {
                        const half = tiles(area, 0, 0.5)[side];
                        if (half) dispatch({type:"place", id, box:half});
                      }
                    } else dispatch({type:"place", id, box:{...box, x:e.x, y:e.y}});
                  }}
                  onResizeStart={() => setResizingId(id)}
                  onResize={tiled ? e => resize(e, false) : undefined}
                  onResizeEnd={e => { setResizingId(null); resize(e, true); }} />
              );
            };
            const orderedIds = stripIds
              ? [...state.stack.filter(id => stripIds.has(id)), ...state.stack.filter(id => !stripIds.has(id))]
              : state.stack;
            return (
              <Group key={workspace} width={output.width} height={output.height} clip
                x={(position - index + (progress ?? 0)) * output.width}
                transition={progress === null ? slide : instant}>
                {orderedIds.map(id => renderWindowNode(id))}
              </Group>
            );
          })}
          </Group>
          {/* Layer 3: On-Top Dock Layer (live companion/scratchpad windows above all workspaces, toggled via Super+`) */}
          {renderDockLayer("ontop", hideOntop)}
          {view === "desktop" && drag && drag.source !== output.name && <Mirror window={drag.id} {...drag.box}
            x={drag.box.x-output.x} y={drag.box.y-output.y} radius={theme.radius} />}
          {identify > 0 && <Rect width={output.width} height={output.height} fill={color.base} opacity={0.9} interactive={false}>
            <Text y={output.height / 2 - 76} width={output.width} align="center" size={54} weight={700}
              color={theme.accent} interactive={false}>{output.name}</Text>
            <Text y={output.height / 2 + 6} width={output.width} align="center" size={20}
              color={color.text} interactive={false}>{output.description || output.model}</Text>
          </Rect>}
          {preview?.output === output.name && (() => {
            const pBox = preview.box;
            const edgeCharging = edgeHint?.output === output.name;
            const pillW = Math.min(Math.max(188, preview.label.length * 8 + 36), Math.max(140, pBox.width - 24));
            const pillH = edgeCharging ? 48 : 34;
            const pillX = Math.round(pBox.x + (pBox.width - pillW) / 2);
            const pillY = Math.round(pBox.y + (pBox.height - pillH) / 2);
            return (
              <Group width={output.width} height={output.height} interactive={false}>
                <Rect
                  {...pBox}
                  interactive={false}
                  radius={radius.container}
                  fill={`${theme.accent}33`}
                  border={{ width: 2, color: theme.accent }}
                />
                <Rect
                  x={pillX}
                  y={pillY}
                  width={pillW}
                  height={pillH}
                  radius={radius.control}
                  fill={color.matte}
                  border={{ width: 1, color: theme.accent }}
                  shadow={elevation.popup}
                  interactive={false}
                >
                  <Text
                    y={edgeCharging ? 8 : 9}
                    width={pillW}
                    align="center"
                    {...type.label}
                    color={color.text}
                    maxLines={1}
                    interactive={false}
                  >
                    {preview.label}
                  </Text>
                  {edgeCharging && edgeHint && (
                    <Text
                      y={26}
                      width={pillW}
                      align="center"
                      {...type.micro}
                      font={type.mono}
                      color={theme.accent}
                      maxLines={1}
                      interactive={false}
                    >
                      {`Or hold for ${edgeHint.isNew ? "New WS" : `WS ${edgeHint.targetIndex + 1}`}…`}
                    </Text>
                  )}
                </Rect>
              </Group>
            );
          })()}
          {edgeHint?.output === output.name && (() => {
            const leftEdge = edgeHint.side < 0;
            const pillW = 178;
            const pillH = 46;
            const pillX = leftEdge ? 18 : Math.max(18, output.width - pillW - 18);
            const pillY = Math.round(output.height / 2 - pillH / 2);
            const barW = pillW - 24;
            const targetText = edgeHint.isNew
              ? (leftEdge ? "← New Workspace" : "New Workspace →")
              : (leftEdge ? `← Workspace ${edgeHint.targetIndex + 1}` : `Workspace ${edgeHint.targetIndex + 1} →`);
            const chargeMotion = theme.reduceMotion ? instant : tween(EDGE_HOLD_MS / 1000, [0.2, 0.85, 0.35, 1]);
            return (
              <Group key={`edge-hold:${edgeHint.startedAt}`} width={output.width} height={output.height} interactive={false}>
                {/* Vertical edge charge rail */}
                <Rect
                  x={leftEdge ? 0 : output.width - 5}
                  y={0}
                  width={5}
                  height={output.height}
                  fill={`${theme.accent}33`}
                  interactive={false}
                />
                <Rect
                  x={leftEdge ? 0 : output.width - 5}
                  y={0}
                  width={5}
                  height={output.height}
                  fill={theme.accent}
                  initial={theme.reduceMotion ? undefined : { height: 0 }}
                  transition={chargeMotion}
                  interactive={false}
                />
                {/* Edge confirmation pill with live countdown progress bar */}
                <Rect
                  x={pillX}
                  y={pillY}
                  width={pillW}
                  height={pillH}
                  radius={radius.control}
                  fill={color.matte}
                  border={{ width: 1.5, color: theme.accent }}
                  shadow={elevation.popup}
                  interactive={false}
                >
                  <Text
                    y={7}
                    width={pillW}
                    align="center"
                    {...type.caption}
                    weight={600}
                    color={color.text}
                    maxLines={1}
                    interactive={false}
                  >
                    {targetText}
                  </Text>
                  <Text
                    y={22}
                    width={pillW}
                    align="center"
                    {...type.micro}
                    font={type.mono}
                    color={color.textMuted}
                    maxLines={1}
                    interactive={false}
                  >
                    Hold to switch
                  </Text>
                  <Rect
                    x={12}
                    y={37}
                    width={barW}
                    height={3}
                    radius={radius.pill}
                    fill={color.border}
                    interactive={false}
                  />
                  <Rect
                    x={12}
                    y={37}
                    width={barW}
                    height={3}
                    radius={radius.pill}
                    fill={theme.accent}
                    initial={theme.reduceMotion ? undefined : { width: 0 }}
                    transition={chargeMotion}
                    interactive={false}
                  />
                </Rect>
              </Group>
            );
          })()}
        </Screen>
        );
      })}
      {activeUtility && utilityOutput && (
        <Screen key={`utility:${activeUtility.kind}`} output={utilityOutput.name}>
          {activeUtility.kind === "displays" && <Displays outputs={all} primary={utilityOutput} primaryName={primaryName}
            saved={displays} onPrimary={setPrimaryName} onChange={changeDisplay}
            onIdentify={() => setIdentify(Date.now())} close={() => setUtility(null)} />}
          {activeUtility.kind === "settings" && <Settings output={utilityOutput} close={() => setUtility(null)} openHelp={openHelp} />}
        </Screen>
      )}
      {outputs.map(output => {
        const frontWindow = state.stack.findLast(id => state.owner[id] === state.active && state.monitor[id] === output.name);
        const hidden = frontWindow !== undefined && state.modes[state.root[frontWindow]]?.fullscreen;
        const chrome = popupOutput?.name === output.name;
        return <Screen key={output.name} output={output.name}>
          {!hidden && <>
          {chrome && popup && <Rect width={output.width} height={output.height} onPointerDown={() => open(null)} />}
          <Panel width={output.width} height={output.height} popup={chrome ? popup : null} lock={lock}
            primary={output.name===primary.name} windows={windows} focused={current} tray={tray}
            interactive={view==="desktop" && !trigger && !sharingPrompt && !helpOpen}
            enter={()=>setPointerOutput(output.name)} spaces={state.order.length} index={Math.max(0,index)}
            switchBy={switchBy} overview={mode=>{open(null);setView(mode, output.name);}}
            activate={id=>{open(null);finish(id);}}
            open={(key)=>openOn(output.name,key)}
            openHelp={openHelp}
            onScreenshot={() => { open(null); setTimeout(() => void captureScreen(), 150); }} />
          </>}
        </Screen>;
      })}
      {!trigger && !sharingPrompt && <Shortcut keys="Super+F1" onPress={toggleHelp} />}
      {!trigger && !sharingPrompt && <Shortcut keys="Super+slash" onPress={toggleHelp} />}
      {view === "desktop" && !trigger && !sharingPrompt && !helpOpen && <Shortcut keys="Super+s"
        onPress={()=>openOn(activeOutput.name, popup === "quick" ? null : "quick")} />}
      {/* Popups own Escape through FocusScope/keyboard grabs, so a capture overlay above them takes it first. */}
      <Shortcut keys="Print" onPress={() => void captureScreen()} />
      <Services output={servicesOutput} active={view==="desktop" && !trigger && !sharingPrompt && !helpOpen}
        fullscreen={!!servicesFullscreen} popup={popup} windows={windows} activate={finish}
        open={(name)=>openOn(servicesOutput.name,name)} />
      <Osd output={overviewOutput} active={!busy} />
      {dockDrag && (
        <DockDropOverlay
          outputs={outputs}
          zones={dockZones}
          docked={state.docked}
          drag={dockDrag}
          onCancel={cancelDockDrag}
        />
      )}
      {windowMenu && view === "desktop" && !trigger && !sharingPrompt && (() => {
        const menuOut = outputs.find(o => o.name === windowMenu.output) ?? pointerTarget;
        const menuWin = windows.find(w => w.id === windowMenu.id);
        if (!menuOut || !menuWin) return null;
        const rootId = state.root[menuWin.id] ?? menuWin.id;
        const mode = state.modes[rootId];
        const dockedEntry = state.docked?.[rootId];
        const wsId = state.owner[rootId] ?? state.active;
        const { mode: wsMode, sourceOutput: menuStripSource } = effectiveWorkspaceLayoutMode(state, wsId, menuOut.name, defaultLayoutMode);
        const isTiled = !dockedEntry && !state.boxes[rootId] && !mode?.maximized && !mode?.fullscreen && wsMode !== "floating";
        return (
          <WindowMenu
            output={menuOut}
            outputs={outputs}
            x={windowMenu.x}
            y={windowMenu.y}
            win={menuWin}
            maximized={!!mode?.maximized}
            fullscreen={!!mode?.fullscreen}
            tiled={isTiled}
            dockedLayer={dockedEntry?.layer ?? null}
            workspaces={state.order}
            activeWorkspace={state.active}
            windowWorkspace={wsId}
            onClose={() => cancelDockDrag()}
            onScreenshot={() => setTimeout(() => void captureWindow(menuWin.id), 120)}
            onToggleMaximize={() => dispatch({ type: "mode", id: rootId, mode: "maximized", value: !mode?.maximized })}
            onToggleFullscreen={() => dispatch({ type: "mode", id: rootId, mode: "fullscreen", value: !mode?.fullscreen })}
            onToggleTile={() => {
              if (wsMode === "sliding") {
                if (state.boxes[rootId] || mode?.maximized) dispatch({ type: "tile", id: rootId });
                else {
                  const { laid } = resolvedStrip(wsId, menuOut.name, menuOut.workArea, menuStripSource);
                  const b = laid.screenBoxes[rootId];
                  if (b) dispatch({ type: "place", id: rootId, box: b });
                }
              } else {
                dispatch({ type: "tile", id: rootId });
              }
            }}
            onDockLayer={layer => dockWindowTo(rootId, layer, undefined, menuOut.name)}
            onUndock={() => undockWindowById(rootId)}
            onMoveWorkspace={targetWs => {
              if (dockedEntry) undockWindowById(rootId);
              dispatch({ type: "move", id: rootId, workspace: targetWs });
              if (targetWs !== state.active) {
                dispatch({ type: "switch", delta: state.order.indexOf(targetWs) - index });
              }
              panOverride.current = null;
              focus(rootId);
            }}
            onMoveMonitor={targetOut => {
              if (dockedEntry) dockWindowTo(rootId, dockedEntry.layer, dockedEntry.zoneId, targetOut);
              else dispatch({ type: "monitor", id: rootId, output: targetOut });
              panOverride.current = null;
              focus(rootId);
            }}
            onCloseWindow={() => close(menuWin.id)}
            onHandleDragStart={(gx, gy) => startDockDrag(rootId, menuOut.name, gx, gy, false)}
            onHandleDrag={(gx, gy) => updateDockDrag(gx, gy)}
            onHandleDragEnd={(gx, gy) => endDockDrag(rootId, gx, gy)}
          />
        );
      })()}
      {layoutToast && (() => {
        const toastOut = outputs.find(o => o.name === (layoutToast.output ?? activeOutput.name)) ?? activeOutput;
        if (!toastOut) return null;
        const pillW = Math.max(180, layoutToast.text.length * 8 + 40);
        return <Screen key={`layout-toast:${toastOut.name}`} output={toastOut.name}>
          <Rect x={Math.round((toastOut.width - pillW) / 2)} y={toastOut.height - 64}
            width={pillW} height={36} radius={radius.pill}
            fill={color.surface} border={border} shadow={elevation.popup}
            interactive={false}>
            <Text y={10} width={pillW} align="center" {...type.label} font={type.mono}
              color={color.text} interactive={false}>{layoutToast.text}</Text>
          </Rect>
        </Screen>;
      })()}
      {helpOpen && !sharingPrompt && (() => {
        const helpOut = outputs.find(o => o.name === helpOpen.output) ?? primary;
        if (!helpOut) return null;
        const closeHelp = () => setHelpOpen(null);
        const w = Math.min(460, helpOut.width - 32);
        const h = 236;
        const fallbackHelp = (
          <Screen output={helpOut.name}>
            <Rect width={helpOut.width} height={helpOut.height} fill={color.base} opacity={0.48} onPointerDown={closeHelp} />
            <Rect x={Math.round((helpOut.width - w) / 2)} y={Math.round((helpOut.height - h) / 2)}
              width={w} height={h} radius={radius.panel} fill={glassFill} blur={blur || undefined}
              border={border} shadow={elevation.popup} clip>
              <FocusScope trap autoFocus onEscape={closeHelp}>
                <Text x={20} y={20} width={w - 40} maxLines={1} {...type.header} color={color.text} interactive={false}>
                  Smoothium Help
                </Text>
                <Text x={20} y={54} width={w - 40} maxLines={3} {...type.body} color={color.textSecondary} interactive={false}>
                  No interactive help plugin is currently enabled. Enable Smoothium Help in Desktop Settings → Plugins to explore layouts, docks, and the Keystroke Dojo.
                </Text>
                <Rect x={20} y={122} width={w - 40} height={44} radius={radius.control} fill={color.surface} border={hairline} interactive={false}>
                  <Text x={12} y={13} width={w - 64} maxLines={1} {...type.caption} font={type.mono} color={color.text} interactive={false}>
                    Super Overview · Super+Space Launcher · Super+F1 Help
                  </Text>
                </Rect>
                <Rect x={w - 112} y={184} width={92} height={32} radius={radius.control}
                  fill={color.surfacePressed} border={{ width: 1, color: color.accent }}
                  cursor="pointer" onPointerDown={closeHelp}>
                  <Text y={7} width={92} align="center" {...type.label} color={color.text} interactive={false}>Close</Text>
                </Rect>
              </FocusScope>
            </Rect>
          </Screen>
        );
        return (
          <PluginHelp
            session={{ outputs, workspaces: pluginWorkspaces }}
            help={{ output: helpOut, close: closeHelp, initialSection: helpOpen.section }}
            fallback={fallbackHelp}
          />
        );
      })()}
      {!busy && <SharePicker shares={shares} output={primary} />}
      {!sharingPrompt && <>
      {view !== "desktop" && outputs.map(output => {
        const toggleOverview = () => setView(view === "apps" ? "windows" : "apps");
        const isPinned = output.name === pinnedViewOutput.name;
        const fallbackOverview = <Overview view={view} output={output} outputs={outputs} keyboard={isPinned}
          windows={windows} enter={() => setPointerOutput(output.name)}
          preview={(id,x,y,width,height) => setDrag({id,source:output.name,box:{x,y,width,height}})}
          clearPreview={() => setDrag(null)}
          transfer={(id,target,workspace) => {
            dispatch({type:"monitor", id, output:target, workspace});
            setPointerOutput(target);
            focus(id);
          }}
          state={state} finish={finish} toggle={toggleOverview}
          switchTo={(position,move) => {
            if (!state.order[position]) return;
            if (move === undefined) switchBy(position-index);
            else {
              dispatch({type:"switch",delta:position-index,move});
              focus(move);
            }
           }} />;
        if (view === "apps") {
          return <PluginLauncher key={`launcher:${output.name}`}
            session={{outputs,workspaces:pluginWorkspaces}}
            launcher={{output,keyboard:isPinned,close:()=>finish(),toggleOverview,shell:launcherShell}}
            active={isPinned}
            fallback={fallbackOverview} />;
        }
        return <PluginOverview key={`overview:${view}:${output.name}`}
          session={{outputs,workspaces:pluginWorkspaces}}
          overview={{view,output,keyboard:isPinned,close:()=>finish(),toggle:toggleOverview}}
          active={isPinned}
          fallback={fallbackOverview} />;
      })}
      {view !== "desktop" && drag && outputs.filter(o => o.name !== drag.source).map(o =>
        <Screen key={`drag:${o.name}`} output={o.name}>
          <Mirror window={drag.id} {...drag.box} x={drag.box.x-o.x} y={drag.box.y-o.y} opacity={0.8} />
        </Screen>)}
      {trigger && <Switchboard trigger={trigger} output={activeOutput} windows={windows} focused={current}
        stack={state.stack} history={history} finish={finish} />}
      <HotCorners outputs={outputs} blocked={!!trigger || !!helpOpen || sharingPrompt}
        onAction={(action, outputName) => {
          if (action === "overview") setView(view === "desktop" ? "windows" : "desktop", outputName);
          else if (action === "apps") setView(view === "apps" ? "desktop" : "apps", outputName);
        }} />
      {["Super_L","Super_R"].map(key => <Shortcut key={key} keys={key}
        onPress={() => { superTap.current = true; }}
        onRelease={() => {
          if (superTap.current && !trigger && !helpOpen) setView(view === "desktop" ? "windows" : "desktop");
          superTap.current = false;
        }} />)}
      {!trigger && !helpOpen && <Shortcut keys="Super+space" onPress={() => setView(view === "apps" ? "desktop" : "apps")} />}
      {!trigger && !helpOpen && <Shortcut keys="Super+a" onPress={() => setView(view === "apps" ? "desktop" : "apps")} />}
      {!trigger && !sharingPrompt && !helpOpen && <WheelBinding modifiers="super" onWheel={wheelSwitch} />}
      {!trigger && !sharingPrompt && !helpOpen && <WheelBinding modifiers={["super", "shift"]} onWheel={wheelSlide} />}
      {view === "desktop" && !trigger && !popup && !helpOpen && <>
        {(["Super+w","Alt+Tab","Super+Tab"] as const).filter(key => !baseline || key !== "Super+w").map(key =>
          <Shortcut key={key} keys={key} onPress={() => setTrigger(key)} />)}
        <Shortcut keys="Alt+F10" onPress={() => toggle("maximized")} />
        <Shortcut keys="Super+Up" onPress={() => { if (!handleVerticalColumnFocus(-1)) toggle("maximized", true); }} />
        <Shortcut keys="Super+Down" onPress={() => { if (!handleVerticalColumnFocus(1)) toggle("maximized", false); }} />
        <Shortcut keys="Super+Left" onPress={() => handleHorizontalFocus(-1)} />
        <Shortcut keys="Super+Right" onPress={() => handleHorizontalFocus(1)} />
        <Shortcut keys="Super+Ctrl+Left" onPress={() => {
          if (activeLayoutMode === "sliding" && currentRoot !== null) mutateActiveStrip(s => moveColumn(s, currentRoot, -1));
        }} />
        <Shortcut keys="Super+Ctrl+Right" onPress={() => {
          if (activeLayoutMode === "sliding" && currentRoot !== null) mutateActiveStrip(s => moveColumn(s, currentRoot, 1));
        }} />
        <Shortcut keys="Super+r" onPress={handleCycleColumnWidth} />
        <Shortcut keys="Super+bracketleft" onPress={() => {
          if (activeLayoutMode === "sliding" && currentRoot !== null) {
            mutateActiveStrip(s => consumeIntoColumn(s, currentRoot, -1));
            flashLayoutHud("Stacked into column");
          }
        }} />
        <Shortcut keys="Super+bracketright" onPress={() => {
          if (activeLayoutMode === "sliding" && currentRoot !== null) {
            mutateActiveStrip(s => expelFromColumn(s, currentRoot));
            flashLayoutHud("Unstacked to new column");
          }
        }} />
        <Shortcut keys="Super+Shift+l" onPress={cycleWorkspaceLayout} />
        <Shortcut keys="Super+d" onPress={toggleShowDesktopMode} />
        <Shortcut keys="Super+grave" onPress={toggleOnTopDocksMode} />
        <Shortcut keys="Super+p" onPress={() => toggleDockForWindow(current, "ontop")} />
        <Shortcut keys="Super+Shift+p" onPress={() => toggleDockForWindow(current, "desktop")} />
        <Shortcut keys="Super+f" onPress={() => toggle("fullscreen")} />
        <PointerBinding button="left" modifiers="super" action="move" />
        <PointerBinding
          button="right"
          modifiers="super"
          action="resize"
          onDown={e => {
            if (e.window) {
              superRightDown.current = {
                window: e.window,
                output: e.output || pointerOutput || activeOutput.name,
                x: e.screenX,
                y: e.screenY,
              };
            } else {
              superRightDown.current = null;
            }
          }}
          onUp={e => {
            const down = superRightDown.current;
            superRightDown.current = null;
            if (!down) return;
            const moved = Math.hypot(e.screenX - down.x, e.screenY - down.y);
            if (moved <= 6 && state.owner[down.window]) {
              open(null);
              setWindowMenu({
                id: down.window,
                output: e.output || down.output,
                x: e.screenX,
                y: e.screenY,
              });
            }
          }}
        />
        <Shortcut keys="Super+Return" onPress={openDefaultTerminal} />
        <Shortcut keys="Super+Shift+Left" onPress={() => sendToMonitor(-1)} />
        <Shortcut keys="Super+Shift+Right" onPress={() => sendToMonitor(1)} />
        <Shortcut keys="Super+Shift+t" onPress={() => {
          if (activeLayoutMode === "sliding") handleCycleColumnWidth();
          else dispatch({ type: "layout", output: activeOutput.name });
        }} />
        <Shortcut keys="Super+t" onPress={handleToggleTile} />
        <Shortcut keys="Alt+F4" onPress={() => { if (current !== null) close(current); }} />
        {["PageUp", "PageDown"].map((key, i) =>
          <Shortcut key={key} keys={`Super+${key}`} onPress={() => switchBy(i ? 1 : -1)} />)}
        {["PageUp", "PageDown"].map((key, i) =>
          <Shortcut key={`move-${key}`} keys={`Super+Shift+${key}`}
            onPress={() => switchBy(i ? 1 : -1, true)} />)}
        {["PageUp", "PageDown"].map((key, i) =>
          <Shortcut key={`reorder-${key}`} keys={`Super+Ctrl+${key}`}
            onPress={() => dispatch({ type: "reorder", workspace: state.active, toIndex: index + (i ? 1 : -1) })} />)}
      </>}
      {!trigger && <GestureBinding gesture="swipe" fingers={3}
          onBegin={() => { swipe.current = { x: 0, y: 0 }; }}
          onUpdate={({ dx, dy }) => {
            const total = swipe.current;
            total.x += dx;
            total.y += dy;
            const fraction = Math.abs(total.x) > Math.abs(total.y) ? total.x / 360 : 0;
            setProgress(Math.max(index === state.order.length - 1 ? 0 : -1, Math.min(index ? 1 : 0, fraction)));
          }}
          onEnd={({ cancelled }) => {
            setProgress(null);
            const {x,y} = swipe.current;
            if (!cancelled && Math.abs(y)>Math.abs(x)) setView(vertical(view,y));
            else switchBy(swipeDelta(x,y,cancelled));
          }} />}
      </>}
    </PluginHost>
  );
}
