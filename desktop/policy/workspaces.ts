import type { Rectangle } from "smoothium";

type Box = { x: number; y: number; width?: number; height?: number };
export type WorkspaceLayoutMode = "floating" | "columns" | "sliding";
export type DockLayer = "desktop" | "ontop";
export interface DockedEntry {
  zoneId: string;
  layer: DockLayer;
  output: string;
  /** Monitor the window was explicitly docked to; restored when that output reconnects. */
  homeOutput?: string;
  activeAt: number;
  opacity?: number;
}
export interface FloatingBackup {
  box?: Box;
  maximized?: boolean;
}
export interface State {
  instance: string | null;
  active: number;
  nextId: number;
  order: number[];
  owner: Record<number, number>;
  stack: number[]; // back to front, filtered by workspace when displayed
  boxes: Record<number, Box>;
  floatingBackup?: Record<number, FloatingBackup>;
  docked?: Record<number, DockedEntry>;
  monitor: Record<number, string>; // where the window is drawn now
  home: Record<number, string>; // monitor to return to when it reconnects
  root: Record<number, number>;
  layouts: Record<number, Record<string, number>>;
  splits: Record<number, Record<string, number>>;
  workspaceModes?: Record<number, Record<string, WorkspaceLayoutMode> | WorkspaceLayoutMode>;
  modes: Record<number, { maximized?: boolean; fullscreen?: boolean }>;
  pinned: Record<number, 0 | 1>;
}

export const initial: State = {
  instance: null, active: 1, nextId: 2, order: [1], owner: {}, stack: [], boxes: {},
  floatingBackup: {}, docked: {}, monitor: {}, home: {}, root: {}, layouts: {},
  splits: {}, workspaceModes: {}, modes: {}, pinned: {},
};

function roundBox(box: Box): Box {
  const out: Box = { x: Math.round(box.x), y: Math.round(box.y) };
  if (box.width !== undefined && Number.isFinite(box.width) && box.width > 0) {
    out.width = Math.round(box.width);
  }
  if (box.height !== undefined && Number.isFinite(box.height) && box.height > 0) {
    out.height = Math.round(box.height);
  }
  return out;
}

type Action =
  | { type: "sync"; instance: string; ids: readonly number[]; outputs?: string[]; graceOutputs?: string[]; parents?: Record<number, number> }
  | { type: "monitor"; id: number; output: string; box?: Box; workspace?: number }
  | { type: "move"; id: number; workspace: number; output?: string }
  | { type: "layout"; output: string }
  | { type: "split"; output: string; ratio: number }
  | { type: "snap"; id: number; side: 0 | 1 }
  | { type: "mode"; id: number; mode: "maximized" | "fullscreen"; value: boolean }
  | { type: "tile"; id: number }
  | { type: "switch"; delta: number; move?: number }
  | { type: "raise"; id: number }
  | { type: "place"; id: number; box: Box }
  | { type: "reorder"; workspace: number; toIndex: number }
  | {
      type: "workspaceMode";
      workspace?: number;
      output?: string;
      mode: WorkspaceLayoutMode;
      prevMode?: WorkspaceLayoutMode;
      tileIds?: readonly number[];
      floatingBoxes?: Record<number, Box>;
      fallbackBoxes?: Record<number, Box>;
    }
  | {
      type: "dock";
      id: number;
      zoneId: string;
      layer: DockLayer;
      output: string;
      activeAt?: number;
      floatingBox?: Box;
    }
  | {
      type: "undock";
      id: number;
      workspace?: number;
      output?: string;
      box?: Box;
      defaultLayoutMode?: WorkspaceLayoutMode;
    }
  | { type: "dockActivate"; id: number; activeAt?: number }
  | { type: "dockOpacity"; id: number; opacity: number }
  | {
      type: "restore";
      id: number;
      workspaceIndex?: number;
      output?: string;
      outputs?: readonly string[];
      box?: Box;
      maximized?: boolean;
      fullscreen?: boolean;
      pinned?: 0 | 1;
      tiled?: boolean;
      dock?: { zoneId: string; layer: DockLayer; opacity?: number };
      defaultLayoutMode?: WorkspaceLayoutMode;
    };

