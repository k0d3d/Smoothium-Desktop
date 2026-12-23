import { useEffect, useRef, useState, type ReactNode } from "react";
import { Group, Rect, Text, instant, scale, tween, usePersistentState, type OutputInfo, type StageDragEvent } from "smoothium";
import { FocusScope, ScrollView, TextField, useFocusable } from "smoothium/ui";
import { fitPanel, nest, parseField, shown, type Field, type Schema } from "../policy/settingsForm.js";
import { form, theme } from "../settings.js";
import { applyProfile, pluginCommand, pluginList, readSchema, resetProfile, type PluginRow } from "../system/profile.js";
import { border, blur, color, easing, elevation, glassFill, hairline, radius, space, type } from "../ui/tokens.js";
import { motionFor, popupReveal } from "../ui/motion.js";
import { SymbolIcon } from "./PanelParts.js";
import { reloadPlugins } from "./Plugins.js";

const sections = [
  ["theme", "Appearance", "actions/color-select"],
  ["panel", "Panel & Dock", "actions/view-app-grid"],
  ["tiling", "Tiling", "actions/view-grid"],
  ["switcher", "Switcher", "ui/focus-windows"],
  ["session", "Session", "actions/system-shutdown"],
  ["plugins", "Plugins", "mimetypes/application-x-addon"],
] as const;

const keyOf = (f: Field) => `${f.group}.${f.name}`;
const title = (s: string) => s.split("-").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const hoverMotion = theme.reduceMotion ? instant : tween(0.11, easing.snappy);
const thumbMotion = motionFor("snappy");

const labels: Record<string, string> = {
  accent: "Accent color", background: "Panel and dock color", language: "Design language",
  compact: "Compact layout", radius: "Corner radius (px)", ratios: "Column fractions",
  mode: "Default layout mode", defaultWidth: "Sliding column width", centerActive: "Center active column",
  visible: "Show dock", idleSeconds: "Lock after (seconds, 0 for never)", stayAwake: "Stay awake",
  terminal: "Default terminal", notificationsPosition: "Notification position",
};

function pluginIcon(id: string): string {
  if (id === "altscape") return "ui/focus-windows";
  if (id === "screenshot") return "devices/camera-photo";
  if (id === "kdeconnect") return "devices/phone";
  if (id === "workspaces") return "actions/view-grid";
  if (id === "clipboard") return "actions/edit-paste";
  if (id === "window-session") return "actions/document-save";
  if (id === "keystroke") return "actions/system-search";
  if (id === "recorder") return "devices/camera-video";
  if (id === "system-monitor") return "devices/computer";
  if (id === "smoothium-help") return "status/dialog-information";
  return "mimetypes/application-x-addon";
}

function formatShortcut(keys: string): string {
  return keys.split("+").map(k =>
    k === "LOGO" ? "Super" : k.length === 1 ? k.toUpperCase() : title(k.toLowerCase()),
  ).join(" + ");
}

function Button({x = 0, y = 0, width, height: customHeight, label, icon, active, disabled, press, toggle, nav, onHover}: {
  x?: number; y?: number; width: number; height?: number; label?: string; icon?: string; active?: boolean;
  disabled?: boolean; press: () => void; toggle?: boolean; nav?: boolean; onHover?: (hovered: boolean) => void;
}) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const focus = useFocusable({disabled, onKeyDown: e => {
    if (e.pressed && !e.repeat && ["Return", "space", "KP_Enter"].includes(e.key)) {
      press();
      return true;
    }
  }});
  const hasIconAndLabel = !!(icon && label);
  const height = customHeight ?? (toggle ? 28 : nav ? 40 : 32);
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;
  const fill = held ? color.surfacePressed
    : hover ? color.surfaceHover
    : toggle ? (active && form ? color.accent + "3F" : color.surfacePressed)
    : active ? activeFill
    : nav ? "transparent" : color.surface;
  const buttonRadius = toggle ? radius.pill : nav ? radius.container : radius.control;
  const showAccentBorder = focus.focusVisible || (active && !nav);
  return <Rect x={x} y={y} width={width} height={height} fill={fill}
    radius={buttonRadius}
    border={showAccentBorder ? {width: 1, color: color.accent} : toggle ? hairline : undefined}
    cursor={disabled ? "default" : "pointer"} opacity={disabled ? 0.45 : 1}
    transition={held ? instant : hoverMotion} transform={[scale(held && !theme.reduceMotion ? 0.97 : 1)]}
    onPointerEnter={() => { setHover(true); onHover?.(true); }}
    onPointerLeave={() => { setHover(false); setHeld(false); onHover?.(false); }}
    onPointerDown={e => {
      e.stopPropagation();
      if (!disabled) { focus.markPressed(); focus.focus("pointer"); setHeld(true); press(); }
    }}
    onPointerUp={() => setHeld(false)}>
    {icon && <SymbolIcon name={icon} target={height} size={nav ? 18 : 16} x={hasIconAndLabel ? 4 : 0} />}
    {nav && active && <Rect x={2} y={Math.round((height - 16) / 2)} width={3} height={16} radius={2}
      fill={color.accent} interactive={false} />}
    {label && <Text x={hasIconAndLabel ? (nav ? 38 : 32) : space.xs} y={Math.round(height / 2 - 8)}
      width={width - (hasIconAndLabel ? (nav ? 44 : 38) : space.sm)}
      align={hasIconAndLabel ? "start" : "center"} {...type.label} maxLines={1} interactive={false}
      color={nav && !active ? color.textSecondary : color.text}>{label}</Text>}
    {toggle && <Rect x={active ? width - 25 : 3} y={3} width={22} height={22} radius={radius.pill}
      transition={thumbMotion} fill={active ? color.accent : color.textSecondary} interactive={false} />}
  </Rect>;
}

