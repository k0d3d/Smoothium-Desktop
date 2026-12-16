import { useEffect, useRef, useState } from "react";
import {
  Screen,
  close as closeWindow,
  useFocusedWindow,
  useKeyboardGrab,
  useModifiers,
} from "smoothium";
import { Icon } from "smoothium/ui";
import type { DesktopPlugin, OverlayProps } from "../../shell/Plugins.js";
import {
  cells,
  isGridLayout,
  layouts,
  matches,
  neighbor,
  ordered,
  shortestTurn,
  type Direction,
  type Layout,
  type MonitorScope,
  type Scope,
} from "../../policy/altscape.js";
import { effects, entrances, layoutOf, monitorScopes, scopes } from "./motion.js";
import { Gallery } from "./gallery.js";
import { OverviewProvider } from "./overview.js";
import { AltscapeStage } from "./stage.js";

function Switcher(props: OverlayProps) {
  const { outputs, target, blocked, subscribe, settings, workspaces: ws, Action, tokens, form } = props;
  const focused = useFocusedWindow();
  const modifiers = useModifiers();
  const held = useRef(false);
  const [open, setOpen] = useState(false);
  const [pinnedOutputName, setPinnedOutputName] = useState<string | null>(null);
  const activeTarget =
    (open && pinnedOutputName ? outputs.find((o) => o.name === pinnedOutputName) : null) ?? target;
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState(0);
  const [layout, setLayout] = useState<Layout>(() => layoutOf(settings.layout));
  const defaultScope = scopes.find((s) => s === settings.scope) ?? "all";
  const [scope, setScope] = useState<Scope>(defaultScope);
  const defaultMonitor: MonitorScope = settings.monitor === "current" ? "current" : "all";
  const [monitorScope, setMonitorScope] = useState<MonitorScope>(defaultMonitor);

  const activeOpen = open && !blocked;
  const { clients: windows, aspect } = activeOpen ? ws.windows() : { clients: [], aspect: 16 / 9 };
  const stageAspect =
    monitorScope === "current"
      ? activeTarget.width / Math.max(1, activeTarget.height)
      : aspect;
  const shown = ordered(windows, ws.stack, ws.active, scope, monitorScope, activeTarget.name).filter((w) =>
    matches(w, query),
  );
  const n = shown.length;
  const selected = Math.max(0, Math.min(index, n - 1));
  const current = shown[selected];

  function selectIndex(next: number) {
    const clamped = Math.max(0, Math.min(next, Math.max(0, n - 1)));
    setIndex(clamped);
    setTurn((t) => shortestTurn(t, clamped, n));
  }

  const step = (delta: number) => {
    if (n <= 0) return;
    const next = (selected + delta + n) % n;
    setIndex(next);
    setTurn((t) => shortestTurn(t, next, n));
  };

  function moveDirection(dir: Direction) {
    if (n <= 0) return;
    if (isGridLayout(layout) && current) {
      const { width: W, height: H } = activeTarget;
      const small = H < 560;
      const topY = 16 + 48 + 12 + (small ? 48 : 68);
      const padX = Math.max(tokens.space.xl, W * 0.05);
      const room = {
        x: padX,
        y: topY + tokens.space.lg,
        width: Math.max(120, W - padX * 2),
        height: Math.max(80, H - topY - tokens.space.lg - 44 - tokens.space.xl),
      };
      const spaces = ws.order.filter((id) => shown.some((w) => w.workspace === id));
      const cards = cells(
        shown,
        room,
        layout,
        Math.max(4, Number(settings.gap) || 12),
        Math.max(120, Number(settings.preview) || 240),
        selected,
        spaces,
        Boolean(settings.titles),
        stageAspect,
      );
      const next = neighbor(
        cards,
        shown.map((w) => w.id),
        current.id,
        dir,
      );
      if (next >= 0) {
        selectIndex(next);
        return;
      }
    }
    step(dir === "right" || dir === "down" ? 1 : -1);
  }

  const resetScope = (s: Scope) => {
    setScope(s);
    setIndex(0);
    setTurn(0);
  };

  const cancel = () => {
    held.current = false;
    setOpen(false);
    setPinnedOutputName(null);
    setQuery("");
  };

  const visit = (id: number) => {
    cancel();
    ws.visit(id);
  };

  function activate(id = current?.id) {
    cancel();
    if (id !== undefined) ws.activate(id);
  }

  const saving = useRef<Promise<void>>(Promise.resolve());
  function save(key: string, value: string | number | boolean) {
    saving.current = saving.current.then(async () => {
      try {
        await props.setSetting(key, value);
      } catch {
        props.notify({ title: "Altscape", body: `Could not save ${key}` });
      }
    });
  }

  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const desired = useRef<Layout | undefined>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);

  function change(next: Layout) {
    setLayout(next);
    desired.current = next;
    clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      if (next === settings.layout) desired.current = undefined;
      else save("layout", next);
    }, 240);
  }

  function cycle(delta: number) {
    change(layouts[(layouts.indexOf(layout) + delta + layouts.length) % layouts.length]);
  }

  function nextScope() {
    const next: Scope =
      typeof scope === "number" ? "all" : scopes[(scopes.indexOf(scope) + 1) % scopes.length];
    resetScope(next);
    if (typeof next === "string") save("scope", next);
  }

  function nextMonitorScope() {
    const next: MonitorScope = monitorScope === "current" ? "all" : "current";
    setMonitorScope(next);
    setIndex(0);
    setTurn(0);
    save("monitor", next);
  }

  useEffect(() => {
    if (desired.current && desired.current !== settings.layout) return;
    desired.current = undefined;
    setLayout(layoutOf(settings.layout));
  }, [settings.layout]);

  useEffect(() => resetScope(defaultScope), [defaultScope]);
  useEffect(() => {
    setMonitorScope(defaultMonitor);
    setIndex(0);
    setTurn(0);
  }, [defaultMonitor]);
  useEffect(() => {
    if (blocked) cancel();
  }, [blocked]);
  useEffect(() => {
    if (scope && typeof scope === "number" && !ws.order.includes(scope)) resetScope("all");
  }, [scope, ws.order]);
  useEffect(() => setIndex((i) => Math.min(i, Math.max(0, n - 1))), [n]);

  useEffect(() =>
    subscribe((key) => {
      if (blocked) return;
      if (key.startsWith("option:")) {
        const name = key.slice(7);
        const value = settings[name];
        const choices: readonly (string | number | boolean)[] =
          name === "motion"
            ? effects
            : name === "speed"
              ? [100, 140, 180, 240, 320, 450]
              : name === "scope"
                ? scopes
                : name === "monitor"
                  ? monitorScopes
                  : typeof value === "boolean"
                    ? [true, false]
                    : entrances;
        save(name, choices[(choices.indexOf(value) + 1) % choices.length]);
        return;
      }
      const fromGallery = key.startsWith("layout:");
      if (fromGallery) change(layoutOf(key.slice(7)));
      if (open) {
        step(key === "previous" ? -1 : 1);
        return;
      }
      // A tap can finish before the overlay mounts. Use the action source rather
      // than inferring shortcut ownership from the current modifier snapshot.
      held.current = key === "open" || key === "previous";
      const list = ordered(
        ws.windows().clients,
        ws.stack,
        ws.active,
        defaultScope,
        defaultMonitor,
        target.name,
      );
      const first = list.findIndex((w) => w.id === focused);
      const startIndex =
        key === "previous" ? Math.max(0, list.length - 1) : first === 0 && list.length > 1 ? 1 : 0;
      setIndex(startIndex);
      setTurn(startIndex);
      setScope(defaultScope);
      setMonitorScope(defaultMonitor);
      setQuery("");
      setPinnedOutputName(target.name);
      setOpen(true);
    }),
  );

  useEffect(() => {
    if (open && !blocked && held.current && !modifiers.includes("alt")) {
      held.current = false;
      if (settings["switch-on-release"]) activate();
    }
  }, [open, blocked, modifiers]);

  useKeyboardGrab(
    activeOpen
      ? (event) => {
          const { key, text, modifiers: down } = event;
          if (!event.pressed || event.repeat) return;
          if (key === "Escape") {
            if (query) {
              setQuery("");
              selectIndex(0);
            } else {
              cancel();
            }
            return;
          }
          if (key === "Return" || key === "KP_Enter" || (key === "space" && !query)) return activate();
          if (key === "Tab") return step(down.includes("shift") ? -1 : 1);
          if (key === "ISO_Left_Tab") return step(-1);
          if (key === "Right") return moveDirection("right");
          if (key === "Left") return moveDirection("left");
          if (key === "Down") return moveDirection("down");
          if (key === "Up") return moveDirection("up");
          if (key === "Home") return selectIndex(0);
          if (key === "End") return selectIndex(Math.max(0, n - 1));
          if (key === "Delete") {
            if (current) closeWindow(current.id);
            return;
          }
          if (key === "bracketleft" || key === "bracketright")
            return cycle(key === "bracketleft" ? -1 : 1);
          if (key === "F2") return nextScope();
          if (key === "F3") return nextMonitorScope();
          if (!query && /^[1-9]$/.test(key) && ws.order[Number(key) - 1])
            return visit(ws.order[Number(key) - 1]);
          if (key === "BackSpace") {
            setQuery((q) => Array.from(q).slice(0, -1).join(""));
            setIndex(0);
            setTurn(0);
            return;
          }
          if (text && text >= " " && !down.includes("control") && !down.includes("logo")) {
            setQuery((q) => q + text);
            setIndex(0);
            setTurn(0);
          }
        }
      : null,
  );

  // Keep <Screen> mounted so removing <AltscapeStage> triggers Smoothium's
  // compositor-side exit transitions instead of destroying the subtree immediately.
  return (
    <Screen output={activeTarget.name}>
      {activeOpen && (
        <AltscapeStage
          mode="switcher"
          width={activeTarget.width}
          height={activeTarget.height}
          windows={windows}
          shown={shown}
          aspect={stageAspect}
          workspaces={ws}
          layout={layout}
          scope={scope}
          monitorScope={monitorScope}
          monitorName={activeTarget.name}
          query={query}
          selected={selected}
          turn={turn}
          settings={settings}
          tokens={tokens}
          Action={Action}
          form={form}
          reduceMotion={props.reduceMotion}
          onSelect={selectIndex}
          onStep={step}
          onActivate={activate}
          onClose={cancel}
          onCycleLayout={cycle}
          onClearQuery={() => {
            setQuery("");
            selectIndex(0);
          }}
          onSelectWorkspace={(id, isEmptyLast) => (isEmptyLast || scope === id ? visit(id) : resetScope(id))}
        />
      )}
    </Screen>
  );
}

const plugin: DesktopPlugin = {
  api: 1,
  nativeShortcuts: true,
  render: Switcher,
  overview: { render: OverviewProvider },
  face: {
    render: ({ size, tokens }) => {
      const glyph = Math.min(tokens.icons.control, Math.max(14, size - 14));
      const at = Math.round((size - glyph) / 2);
      return (
        <Icon
          src="/usr/share/icons/Adwaita/symbolic/actions/view-dual-symbolic.svg"
          size={glyph}
          x={at}
          y={at}
          tint={tokens.color.text}
          interactive={false}
        />
      );
    },
  },
  sheet: { render: Gallery, height: 500 },
};

export default plugin;