function normalize(state: State): State {
  const occupied = new Set<number>();
  for (const id of state.stack) {
    const rootId = state.root[id] ?? id;
    if (state.docked?.[rootId]) continue;
    const ws = state.owner[id];
    if (ws !== undefined) occupied.add(ws);
  }
  const last = state.order.at(-1)!;
  const order = state.order.filter(id => occupied.has(id) || id === state.active || id === last);
  let nextId = state.nextId;
  if (occupied.has(last)) order.push(nextId++);
  // If the active workspace becomes the last empty one, keep its identity.
  else if (order.at(-2) === state.active && !occupied.has(state.active)) order.pop();
  const layouts = { ...state.layouts };
  const splits = { ...state.splits };
  const workspaceModes = { ...(state.workspaceModes ?? {}) };
  for (const id of state.order) if (!order.includes(id)) {
    delete layouts[id];
    delete splits[id];
    delete workspaceModes[id];
  }
  return { ...state, order, nextId, layouts, splits, workspaceModes };
}

function familyMove<T>(state: State, id: number, source: Record<number, T>, value: T) {
  const updated = { ...source };
  for (const member of state.stack) {
    if (state.root[member] === state.root[id]) updated[member] = value;
  }
  return updated;
}

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "sync": {
      const base = state.instance === action.instance ? state : initial;
      const present = new Set(action.ids);
      const stack = base.stack.filter(id => present.has(id));
      const owner: State["owner"] = {};
      const boxes: State["boxes"] = {};
      const floatingBackup: Record<number, FloatingBackup> = {};
      const docked: Record<number, DockedEntry> = {};
      const monitor: State["monitor"] = {};
      const home: State["home"] = {};
      const root: State["root"] = {};
      const modes: State["modes"] = {};
      const pinned: State["pinned"] = {};
      const outputs = action.outputs ?? [];
      const grace = action.graceOutputs ?? [];
      const retained = new Set([...outputs, ...grace]);
      const recent = stack.findLast(id => base.owner[id] === base.active);
      const preferred = recent === undefined ? undefined : base.monitor?.[recent];
      const fallback = preferred && outputs.includes(preferred) ? preferred : outputs[0];
      for (const id of action.ids) {
        if (!base.owner[id]) stack.push(id);
        // Resolve transients independently of map order, even if a client reports a cycle.
        const seen = new Set<number>();
        let parent = id;
        while (action.parents?.[parent] && present.has(action.parents[parent]) && !seen.has(parent)) {
          seen.add(parent);
          parent = action.parents[parent];
        }
        root[id] = parent;
        owner[id] = base.owner[parent] ?? base.active;
        const previous = base.home?.[parent] ?? base.monitor?.[parent];
        // Rescue to a connected output, but remember the home monitor so the window
        // returns with its saved local box when that output comes back. During a brief
        // disconnect grace period (e.g. DPMS/HDMI bounce), keep existing windows parked
        // on their home monitor while brand-new windows still land on connected outputs.
        monitor[id] = previous && retained.has(previous) ? previous : fallback ?? previous ?? "";
        home[id] = previous ?? monitor[id];
        if (base.boxes[id]) boxes[id] = base.boxes[id];
        if (base.floatingBackup?.[id]) floatingBackup[id] = base.floatingBackup[id];
        if (base.docked?.[id]) {
          const entry = base.docked[id];
          const dockHome = entry.homeOutput ?? base.home?.[parent] ?? entry.output;
          const resolvedOutput =
            dockHome && retained.has(dockHome)
              ? dockHome
              : fallback ?? (outputs.includes(entry.output) ? entry.output : monitor[id] || dockHome);
          docked[id] = {
            ...entry,
            homeOutput: dockHome,
            output: resolvedOutput,
          };
        }
        if (base.modes?.[id]) modes[id] = base.modes[id];
        if (base.pinned?.[id] !== undefined) pinned[id] = base.pinned[id];
      }
      return normalize({ ...base, instance: action.instance, stack, owner, boxes, floatingBackup, docked, monitor, home, root, modes, pinned });
    }
    case "switch": {
      const active = state.order[state.order.indexOf(state.active) + action.delta];
      if (!active || active === state.active) return state;
      const id = action.move;
      if (id === undefined) return normalize({ ...state, active });
      if (state.owner[id] !== state.active) return state;
      return normalize({ ...state, active, owner: familyMove(state, id, state.owner, active) });
    }
    case "monitor": {
      const {id, output, box, workspace} = action;
      if (!state.owner[id] || (workspace !== undefined && !state.order.includes(workspace))) return state;
      // An explicit move makes OUTPUT the new home; a rescue is not an explicit move.
      let moved = {...state,
        monitor: familyMove(state,id,state.monitor,output),
        home: familyMove(state,id,state.home ?? {},output)};
      if (workspace !== undefined) moved = normalize({...moved, active:workspace,
        owner:familyMove(moved,id,moved.owner,workspace)});
      return box ? reduce(moved,{type:"place",id,box}) : moved;
    }
    case "move": {
      const { id, workspace, output } = action;
      if (!state.owner[id] || !state.order.includes(workspace)) return state;
      let moved: State = {
        ...state,
        owner: familyMove(state, id, state.owner, workspace),
      };
      if (output) {
        const rootId = moved.root[id] ?? id;
        const docked = moved.docked?.[rootId]
          ? { ...moved.docked, [rootId]: { ...moved.docked[rootId]!, homeOutput: output } }
          : moved.docked;
        moved = {
          ...moved,
          monitor: familyMove(moved, id, moved.monitor, output),
          home: familyMove(moved, id, moved.home ?? {}, output),
          docked,
        };
      }
      return normalize(moved);
    }
    case "mode": {
      if (!state.owner[action.id]) return state;
      const mode = { ...state.modes[action.id], [action.mode]: action.value };
      return { ...state, modes: { ...state.modes, [action.id]: mode } };
    }
    case "split":
    case "layout": {
      const split = { ...state.splits[state.active] };
      if (action.type === "split") split[action.output] = action.ratio;
      else delete split[action.output];
      const splits = { ...state.splits, [state.active]: split };
      if (action.type === "split") return { ...state, splits };
      const index = (layoutIndex(state, action.output, state.active) + 1) % ratios.length;
      return { ...state, splits, layouts: { ...state.layouts, [state.active]: {
        ...state.layouts[state.active], [action.output]: index,
      } } };
    }
    case "snap":
    case "place":
    case "tile": {
      if (!state.owner[action.id]) return state;
      const boxes = { ...state.boxes };
      const modes = { ...state.modes };
      const pinned = { ...state.pinned };
      const floatingBackup = { ...(state.floatingBackup ?? {}) };
      delete boxes[action.id];
      delete modes[action.id];
      delete pinned[action.id];
      if (action.type === "place") {
        delete floatingBackup[action.id];
        const box = { ...state.boxes[action.id] };
        // A pointer's position is fractional; a window drawn between pixels is resampled
        // and its text soft. Keep every edge and size on whole logical pixels.
        for (const key of ["x", "y", "width", "height"] as const) {
          const value = action.box[key];
          if (value !== undefined) box[key] = Math.round(value);
        }
        boxes[action.id] = box;
      }
      if (action.type === "snap") {
        for (const id of state.stack) {
          if (state.owner[id] === state.owner[action.id] && state.monitor[id] === state.monitor[action.id]
            && pinned[id] === action.side) delete pinned[id];
        }
        pinned[action.id] = action.side;
      }
      return { ...state, boxes, floatingBackup, modes, pinned };
    }
    case "raise":
      if (!state.owner[action.id] || state.stack.at(-1) === action.id) return state;
      return { ...state, stack: [...state.stack.filter(id => id !== action.id), action.id] };
    case "reorder": {
      const fromIndex = state.order.indexOf(action.workspace);
      if (fromIndex < 0 || state.order.length < 2) return state;
      const occupied = new Set(Object.values(state.owner));
      const last = state.order.at(-1)!;
      const hasTrailingEmpty = !occupied.has(last) && last !== state.active;
      const maxIndex = hasTrailingEmpty ? state.order.length - 2 : state.order.length - 1;
      if (fromIndex > maxIndex || maxIndex < 1) return state;
      const targetIndex = Math.max(0, Math.min(maxIndex, Math.floor(action.toIndex)));
      if (targetIndex === fromIndex) return state;
      const order = [...state.order];
      const [moved] = order.splice(fromIndex, 1);
      order.splice(targetIndex, 0, moved!);
      return normalize({ ...state, order });
    }
    case "workspaceMode": {
      const ws = action.workspace ?? state.active;
      if (!state.order.includes(ws)) return state;
      const existingEntry = state.workspaceModes?.[ws];
      const targetOutput = action.output;
      const nextWsEntry: Record<string, WorkspaceLayoutMode> | WorkspaceLayoutMode = targetOutput
        ? {
            ...(typeof existingEntry === "object" && existingEntry !== null ? existingEntry : {}),
            [targetOutput]: action.mode,
          }
        : action.mode;
      const workspaceModes = { ...(state.workspaceModes ?? {}), [ws]: nextWsEntry };
      const boxes = { ...state.boxes };
      const modes = { ...state.modes };
      const pinned = { ...state.pinned };
      const floatingBackup = { ...(state.floatingBackup ?? {}) };
      const allowed = action.tileIds ? new Set(action.tileIds) : null;
      const matchesTarget = (id: number) =>
        state.owner[id] === ws &&
        state.root[id] === id &&
        !state.docked?.[id] &&
        (!targetOutput || state.monitor[id] === targetOutput);
      if (action.mode === "floating") {
        // Restore each window's saved pre-tiling floating geometry and maximized state,
        // or seed a clean deterministic floating box for windows opened while tiled so
        // nothing stays stuck at tiled height or drifts on subsequent commits.
        for (const id of state.stack) {
          if (!matchesTarget(id)) continue;
          if (allowed && !allowed.has(id)) continue;
          if (modes[id]?.fullscreen) continue;
          delete pinned[id];
          const backup = floatingBackup[id];
          if (backup) {
            if (!boxes[id] && backup.box) boxes[id] = roundBox(backup.box);
            if (backup.maximized) modes[id] = { ...modes[id], maximized: true };
            delete floatingBackup[id];
          } else if (!boxes[id] && !modes[id]?.maximized && action.fallbackBoxes?.[id]) {
            boxes[id] = roundBox(action.fallbackBoxes[id]!);
          }
        }
        return { ...state, workspaceModes, boxes, floatingBackup, modes, pinned };
      }
      // Switching a monitor's workspace into Columns or Sliding Tiles immediately tiles
      // its normal top-level windows, backing up their floating geometry + maximized
      // flag first (without clobbering an existing floating backup when cycling
      // between Columns and Sliding Tiles).
      const prevStored = typeof existingEntry === "string"
        ? existingEntry
        : (targetOutput ? existingEntry?.[targetOutput] : undefined);
      const fromFloating = action.prevMode === "floating" || prevStored === "floating";
      for (const id of state.stack) {
        if (!matchesTarget(id)) continue;
        if (allowed && !allowed.has(id)) continue;
        if (modes[id]?.fullscreen) continue;
        if (fromFloating || !floatingBackup[id]) {
          const savedBox = state.boxes[id] ?? action.floatingBoxes?.[id];
          const wasMaximized = !!modes[id]?.maximized;
          if (savedBox || wasMaximized) {
            floatingBackup[id] = {
              ...(savedBox ? { box: roundBox(savedBox) } : {}),
              ...(wasMaximized ? { maximized: true } : {}),
            };
          }
        }
        delete boxes[id];
        delete pinned[id];
        if (modes[id]?.maximized) {
          const nextMode = { ...modes[id] };
          delete nextMode.maximized;
          if (nextMode.fullscreen) modes[id] = nextMode;
          else delete modes[id];
        }
      }
      return { ...state, workspaceModes, boxes, floatingBackup, modes, pinned };
    }
    case "dock": {
      const { id, zoneId, layer, output } = action;
      if (!state.owner[id] || state.root[id] !== id) return state;
      const docked = { ...(state.docked ?? {}) };
      const boxes = { ...state.boxes };
      const modes = { ...state.modes };
      const pinned = { ...state.pinned };
      const floatingBackup = { ...(state.floatingBackup ?? {}) };
      if (!floatingBackup[id]) {
        const savedBox = state.boxes[id] ?? action.floatingBox;
        const wasMaximized = !!modes[id]?.maximized;
        if (savedBox || wasMaximized) {
          floatingBackup[id] = {
            ...(savedBox ? { box: roundBox(savedBox) } : {}),
            ...(wasMaximized ? { maximized: true } : {}),
          };
        }
      }
      delete boxes[id];
      delete pinned[id];
      delete modes[id];
      const prevOpacity = state.docked?.[id]?.opacity;
      docked[id] = {
        zoneId,
        layer,
        output,
        homeOutput: output,
        activeAt: action.activeAt ?? Date.now(),
        ...(prevOpacity !== undefined ? { opacity: prevOpacity } : {}),
      };
      const monitor = familyMove(state, id, state.monitor, output);
      const home = familyMove(state, id, state.home ?? {}, output);
      const stack = state.stack.at(-1) === id ? state.stack : [...state.stack.filter(x => x !== id), id];
      return normalize({ ...state, stack, docked, boxes, floatingBackup, modes, pinned, monitor, home });
    }
    case "undock": {
      const { id } = action;
      if (!state.owner[id] || !state.docked?.[id]) return state;
      const docked = { ...state.docked };
      const prev = docked[id]!;
      delete docked[id];
      const targetWs = action.workspace !== undefined && state.order.includes(action.workspace)
        ? action.workspace
        : state.active;
      const targetOut = action.output ?? prev.output;
      const owner = familyMove(state, id, state.owner, targetWs);
      const monitor = familyMove(state, id, state.monitor, targetOut);
      const home = familyMove(state, id, state.home ?? {}, targetOut);
      const boxes = { ...state.boxes };
      const modes = { ...state.modes };
      const floatingBackup = { ...(state.floatingBackup ?? {}) };
      if (action.box) {
        boxes[id] = roundBox(action.box);
        delete floatingBackup[id];
      } else {
        const wsMode = action.defaultLayoutMode
          ? workspaceLayoutMode(state, targetWs, targetOut, action.defaultLayoutMode)
          : undefined;
        const backup = floatingBackup[id];
        if (wsMode === "floating" && backup) {
          if (backup.box) boxes[id] = roundBox(backup.box);
          if (backup.maximized) modes[id] = { ...modes[id], maximized: true };
          delete floatingBackup[id];
        }
      }
      const stack = state.stack.at(-1) === id ? state.stack : [...state.stack.filter(x => x !== id), id];
      return normalize({ ...state, stack, docked, owner, monitor, home, boxes, modes, floatingBackup });
    }
    case "dockActivate": {
      const { id } = action;
      if (!state.docked?.[id]) return state;
      const docked = {
        ...state.docked,
        [id]: { ...state.docked[id]!, activeAt: action.activeAt ?? Date.now() },
      };
      const stack = state.stack.at(-1) === id ? state.stack : [...state.stack.filter(x => x !== id), id];
      return { ...state, docked, stack };
    }
    case "dockOpacity": {
      const { id } = action;
      if (!state.docked?.[id] || !Number.isFinite(action.opacity)) return state;
      const clamped = Math.round(Math.max(0.25, Math.min(1, action.opacity)) * 100) / 100;
      const entry = { ...state.docked[id]! };
      if (clamped >= 1) delete entry.opacity;
      else entry.opacity = clamped;
      return { ...state, docked: { ...state.docked, [id]: entry } };
    }
    case "restore": {
      const { id } = action;
      if (!state.owner[id] || state.root[id] !== id) return state;
      let order = [...state.order];
      let nextId = state.nextId;
      let owner = state.owner;
      if (action.workspaceIndex !== undefined && Number.isFinite(action.workspaceIndex)) {
        const targetIndex = Math.max(0, Math.min(15, Math.floor(action.workspaceIndex)));
        while (order.length <= targetIndex) order.push(nextId++);
        owner = familyMove(state, id, owner, order[targetIndex]);
      }
      let monitor = state.monitor;
      let home = state.home ?? {};
      if (action.output) {
        home = familyMove(state, id, home, action.output);
        if (!action.outputs || action.outputs.includes(action.output)) {
          monitor = familyMove(state, id, monitor, action.output);
        }
      }
      const boxes = { ...state.boxes };
      const modes = { ...state.modes };
      const pinned = { ...state.pinned };
      const floatingBackup = { ...(state.floatingBackup ?? {}) };
      const docked = { ...(state.docked ?? {}) };
      delete boxes[id];
      delete modes[id];
      delete pinned[id];
      delete floatingBackup[id];
      delete docked[id];
      const hasBox = action.box && Number.isFinite(action.box.x) && Number.isFinite(action.box.y);
      if (action.dock && action.dock.zoneId && (action.dock.layer === "desktop" || action.dock.layer === "ontop")) {
        const rawOpacity = action.dock.opacity;
        const opacity = typeof rawOpacity === "number" && Number.isFinite(rawOpacity) && rawOpacity < 1
          ? Math.round(Math.max(0.25, Math.min(1, rawOpacity)) * 100) / 100
          : undefined;
        const dockHome = action.output || home[id] || monitor[id] || "";
        docked[id] = {
          zoneId: action.dock.zoneId,
          layer: action.dock.layer,
          output: monitor[id] || dockHome,
          homeOutput: dockHome,
          activeAt: Date.now(),
          ...(opacity !== undefined ? { opacity } : {}),
        };
        if (hasBox || action.maximized) {
          floatingBackup[id] = {
            ...(hasBox ? { box: roundBox(action.box!) } : {}),
            ...(action.maximized ? { maximized: true } : {}),
          };
        }
        return normalize({ ...state, order, nextId, owner, monitor, home, boxes, floatingBackup, docked, modes, pinned });
      }
      const targetWs = owner[id];
      const targetOut = monitor[id];
      const existingWsMode = state.workspaceModes?.[targetWs];
      const wsMode = action.defaultLayoutMode
        ? workspaceLayoutMode(state, targetWs, targetOut, action.defaultLayoutMode)
        : (typeof existingWsMode === "string" ? existingWsMode : existingWsMode?.[targetOut]);
      const tiledWorkspace = wsMode === "sliding" || wsMode === "columns";
      if (tiledWorkspace && !action.fullscreen) {
        if (wsMode === "columns" && (action.pinned === 0 || action.pinned === 1)) {
          const out = monitor[id];
          for (const other of state.stack) {
            if (other !== id && owner[other] === targetWs && monitor[other] === out && pinned[other] === action.pinned) {
              delete pinned[other];
            }
          }
          pinned[id] = action.pinned;
        }
        // Keep the remembered floating box/maximized state in floatingBackup so
        // the window tiles cleanly into Columns/Sliding Tiles now and restores its
        // remembered floating geometry if the workspace returns to Floating.
        if (hasBox || action.maximized) {
          floatingBackup[id] = {
            ...(hasBox ? { box: roundBox(action.box!) } : {}),
            ...(action.maximized ? { maximized: true } : {}),
          };
        }
        return normalize({ ...state, order, nextId, owner, monitor, home, boxes, floatingBackup, docked, modes, pinned });
      }
      if (wsMode !== "floating" && (action.pinned === 0 || action.pinned === 1)) {
        const out = monitor[id];
        for (const other of state.stack) {
          if (other !== id && owner[other] === targetWs && monitor[other] === out && pinned[other] === action.pinned) {
            delete pinned[other];
          }
        }
        pinned[id] = action.pinned;
      } else if (hasBox && (wsMode === "floating" || !action.tiled || action.maximized || action.fullscreen)) {
        boxes[id] = roundBox(action.box!);
      }
      if (action.maximized || action.fullscreen) {
        modes[id] = {
          ...(action.maximized ? { maximized: true } : {}),
          ...(action.fullscreen ? { fullscreen: true } : {}),
        };
      }
      return normalize({ ...state, order, nextId, owner, monitor, home, boxes, floatingBackup, docked, modes, pinned });
    }
  }
}