function Entry({x, width, value, change, submit, mono, placeholder}: {
  x: number; width: number; value: string; change: (s: string) => void; submit?: (s: string) => void;
  mono?: boolean; placeholder?: string;
}) {
  return <Group x={x} width={width} height={32}>
    <TextField width={width} value={value} onChangeText={change} onSubmit={submit} placeholder={placeholder}
      style={({focused, hovered}) => ({height: 32, paddingX: space.sm, paddingY: 6, radius: radius.control,
        fill: hovered ? color.surfaceHover : color.surface, transition: hoverMotion,
        border: {width: 1, color: focused ? color.accent : color.borderSubtle}})}
      placeholderStyle={{...type.body, color: color.textSecondary}}
      textStyle={{...type.label, font: mono ? type.mono : type.ui, color: color.text}} />
  </Group>;
}

function PluginEntry({value, save, width, mono}: {
  value: string; save: (s: string) => void; width: number; mono?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <Entry x={0} width={width} value={draft} change={setDraft} submit={save} mono={mono} />;
}

function PluginStepper({value, min, max, disabled, save}: {
  value: number; min: number; max: number; disabled?: boolean; save: (s: string) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const step = max - min > 100 ? 10 : 1;
  function commit(raw: string) {
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed)) { setDraft(String(value)); return; }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    save(String(clamped));
  }
  return <>
    <Button width={32} label="−" disabled={disabled || value <= min}
      press={() => commit(String(Math.max(min, value - step)))} />
    <Entry x={36} width={76} value={draft} change={setDraft} submit={commit} mono />
    <Button x={116} width={32} label="+" disabled={disabled || value >= max}
      press={() => commit(String(Math.min(max, value + step)))} />
  </>;
}

function PluginListRow({plugin: p, y, width, busy, onOpen, onToggle}: {
  plugin: PluginRow; y: number; width: number; busy: boolean;
  onOpen: () => void; onToggle: () => void;
}) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const settingCount = Object.keys(p.settings ?? {}).length;
  const shortcutCount = Object.keys(p.shortcuts ?? {}).length;
  const parts = [p.system ? "Built-in" : "Local", p.version ? `v${p.version}` : p.id];
  if (p.error) parts.push(p.error);
  else if (p.reason && p.enabled) parts.push(p.reason);
  else if (settingCount) parts.push(`${settingCount} ${settingCount === 1 ? "setting" : "settings"}`);
  else if (shortcutCount) parts.push(`${shortcutCount} ${shortcutCount === 1 ? "shortcut" : "shortcuts"}`);
  else parts.push(p.active ? "Active" : "Disabled");
  const subtitle = parts.join(" · ");
  const hasWarning = !!p.error || !!(p.reason && p.enabled);

  const desc = p.description?.trim() || "Smoothium desktop plugin";

  return <Group y={y} width={width} height={76}>
    <Rect y={form ? 0 : 2} width={width} height={form ? 76 : 72}
      radius={form ? 0 : radius.container}
      fill={held ? color.surfacePressed : hover ? color.surfaceHover : form ? "transparent" : color.surface}
      transition={held ? instant : hoverMotion}
      cursor="pointer"
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => { setHover(false); setHeld(false); }}
      onPointerDown={() => { setHeld(true); onOpen(); }}
      onPointerUp={() => setHeld(false)}>
      {form && <Rect x={space.lg} width={width - 2 * space.lg} height={1} fill={color.borderSubtle} interactive={false} />}
      <Rect x={space.md} y={18} width={36} height={36} radius={radius.control}
        fill={p.active ? (form ? color.accent + "26" : color.surfacePressed) : color.surface}
        border={p.active ? {width: 1, color: color.border} : hairline} interactive={false}>
        <SymbolIcon name={pluginIcon(p.id)} target={36} size={18} />
      </Rect>
      <Text x={60} y={9} width={width - 168} {...type.label} maxLines={1} color={color.text} interactive={false}>
        {p.name}
      </Text>
      <Text x={60} y={29} width={width - 168} {...type.caption} maxLines={1}
        color={color.textSecondary} interactive={false}>
        {desc}
      </Text>
      <Text x={60} y={48} width={width - 168} {...type.micro} maxLines={1}
        color={hasWarning ? color.warning : color.textMuted} interactive={false}>
        {subtitle}
      </Text>
      <SymbolIcon name="actions/go-next" x={width - 36} y={20} target={32} size={16} />
    </Rect>
    <Group x={width - 96} y={24} width={48} height={28}>
      <Button toggle width={48} active={p.enabled} disabled={busy || !p.version} press={onToggle} />
    </Group>
  </Group>;
}

