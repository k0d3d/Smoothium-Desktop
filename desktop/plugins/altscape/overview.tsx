import { useEffect, useMemo, useRef, useState } from "react";
import { Rect, Screen, Text, close as closeWindow, tween, useKeyboardGrab, type OutputInfo } from "smoothium";
import type { OverviewProps } from "../../shell/Plugins.js";
import {
  cells,
  isGridLayout,
  layouts,
  matches,
  neighbor,
  ordered,
  pickWorkspaceFocus,
  shortestTurn,
  type Direction,
  type Layout,
  type MonitorScope,
  type Scope,
} from "../../policy/altscape.js";
import { layoutOf, scopes } from "./motion.js";
import { AltscapeStage } from "./stage.js";

/**
 * The Desktop Overview composable contributed by Altscape. Super opens this
 * window layout using the selected Altscape layout, full spring physics,
 * and smooth entrance/exit transitions.
 */
export function OverviewProvider(props: OverviewProps) {
  const {
    output,
    outputs,
    keyboard,
    workspaces: ws,
    settings,
    tokens,
    Action,
    form,
    reduceMotion,
    close: closeOverview,
    toggle,
    setSetting,
    notify,
  } = props;

  const [layout, setLayout] = useState<Layout>(() => layoutOf(settings.layout));
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState(0);
  const [dropMonitorTarget, setDropMonitorTarget] = useState<OutputInfo | null>(null);
  const defaultScope: Scope = scopes.find((s) => s === settings.scope) ?? "all";
  const [scope, setScope] = useState<Scope>(defaultScope);
  const defaultMonitor: MonitorScope = settings.monitor === "current" ? "current" : "all";
  const [monitorScope, setMonitorScope] = useState<MonitorScope>(defaultMonitor);
  const desired = useRef<Layout | undefined>(undefined);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => () => clearTimeout(pending.current), []);
  useEffect(() => {
    if (desired.current && desired.current !== settings.layout) return;
    desired.current = undefined;
    setLayout(layoutOf(settings.layout));
  }, [settings.layout]);
  useEffect(() => {
    setScope(scopes.find((s) => s === settings.scope) ?? "all");
    setIndex(0);
    setTurn(0);
  }, [settings.scope]);
  useEffect(() => {
    setMonitorScope(settings.monitor === "current" ? "current" : "all");
    setIndex(0);
    setTurn(0);
  }, [settings.monitor]);

  function persist(key: string, value: string | number | boolean) {
    saving.current = saving.current.then(async () => {
      try {
        await setSetting(key, value);
      } catch {
        notify({ title: "Altscape", body: `Could not save ${key}` });
      }
    });
  }

  function change(next: Layout) {
    setLayout(next);
    desired.current = next;
    clearTimeout(pending.current);
    pending.current = setTimeout(() => {
      if (next === settings.layout) desired.current = undefined;
      else persist("layout", next);
    }, 240);
  }

  function cycle(delta: number) {
    change(layouts[(layouts.indexOf(layout) + delta + layouts.length) % layouts.length]);
  }

  const { clients: windows, aspect } = ws.windows();
  const stageAspect = monitorScope === "current" ? output.width / Math.max(1, output.height) : aspect;
  const shown = ordered(windows, ws.stack, ws.active, scope, monitorScope, output.name).filter((w) =>
    matches(w, query),
  );
  const n = shown.length;
  const selected = Math.max(0, Math.min(index, n - 1));
  const current = shown[selected];

  useEffect(() => setIndex((i) => Math.min(i, Math.max(0, n - 1))), [n]);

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
      const { width: W, height: H } = output;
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

  function visitWorkspace(id: number, edge: "first" | "last" = "first") {
    if (!ws.order.includes(id)) return;
    ws.visit(id);
    if (edge === "last") {
      const targetCount = ordered(windows, ws.stack, id, scope, monitorScope, output.name).filter((w) =>
        matches(w, query),
      ).length;
      const last = Math.max(0, targetCount - 1);
      setIndex(last);
      setTurn(last);
    } else {
      setIndex(0);
      setTurn(0);
    }
  }

  function search(value: string) {
    setQuery(value);
    setIndex(0);
    setTurn(0);
  }

  useKeyboardGrab(
    !keyboard
      ? null
      : ({ key, text, pressed, repeat, modifiers }) => {
          if (!pressed || repeat) return;
          if (key === "Escape") return query ? search("") : closeOverview();
          if (key === "Return" || key === "KP_Enter") return current && ws.activate(current.id);
          if (key === "Tab") return step(modifiers.includes("shift") ? -1 : 1);
          if (key === "ISO_Left_Tab") return step(-1);
          if (key === "Right") return moveDirection("right");
          if (key === "Left") return moveDirection("left");
          if (key === "Down") return moveDirection("down");
          if (key === "Up") return moveDirection("up");
          if (key === "Home") return selectIndex(0);
          if (key === "End") return selectIndex(Math.max(0, n - 1));
          if (key === "Delete") return current && closeWindow(current.id);
          if (key === "bracketleft" || key === "bracketright")
            return cycle(key === "bracketleft" ? -1 : 1);
          if (!query && /^[1-9]$/.test(key) && ws.order[Number(key) - 1])
            return visitWorkspace(ws.order[Number(key) - 1]);
          if (key === "BackSpace") return search(Array.from(query).slice(0, -1).join(""));
          if (
            text &&
            text >= " " &&
            !modifiers.includes("control") &&
            !modifiers.includes("logo") &&
            !modifiers.includes("alt")
          )
            search(query + text);
        },
  );

  function enterActiveWorkspace() {
    const candidates =
      monitorScope === "current"
        ? windows.filter((w) => w.monitor === output.name)
        : windows;
    const focusId =
      pickWorkspaceFocus(ws.active, current, candidates, ws.stack) ??
      pickWorkspaceFocus(ws.active, current, windows, ws.stack);
    if (focusId !== undefined) ws.activate(focusId);
    else closeOverview();
  }

  // Attach exit on <Screen> so unmounting Overview fades cleanly out at 120ms (§5.18).
  const screenExit = useMemo(
    () =>
      reduceMotion
        ? undefined
        : { opacity: 0, transition: tween(0.12, tokens.easing.exit) },
    [reduceMotion, tokens.easing.exit],
  );

  return (
    <>
      <Screen output={output.name} opacity={1} exit={screenExit}>
        <AltscapeStage
          mode="overview"
          width={output.width}
          height={output.height}
          windows={windows}
          shown={shown}
          aspect={stageAspect}
          workspaces={ws}
          layout={layout}
          scope={scope}
          monitorScope={monitorScope}
          monitorName={output.name}
          output={output}
          outputs={outputs}
          onDropMonitorChange={setDropMonitorTarget}
          query={query}
          selected={selected}
          turn={turn}
          settings={settings}
          tokens={tokens}
          Action={Action}
          form={form}
          reduceMotion={reduceMotion}
          onSelect={selectIndex}
          onStep={step}
          onActivate={(id = current?.id) => {
            if (id !== undefined) ws.activate(id);
          }}
          onClose={closeOverview}
          onBackdropClick={enterActiveWorkspace}
          onCycleLayout={cycle}
          onClearQuery={() => search("")}
          onSelectWorkspace={(id, _isEmptyLast, edge) => visitWorkspace(id, edge)}
          onToggleApps={toggle}
        />
      </Screen>
      {dropMonitorTarget && (
        <Screen output={dropMonitorTarget.name}>
          <Rect
            x={12}
            y={12}
            width={Math.max(40, dropMonitorTarget.width - 24)}
            height={Math.max(40, dropMonitorTarget.height - 24)}
            radius={tokens.radius.panel}
            fill={`${tokens.color.accent}18`}
            border={{ width: 3, color: tokens.color.accent }}
            interactive={false}
          >
            <Rect
              x={Math.round((Math.max(40, dropMonitorTarget.width - 24) - 240) / 2)}
              y={Math.round((Math.max(40, dropMonitorTarget.height - 24) - 48) / 2)}
              width={240}
              height={48}
              radius={tokens.radius.pill}
              fill={tokens.glassFill}
              blur={tokens.blur || undefined}
              border={{ width: 1, color: tokens.color.accent }}
              shadow={tokens.elevation.popup}
              interactive={false}
            >
              <Text
                y={14}
                width={240}
                align="center"
                {...tokens.type.label}
                weight={600}
                color={tokens.color.text}
                interactive={false}
              >
                Move to {dropMonitorTarget.name}
              </Text>
            </Rect>
          </Rect>
        </Screen>
      )}
    </>
  );
}