export function swipeDelta(dx: number, dy: number, cancelled: boolean) {
  return cancelled || Math.abs(dx) <= Math.max(80, Math.abs(dy)) ? 0 : -Math.sign(dx);
}

// Two-column profiles captured from Tiling Shell. The final profile is the custom split.
export const tiling: {auto:boolean; innerGap:number; outerGap:number; ratios:number[]; edge:number} =
  JSON.parse(process.env.DESKTOP_OPTIONS || "{}").tiling ??
  {auto:true,innerGap:16,outerGap:16,ratios:[0.33,0.67,0.20512820512820512],edge:12};
const {innerGap,outerGap:gap,ratios} = tiling;
export function layoutIndex(state: State, output: string, workspace: number) {
  return (state.layouts[workspace]?.[output] ?? 0) % ratios.length;
}

export function workspaceLayoutMode(
  state: State,
  workspace: number,
  output: string,
  fallback: WorkspaceLayoutMode = "columns",
): WorkspaceLayoutMode {
  const entry = state.workspaceModes?.[workspace];
  if (!entry) return fallback;
  if (typeof entry === "string") return entry;
  return entry[output] ?? fallback;
}

/**
 * Effective layout mode for (WORKSPACE, OUTPUT): uses OUTPUT's own stored mode
 * when set; otherwise, if OUTPUT is temporarily hosting rescued windows from a
 * disconnected home monitor that had an explicit layout mode on WORKSPACE,
 * inherits that home monitor's mode without mutating OUTPUT's own preference.
 */