export function Settings({output, close, openHelp}: {
  output: OutputInfo; close: () => void; openHelp?: (section?: string) => void;
}) {
  const [uiState, setUiState] = usePersistentState("desktop.settings.ui", {
    page: 0, x: 0, y: 0, savedAt: 0,
  });
  const [justReloaded] = useState(() => uiState.savedAt > 0 && Date.now() - uiState.savedAt < 3000);
  const [schema, setSchema] = useState<Schema>();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const page = Math.max(0, Math.min(sections.length - 1, uiState.page));
  const setPage = (next: number) => setUiState(old => ({...old, page: next}));
  const [plugins, setPlugins] = useState<PluginRow[]>([]);
  const [selectedPlugin, setSelectedPlugin] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [path, setPath] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(() => justReloaded ? "Saved" : "");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<PluginRow | "reset">();
  const [hoveredNav, setHoveredNav] = useState<number | null>(null);
  const offset = {x: uiState.x, y: uiState.y};
  const setOffset = (next: {x: number; y: number}) => setUiState(old => ({...old, x: next.x, y: next.y}));
  const [draggingWin, setDraggingWin] = useState(false);
  const dragOrigin = useRef({x: 0, y: 0});

  function closeSheet() {
    setUiState({page: 0, x: 0, y: 0, savedAt: 0});
    close();
  }

  const [section, heading] = sections[page]!;
  const managing = section === "plugins";
  const activePlugin = managing && selectedPlugin ? plugins.find(p => p.id === selectedPlugin) ?? null : null;

  const width = Math.min(800, output.width - 2 * space.lg);
  const height = Math.min(640, output.height - 2 * space.lg);
  const baseX = Math.round((output.width - width) / 2);
  const baseY = Math.round((output.height - height) / 2);
  const x = Math.max(space.sm, Math.min(output.width - width - space.sm, baseX + offset.x));
  const y = Math.max(space.sm, Math.min(output.height - height - space.sm, baseY + offset.y));

  const rail = width >= 680 ? 196 : 64;
  const left = rail + space.xl;
  const inner = width - left - space.xl;
  const right = inner - space.lg;
  const fieldWidth = Math.min(208, Math.floor(inner * 0.45));
  const rows: ReactNode[] = [];
  let cursor = 0;

  function fail(e: unknown) {
    setError(String((e as {stderr?: string})?.stderr || (e instanceof Error ? e.message : e)).trim());
  }

  useEffect(() => {
    console.info("[settings] opened");
    void readSchema().then(s => {
      setValues(Object.fromEntries(s.fields.map(f => [keyOf(f), f.value])));
      setSchema(s);
    }).catch(fail);
    void pluginList().then(setPlugins).catch(() => {});
    return () => console.info("[settings] closed");
  }, []);

  async function registry(...args: string[]) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (args.length) await pluginCommand(...args);
      if (args[0] === "install") setPath("");
      reloadPlugins();
      setPlugins(await pluginList());
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  }

  function togglePlugin(p: PluginRow) {
    if (!p.enabled && p.native && !p.system) setConfirm(p);
    else void registry(p.enabled ? "disable" : "enable", p.id);
  }

  function change(key: string, value: unknown) {
    setError("");
    setNotice("");
    setValues(old => {
      const next = {...old, [key]: value};
      const keys = ["panel.size", "panel.iconSize", "panel.paddingStart", "panel.paddingEnd"];
      if (keys.includes(key)) {
        const numbers = keys.map(k => Number(next[k]));
        if (keys.every((k, i) => {
          const f = schema?.fields.find(item => keyOf(item) === k);
          return f && Number.isInteger(numbers[i]) && numbers[i]! >= f.min! && numbers[i]! <= f.max!;
        })) {
          const fitted = fitPanel(key.slice(6), numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!);
          keys.forEach((k, i) => { next[k] = fitted[i]; });
        }
      }
      return next;
    });
  }

  async function save(reset = false) {
    if (!schema || busy) return;
    setBusy(true);
    setError("");
    try {
      setUiState(old => ({...old, savedAt: Date.now()}));
      if (reset) await resetProfile();
      else {
        const parsed = {...values};
        for (const f of schema.fields) {
          const key = keyOf(f);
          if (typeof parsed[key] === "string") {
            try { parsed[key] = parseField(f, String(parsed[key])); }
            catch { throw Error(`${f.label}: invalid ${f.type}`); }
          }
        }
        await applyProfile(nest(parsed));
      }
      const fresh = await readSchema();
      setValues(Object.fromEntries(fresh.fields.map(f => [keyOf(f), f.value])));
      setSchema(fresh);
      setNotice(reset ? "Defaults restored" : "Saved");
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  }

  function group(name: string, heightPx: number, count?: number) {
    if (!heightPx) return;
    if (cursor) cursor += space.lg;
    rows.push(<Text key={"heading:" + name + ":" + cursor} y={cursor} {...type.title} color={color.text}>{name}</Text>);
    if (count !== undefined) {
      rows.push(<Text key={"count:" + name + ":" + cursor} x={inner - 64} y={cursor + 3} width={64} align="end"
        {...type.caption} font={type.mono} color={color.textMuted}>{count}</Text>);
    }
    cursor += 28;
    if (form) rows.push(<Rect key={"bg:" + name + ":" + cursor} y={cursor} width={inner} height={heightPx}
      radius={radius.container} fill={color.surface} interactive={false} />);
  }

  function row(key: string, label: string, control: ReactNode, extent: number, detail?: string) {
    rows.push(<Group key={key} y={cursor} width={inner} height={52}>
      {!form && <Rect width={inner} height={48} y={2} radius={radius.container} fill={color.surface} interactive={false} />}
      {form && <Rect x={space.lg} width={right - space.lg} height={1} fill={color.borderSubtle} interactive={false} />}
      <Text x={space.lg} y={detail ? 7 : 17} width={right - extent - 24} {...type.label} maxLines={1}
        color={color.text} interactive={false}>{label}</Text>
      {detail && <Text x={space.lg} y={27} width={right - extent - 24} {...type.caption}
        color={color.textSecondary} maxLines={1} interactive={false}>{detail}</Text>}
      <Group x={right - extent} y={10} width={extent} height={32}>{control}</Group>
    </Group>);
    cursor += 52;
  }

  function choiceBlock(key: string, label: string, choices: string[], current: string, disabled: boolean, onSelect: (v: string) => void, maxCols = 4) {
    const cols = Math.min(maxCols, choices.length);
    const gap = space.sm;
    const gridW = inner - 2 * space.lg;
    const cellW = Math.floor((gridW - gap * (cols - 1)) / cols);
    const numRows = Math.ceil(choices.length / cols);
    const blockH = 42 + numRows * 36 + space.md;
    rows.push(<Group key={key} y={cursor} width={inner} height={blockH}>
      {!form && <Rect width={inner} height={blockH - 4} y={2} radius={radius.container} fill={color.surface} interactive={false} />}
      {form && <Rect x={space.lg} width={right - space.lg} height={1} fill={color.borderSubtle} interactive={false} />}
      <Text x={space.lg} y={12} width={gridW - 110} {...type.label} maxLines={1} color={color.text} interactive={false}>
        {label}
      </Text>
      <Text x={space.lg + gridW - 110} y={13} width={110} align="end" {...type.caption} color={color.textSecondary}
        maxLines={1} interactive={false}>{title(current)}</Text>
      {choices.map((choice, idx) => {
        const col = idx % cols;
        const r = Math.floor(idx / cols);
        return <Button key={choice} x={space.lg + col * (cellW + gap)} y={38 + r * 36} width={cellW}
          label={title(choice)} active={choice === current} disabled={disabled} press={() => onSelect(choice)} />;
      })}
    </Group>);
    cursor += blockH;
  }

  const free = values["panel.edge"] === "free";
  const horizontal = free ? !!values["panel.horizontal"] : ["top", "bottom"].includes(String(values["panel.edge"]));

  function fields(name: string, keys: string[]) {
    const list = keys.map(key => schema?.fields.find(f => keyOf(f) === key)).filter((f): f is Field => !!f);
    const totalHeight = list.reduce((sum, f) => {
      if (f.choices && (f.choices.length > 5 || f.choices.some(c => c.length > 8))) {
        const cols = Math.min(3, f.choices.length);
        return sum + 42 + Math.ceil(f.choices.length / cols) * 36 + space.md;
      }
      return sum + 52;
    }, 0);
    group(name, totalHeight);
    for (const f of list) {
      const key = keyOf(f), value = values[key];
      const label = labels[f.name] ?? shown(f, horizontal);
      const set = (v: unknown) => change(key, v);
      if (f.type === "boolean") {
        row(key, label, <Button toggle width={48} y={2} active={!!value} press={() => set(!value)} />, 48);
      } else if (f.choices && (f.choices.length > 5 || f.choices.some(c => c.length > 8))) {
        choiceBlock(key, label, f.choices, String(value), false, v => set(v), 3);
      } else if (f.choices) {
        const choices = f.choices;
        const w = Math.min(92, Math.floor((inner - 160) / choices.length) - 4);
        row(key, label, choices.map((v, i) => <Button key={v} x={i * (w + 4)} width={w}
          active={v === value} label={title(v)} press={() => set(v)} />), choices.length * (w + 4) - 4);
      } else if (f.type === "integer") {
        const n = Number(value), low = f.min!, high = f.max!;
        row(key, label, <>
          <Button width={32} label="−" disabled={n <= low} press={() => set(Math.max(low, n - 1))} />
          <Entry x={36} width={76} value={String(value)} change={set} mono />
          <Button x={116} width={32} label="+" disabled={n >= high} press={() => set(Math.min(high, n + 1))} />
        </>, 148);
      } else {
        const text = Array.isArray(value) ? JSON.stringify(value) : String(value);
        const swatch = f.type === "color";
        row(key, label, <>
          {swatch && /^#[\da-f]{6}$/i.test(text) && <Rect x={4} y={4} width={24} height={24}
            radius={radius.pill} fill={text} border={border} />}
          <Entry x={swatch ? 36 : 0} width={fieldWidth - (swatch ? 36 : 0)}
            value={text} change={set} mono={swatch || f.type === "list"} />
        </>, fieldWidth, f.type === "list" ? "JSON list, from 0.05 to 0.95" : undefined);
      }
    }
  }

  const trimmedSearch = searchQuery.trim().toLowerCase();
  const isSearching = trimmedSearch.length > 0;

  if (isSearching) {
    const matchedFields = (schema?.fields ?? []).filter(f => {
      const label = (labels[f.name] ?? f.label ?? f.name).toLowerCase();
      const hay = `${label} ${f.name} ${f.group} ${f.label ?? ""}`.toLowerCase();
      return hay.includes(trimmedSearch);
    });
    const matchedPlugins = plugins.filter(p => {
      const settingLabels = Object.values(p.settings ?? {}).map(s => s.label).join(" ");
      const shortcutLabels = Object.values(p.shortcuts ?? {}).map(s => s[0]).join(" ");
      const hay = `${p.name} ${p.id} ${p.description ?? ""} ${settingLabels} ${shortcutLabels}`.toLowerCase();
      return hay.includes(trimmedSearch);
    });

    if (matchedFields.length > 0) {
      group("Settings", matchedFields.length * 52, matchedFields.length);
      for (const f of matchedFields) {
        const secIdx = Math.max(0, sections.findIndex(([id]) => id === (f.group === "dock" ? "panel" : f.group)));
        const secName = sections[secIdx]?.[1] ?? title(f.group);
        row(`search:field:${keyOf(f)}`, labels[f.name] ?? f.label,
          <Button width={92} label="Open" press={() => {
            setPage(secIdx);
            setSelectedPlugin(null);
            setSearchQuery("");
          }} />,
          92, secName);
      }
    }
    if (matchedPlugins.length > 0) {
      group("Plugins", matchedPlugins.length * 76, matchedPlugins.length);
      const pluginsPageIdx = sections.findIndex(([id]) => id === "plugins");
      for (const p of matchedPlugins) {
        rows.push(<PluginListRow key={`search:plugin:${p.id}`} plugin={p} y={cursor} width={inner} busy={busy}
          onOpen={() => {
            setPage(pluginsPageIdx >= 0 ? pluginsPageIdx : 5);
            setSelectedPlugin(p.id);
            setSearchQuery("");
            setError("");
          }}
          onToggle={() => togglePlugin(p)} />);
        cursor += 76;
      }
    }
    if (matchedFields.length === 0 && matchedPlugins.length === 0) {
      rows.push(<Rect key="search:empty" y={8} width={inner} height={80} radius={radius.container}
        fill={color.surface} border={hairline} interactive={false}>
        <Text y={22} width={inner} align="center" {...type.label} color={color.textSecondary} interactive={false}>
          No matching settings or plugins
        </Text>
        <Text y={44} width={inner} align="center" {...type.caption} color={color.textMuted} interactive={false}>
          Try searching for accent, dock, sliding, clipboard, recorder, or GPU
        </Text>
      </Rect>);
      cursor = 96;
    }
  } else if (section === "theme") {
    fields("Style", ["theme.language", "theme.glass", "theme.compact"]);
    fields("Colors", ["theme.accent", "theme.background"]);
    fields("Typography", ["theme.uiFont", "theme.monoFont"]);
    fields("Shape & motion", ["theme.radius", "theme.reduceMotion", "theme.slideMs"]);
  } else if (section === "panel") {
    fields("Position", ["panel.edge", ...(free ? ["panel.horizontal", "panel.x", "panel.y"] : ["panel.align", "panel.offset"]), "panel.rtl"]);
    fields("Dimensions", ["panel.size", "panel.iconSize", "panel.paddingStart", "panel.paddingEnd"]);
    fields("Spacing", ["panel.margin", "panel.windowGap"]);
    fields("Dock", ["dock.visible"]);
  } else if (!managing) {
    fields(section === "tiling" ? "Window placement" : section === "session" ? "Lock & notifications" : "Window previews",
      schema?.fields.filter(f => f.group === section).map(keyOf) ?? []);
  } else if (!activePlugin) {
    // Plugins master list: install bar + compact per-plugin entries that drill into dedicated views.
    rows.push(<Group key="install" height={32} width={inner}>
      <Entry x={0} width={inner - 100} value={path} change={setPath} placeholder="Plugin folder or example ID"
        submit={s => { if (s.trim()) void registry("install", s.trim()); }} />
      <Button x={inner - 92} width={92} label="Install" disabled={busy || !path.trim()}
        press={() => void registry("install", path.trim())} />
    </Group>);
    cursor = 44;
    if (plugins.length > 0) {
      group("Installed plugins", plugins.length * 76, plugins.length);
      for (const p of plugins) {
        rows.push(<PluginListRow key={p.id} plugin={p} y={cursor} width={inner} busy={busy}
          onOpen={() => { setSelectedPlugin(p.id); setError(""); }}
          onToggle={() => togglePlugin(p)} />);
        cursor += 76;
      }
    }
  } else {
    // Dedicated per-plugin configuration view.
    const p = activePlugin;
    if (p.description) {
      rows.push(<Rect key={`${p.id}:desc`} y={cursor} width={inner} height={54} radius={radius.container}
        fill={color.surface} border={hairline} interactive={false}>
        <Text x={space.md} y={10} width={inner - 2 * space.md} maxLines={2} {...type.body}
          color={color.textSecondary} interactive={false}>{p.description}</Text>
      </Rect>);
      cursor += 64;
    }
    const settings = Object.entries(p.settings ?? {});
    const shortcuts = Object.entries(p.shortcuts ?? {});
    const permissions = p.permissions?.join(", ") || "None";
    const contributes = p.contributes?.join(", ") || "None";
    const hasPanel = p.contributes?.includes("panel");
    const statusRows = 1 + (hasPanel ? 1 : 0) + (!p.system && p.version ? 1 : 0);
    group("Status", statusRows * 52);
    row(`${p.id}:enabled`, p.active ? "Enabled" : p.enabled ? "Inactive" : "Disabled",
      <Button toggle width={48} y={2} active={p.enabled} disabled={busy || !p.version}
        press={() => togglePlugin(p)} />,
      48, `${p.system ? "Built-in" : "Local"} · v${p.version ?? "?"}`);
    if (hasPanel) {
      const shownInPanel = p.showInPanel !== false;
      row(`${p.id}:panel`, "Show icon in panel",
        <Button toggle width={48} y={2} active={shownInPanel} disabled={busy}
          press={() => void registry("panel", p.id, shownInPanel ? "hide" : "show")} />,
        48, "Keep shortcuts and overview active even when hidden");
    }
    if (!p.system && p.version) {
      row(`${p.id}:update`, "Source installation",
        <Button width={148} label="Update from source" disabled={busy}
          press={() => void registry("update", p.id)} />, 148);
    }
    const diag = p.error || (p.reason && p.enabled ? p.reason : "");
    if (diag) {
      cursor += space.sm;
      rows.push(<Rect key={`${p.id}:diag`} y={cursor} width={inner} height={44} radius={radius.control}
        fill={color.surface} border={{width: 1, color: color.warning}} interactive={false}>
        <Text x={space.md} y={13} width={inner - 2 * space.md} maxLines={2} {...type.caption}
          color={color.warning} interactive={false}>{diag}</Text>
      </Rect>);
      cursor += 48;
    }

    if (settings.length > 0) {
      const settingsHeight = settings.reduce((sum, [, f]) => {
        if (f.choices && f.choices.length > 3) {
          const cols = Math.min(4, f.choices.length);
          return sum + 42 + Math.ceil(f.choices.length / cols) * 36 + space.md;
        }
        return sum + 52;
      }, 0);
      group("Settings", settingsHeight);
      for (const [name, f] of settings) {
        const value = p.values[name];
        const key = `${p.id}:${name}`;
        const set = (s: string) => void registry("set", p.id, name, s);
        if (f.type === "boolean") {
          row(key, f.label, <Button toggle width={48} y={2} active={!!value}
            disabled={busy} press={() => set(String(!value))} />, 48);
        } else if (f.choices && f.choices.length > 3) {
          choiceBlock(key, f.label, f.choices, String(value), busy, set);
        } else if (f.choices) {
          const choices = f.choices;
          const w = Math.min(88, Math.floor((inner - 180) / choices.length) - 4);
          row(key, f.label, choices.map((v, i) => <Button key={v} x={i * (w + 4)} width={w}
            active={v === String(value)} label={title(v)} disabled={busy} press={() => set(v)} />),
            choices.length * (w + 4) - 4);
        } else if (f.type === "integer") {
          row(key, f.label, <PluginStepper value={Number(value)} min={f.min ?? 0} max={f.max ?? 100}
            disabled={busy} save={set} />, 148);
        } else {
          row(key, f.label, <PluginEntry value={String(value)} save={set} width={fieldWidth} />, fieldWidth);
        }
      }
    }

    if (shortcuts.length > 0) {
      group("Shortcuts", shortcuts.length * 52);
      for (const [name, [description, keys]] of shortcuts) {
        const missing = p.unbound?.includes(name);
        const formatted = formatShortcut(keys);
        const pillW = Math.min(fieldWidth, Math.max(96, formatted.length * 8 + 24));
        row(`${p.id}:shortcut:${name}`, description,
          <Rect y={4} width={pillW} height={24} radius={radius.micro}
            fill={color.surfacePressed} border={missing ? {width: 1, color: color.warning} : hairline} interactive={false}>
            <Text y={4} width={pillW} align="center" {...type.caption} font={type.mono} maxLines={1}
              color={missing ? color.warning : color.text} interactive={false}>{formatted}</Text>
          </Rect>,
          pillW,
          missing ? "Unavailable" : p.bound?.includes(name) ? "Bound" : undefined);
      }
    }

    group("Capabilities & permissions", 104);
    row(`${p.id}:contributes`, "Contributes",
      <Text y={8} width={fieldWidth + 60} align="end" {...type.caption} font={type.mono} maxLines={1}
        color={color.textSecondary} interactive={false}>{contributes}</Text>, fieldWidth + 60);
    row(`${p.id}:permissions`, "Permissions",
      <Text y={8} width={fieldWidth + 60} align="end" {...type.caption} font={type.mono} maxLines={1}
        color={color.textSecondary} interactive={false}>{permissions}</Text>, fieldWidth + 60);
  }

  const viewport = height - 136;
  const reset = confirm === "reset";
  const scrollKey = isSearching ? `search:${trimmedSearch}` : activePlugin ? `plugin:${activePlugin.id}` : section;
  const navStartY = rail > 64 ? 104 : 68;

  function onHeaderDragStart() {
    setDraggingWin(true);
    dragOrigin.current = {x: x - baseX, y: y - baseY};
  }
  function onHeaderDrag(e: StageDragEvent) {
    setOffset({
      x: Math.round(dragOrigin.current.x + e.x),
      y: Math.round(dragOrigin.current.y + e.y),
    });
  }
  function onHeaderDragEnd() {
    setDraggingWin(false);
  }

  return <>
    <Rect {...(justReloaded ? {} : popupReveal(0.5, 0.5))} x={x} y={y} width={width} height={height} radius={radius.panel}
      fill={glassFill} blur={blur || undefined} border={border} shadow={elevation.popup} clip>
      <FocusScope onEscape={isSearching ? () => setSearchQuery("") : activePlugin ? () => { setSelectedPlugin(null); setError(""); } : closeSheet}>
        {/* Sidebar */}
        <Rect width={rail} height={height} fill={color.surface} interactive={false} />
        <Rect x={rail} width={1} height={height} fill={color.borderSubtle} interactive={false} />
        {/* Native draggable title bar across sidebar + content header */}
        <Rect width={width} height={60} fill="transparent" cursor={draggingWin ? "grabbing" : "grab"}
          draggable onDragStart={onHeaderDragStart} onDrag={onHeaderDrag} onDragEnd={onHeaderDragEnd} />
        {rail > 64 && <Text x={20} y={20} {...type.title} color={color.text} interactive={false}>Desktop Settings</Text>}
        {rail > 64 && (
          <Group x={12} y={56} width={rail - 24} height={32}>
            <Entry x={0} width={rail - 24} value={searchQuery} change={setSearchQuery} placeholder="Search…" />
            {isSearching && (
              <Rect x={rail - 48} y={5} width={22} height={22} radius={radius.micro} fill={color.surfaceHover}
                cursor="pointer" onPointerDown={e => { e.stopPropagation(); setSearchQuery(""); }}>
                <SymbolIcon name="ui/window-close" target={22} size={11} />
              </Rect>
            )}
          </Group>
        )}
        {sections.map(([id, label, icon], i) => (
          <Button key={id} nav icon={icon} label={rail > 64 ? label : undefined}
            x={12} y={navStartY + i * 44 + (id === "plugins" ? 18 : 0)} width={rail - 24}
            active={!isSearching && page === i}
            onHover={h => setHoveredNav(h ? i : cur => cur === i ? null : cur)}
            press={() => {
              setSearchQuery("");
              setPage(i);
              setSelectedPlugin(null);
              setError("");
              if (id === "plugins") void registry();
            }} />
        ))}
        <Rect x={20} y={navStartY + 5 * 44 + 6} width={rail - 40} height={1} fill={color.border} interactive={false} />

        {/* Header title / Plugin back navigation */}
        {isSearching ? (
          <Text x={left} y={20} width={inner - 48} maxLines={1} {...type.header} color={color.text}
            interactive={false}>Search results</Text>
        ) : activePlugin ? <>
          <Button x={left} y={14} width={96} height={32} icon="actions/go-previous" label="Plugins"
            press={() => { setSelectedPlugin(null); setError(""); }} />
          <Text x={left + 108} y={20} width={inner - 236} maxLines={1} {...type.header} color={color.text}
            interactive={false}>{activePlugin.name}</Text>
          {activePlugin.docPath && openHelp && (
            <Button x={width - 134} y={16} width={74} height={32} label="Docs"
              press={() => openHelp(`plugins:${activePlugin.id}`)} />
          )}
        </> : (
          <Text x={left} y={20} width={inner - 48} maxLines={1} {...type.header} color={color.text}
            interactive={false}>{heading}</Text>
        )}
        <Button x={width - 52} y={16} width={32} icon="ui/window-close" press={closeSheet} />

        {/* Scrollable page body */}
        <Group x={left} y={64} width={inner + 12} height={viewport}>
          <ScrollView key={scrollKey} width={inner + 12} height={viewport} bounces={false}
            contentStyle={{height: cursor + 12}}>
            <Group width={inner} height={cursor}>{rows}</Group>
          </ScrollView>
        </Group>

        {/* Collapsed sidebar tooltip */}
        {rail === 64 && hoveredNav !== null && (
          <Rect x={rail + 8} y={68 + hoveredNav * 44 + (sections[hoveredNav]![0] === "plugins" ? 20 : 0) + 6}
            width={136} height={28} radius={radius.control} fill={color.matte} border={border}
            shadow={elevation.popup} interactive={false}>
            <Text x={space.sm} y={6} width={120} {...type.caption} color={color.text} maxLines={1} interactive={false}>
              {sections[hoveredNav]![1]}
            </Text>
          </Rect>
        )}

        {/* Footer */}
        <Rect x={rail} y={height - 60} width={width - rail} height={1} fill={color.borderSubtle} interactive={false} />
        <Text x={left} y={height - 44} width={inner - (managing ? 112 : 208)} maxLines={2} {...type.caption}
          color={error ? color.warning : color.textSecondary} interactive={false}>
          {error || (busy ? "Working…" : managing
            ? (activePlugin ? "Changes apply immediately. Press Enter to save text." : "Select a plugin to configure it.")
            : !schema ? "Loading…"
            : schema.fields.some(f => values[keyOf(f)] !== f.value) ? "Unsaved changes" : notice)}
        </Text>
        {managing ? (
          <Button x={width - 116} y={height - 46} width={92} label="Refresh" disabled={busy}
            press={() => void registry()} />
        ) : <>
          <Button x={width - 216} y={height - 46} width={92} label="Reset…" disabled={!schema || busy}
            press={() => setConfirm("reset")} />
          <Button x={width - 116} y={height - 46} width={92} label="Save" active disabled={!schema || busy}
            press={() => void save()} />
        </>}
      </FocusScope>

      {/* Nested confirmation dialog stays modal over the Settings sheet */}
      {confirm && <FocusScope trap autoFocus onEscape={() => setConfirm(undefined)}>
        <Rect width={width} height={height} fill={color.base} opacity={0.7} onPointerDown={() => setConfirm(undefined)} />
        <Rect x={24} y={(height - 184) / 2} width={width - 48} height={184} radius={radius.container}
          fill={color.matte} border={border}>
          <Text x={24} y={20} {...type.title} width={width - 96} maxLines={1} color={color.text}>
            {reset ? "Reset desktop settings?" : `Trust ${confirm.name}?`}
          </Text>
          <Text x={24} y={56} width={width - 96} maxLines={3} {...type.body} color={color.textSecondary}>
            {reset ? "Restore the captured profile and discard unsaved changes?" :
              "Native plugins run code with full access to your desktop and files. Only enable code you trust."}
          </Text>
          <Button x={24} y={128} width={92} label="Cancel" press={() => setConfirm(undefined)} />
          <Button x={width - 232} y={128} width={160} label={reset ? "Restore defaults" : "Trust and enable"}
            press={() => {
              setConfirm(undefined);
              if (reset) void save(true);
              else void registry("enable", confirm.id, "--trust-native");
            }} />
        </Rect>
      </FocusScope>}
    </Rect>
  </>;
}