export function effectiveWorkspaceLayoutMode(
  state: State,
  workspace: number,
  output: string,
  fallback: WorkspaceLayoutMode = "columns",
): { mode: WorkspaceLayoutMode; sourceOutput: string } {
  const entry = state.workspaceModes?.[workspace];
  if (typeof entry === "string") return { mode: entry, sourceOutput: output };
  if (entry?.[output]) return { mode: entry[output]!, sourceOutput: output };
  if (entry) {
    for (let i = state.stack.length - 1; i >= 0; i--) {
      const id = state.stack[i]!;
      const rootId = state.root[id] ?? id;
      if (rootId !== id) continue;
      if (state.docked?.[id]) continue;
      if (state.owner[id] !== workspace || state.monitor[id] !== output) continue;
      const homeOut = state.home?.[id];
      if (homeOut && homeOut !== output && entry[homeOut]) {
        return { mode: entry[homeOut]!, sourceOutput: homeOut };
      }
    }
  }
  return { mode: fallback, sourceOutput: output };
}

export function tiles(area: Rectangle, index: number, ratio = ratios[index] ?? ratios[0]): Rectangle[] {
  const width = area.width - 2 * gap - innerGap;
  const height = area.height - 2 * gap;
  const left = Math.round(width * ratio);
  if (left < 1 || width - left < 1 || height < 1) return [];
  const y = area.y + gap;
  return [
    { x: area.x + gap, y, width: left, height },
    { x: area.x + gap + innerGap + left, y, width: width - left, height },
  ];
}

export function edge(area: Rectangle, x: number, y: number) {
  if (y <= area.y + tiling.edge) return "top";
  if (x <= area.x + tiling.edge) return 0;
  if (x >= area.x + area.width - tiling.edge) return 1;
  return null;
}

/** Which workspace a window dragged to X is asking for: -1 left, 1 right, 0 none. */
export function edgeBand(area: Rectangle, x: number, width = 24): -1 | 0 | 1 {
  if (x <= area.x + width) return -1;
  if (x >= area.x + area.width - width) return 1;
  return 0;
}

export function divider(area: Rectangle, rightEdge: number, left?: Client, right?: Client) {
  const width = area.width - gap * 2 - innerGap;
  const min = Math.max(left?.minWidth || 1, width - (right?.maxWidth || Infinity));
  const max = Math.min(left?.maxWidth || Infinity, width - (right?.minWidth || 1));
  return Math.max(min, Math.min(max, rightEdge - area.x - gap)) / width;
}

interface Client {
  id: number; width: number; height: number;
  minWidth?: number; minHeight?: number; maxWidth?: number; maxHeight?: number;
  appId?: string; title?: string;
}

const AUXILIARY_APP_RE = /(?:xdg-desktop-portal|file[-_.]?chooser|polkit|pinentry|zenity|kdialog|ssh-askpass)/i;
const DIALOG_TITLE_RE = /\b(?:save\s+(?:file|as|changes)|open\s+file|choose\s+(?:file|folder|directory)|select\s+(?:file|folder|directory)|confirm(?:ation)?|unsaved\s+changes|exit\s+confirmation|quit\s+\w+\??|are\s+you\s+sure)\b/i;

/**
 * Whether CLIENT looks like a floating dialog, portal file chooser, confirmation
 * prompt, or compact HUD overlay that should never be auto-tiled or stretched
 * to full screen.
 */
export function isAuxiliaryClient(client: Pick<Client, "width" | "height" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight" | "appId" | "title">): boolean {
  const minW = client.minWidth || 0;
  const maxW = client.maxWidth || 0;
  const minH = client.minHeight || 0;
  const maxH = client.maxHeight || 0;
  const w = client.width || 0;
  const h = client.height || 0;

  // Fixed-size / non-resizable window along either axis
  if ((minW > 0 && maxW > 0 && minW === maxW) || (minH > 0 && maxH > 0 && minH === maxH)) {
    return true;
  }
  // Explicitly bounded compact/medium window
  if ((maxW > 0 && maxW <= 760) || (maxH > 0 && maxH <= 560)) {
    return true;
  }
  // Portal / file chooser / auth / dialog helper processes
  if (client.appId && AUXILIARY_APP_RE.test(client.appId)) {
    return true;
  }
  // Horizontal floating HUD strip / recording toolbar (wide and short)
  if (w >= 320 && h > 0 && h <= 140 && w / h >= 2.8) {
    return true;
  }
  // File save/open or exit confirmation dialogs that didn't set transient parent
  if (client.title && DIALOG_TITLE_RE.test(client.title)) {
    return true;
  }
  return false;
}

/** Clamp a floating box to the client's advertised min/max bounds (if any). */
function clampToClientBounds(box: Rectangle, client?: Client): Rectangle {
  if (!client) return box;
  let width = box.width;
  let height = box.height;
  if (client.maxWidth && client.maxWidth > 0) width = Math.min(width, client.maxWidth);
  if (client.maxHeight && client.maxHeight > 0) height = Math.min(height, client.maxHeight);
  if (client.minWidth && client.minWidth > 0) width = Math.max(width, client.minWidth);
  if (client.minHeight && client.minHeight > 0) height = Math.max(height, client.minHeight);
  return { ...box, width: Math.round(width), height: Math.round(height) };
}

type Placement = { box: Rectangle; tiled: boolean };
export function frame(state: State, id: number, placement: Placement, area: Rectangle,
  output: Pick<Rectangle, "width" | "height">, client?: Client): Placement {
  const mode = state.modes[id];
  const fixedBounds = client && ((client.maxWidth && client.maxWidth > 0 && client.maxWidth < area.width) ||
    (client.maxHeight && client.maxHeight > 0 && client.maxHeight < area.height));
  if (mode?.fullscreen && !fixedBounds) {
    return { box: { x: 0, y: 0, width: output.width, height: output.height }, tiled: false };
  }
  if (mode?.maximized && !fixedBounds && state.root[id] === id) {
    return { box: area, tiled: false };
  }
  return placement;
}

export function fit(box: Rectangle, area: Rectangle): Rectangle {
  const width = Math.min(box.width, area.width);
  const height = Math.min(box.height, area.height);
  return {
    x: Math.round(Math.max(area.x, Math.min(box.x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(box.y, area.y + area.height - height))),
    width: Math.round(width), height: Math.round(height),
  };
}

/** Assign by creation order, never by stacking order. Explicit geometry means floating. */
export function arrange(state: State, clients: readonly Client[], area: Rectangle, output: string, workspace: number, allowTiles = true) {
  const slots = allowTiles ? tiles(area, layoutIndex(state, output, workspace), state.splits[workspace]?.[output]) : [];
  const available = new Set(slots);
  const result: Record<number, Placement> = {};
  let offset = 0;
  const local = clients.filter(c =>
    state.monitor[c.id] === output &&
    state.owner[c.id] === workspace &&
    !state.docked?.[state.root[c.id] ?? c.id],
  );
  const priority = (id: number) => state.root[id] !== id ? 2 : !allowTiles || state.pinned[id] === undefined ? 1 : 0;
  for (const client of local.sort((a,b) => priority(a.id) - priority(b.id))) {
    const { id } = client;
    const saved = state.boxes[id];
    const dialog = state.root[id] !== id;
    const auxiliary = dialog || isAuxiliaryClient(client);
    const slot = !saved && (!auxiliary || state.pinned[id] !== undefined) && (allowTiles || state.pinned[id] !== undefined) ? slots.findIndex((rect, i) => {
      const { width, height } = rect;
      return available.has(rect) && (state.pinned[id] === undefined || state.pinned[id] === i) &&
      width >= (client.minWidth || 1) && height >= (client.minHeight || 1) &&
      width <= (client.maxWidth || Infinity) && height <= (client.maxHeight || Infinity);
    }) : -1;
    if (slot >= 0) {
      available.delete(slots[slot]);
      result[id] = { box: slots[slot], tiled: true };
      continue;
    }
    const fallbackBox = saved ?? state.floatingBackup?.[id]?.box;
    const rawW = Math.round(fallbackBox?.width ?? (client.width || 640));
    const rawH = Math.round(fallbackBox?.height ?? (client.height || 480));
    const clamped = clampToClientBounds({ x: 0, y: 0, width: rawW, height: rawH }, client);
    const width = clamped.width;
    const height = clamped.height;
    const anchor = dialog ? result[state.root[id]]?.box ?? area : area;
    const shift = auxiliary ? 0 : 24 * (offset++ % 6);
    const x = fallbackBox?.x ?? Math.round(anchor.x + (anchor.width - width) / 2) + shift;
    const y = fallbackBox?.y ?? Math.round(anchor.y + (anchor.height - height) / 2) + shift;
    result[id] = { box: fit({ x, y, width, height }, area), tiled: false };
  }
  return result;
}
