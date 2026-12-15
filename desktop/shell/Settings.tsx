// Desktop Settings, drawn by Smoothium itself in the shell's design language.
// The profile schema, defaults and validation stay in scripts/desktop-config,
// so the CLI and this sheet cannot disagree about a valid profile.
import { useEffect, useState, type ReactNode } from "react";
import { Group, Rect, Screen, Text, instant, scale, tween, useKeyboardGrab, type OutputInfo } from "smoothium";
import { FocusScope, ScrollView, useFocusable } from "smoothium/ui";
import { fitPanel, nest, parseField, shown, type Field, type Schema } from "../policy/settingsForm.js";
import { form } from "../settings.js";
import { notify } from "../system/notifications.js";
import {
  applyProfile, pluginCommand, pluginList, readSchema, resetProfile, type PluginRow,
} from "../system/profile.js";
import { border, blur, color, easing, elevation, glassFill, radius, space, type as typography } from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

type Tab = "desktop" | "plugins";
const keyOf = (field: {group: string; name: string}) => `${field.group}.${field.name}`;
const controlWidth = 292;

/** A 32px action: surface at rest, hover wash, instant press, focus rim only. */
function Control({x, y, width, label, active, danger, disabled, press}: {
  x: number; y: number; width: number; label: string;
  active?: boolean; danger?: boolean; disabled?: boolean; press: () => void;
}) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const focus = useFocusable({disabled, onKeyDown: event => {
    if (event.pressed && !event.repeat && ["Return", "space", "KP_Enter"].includes(event.key)) {
      press();
      return true;
    }
  }});
  const fill = held ? color.surfacePressed : hover ? color.surfaceHover :
    active ? form ? color.accent + "5C" : color.surfacePressed : color.surface;
  return <Rect x={x} y={y} width={width} height={32} radius={radius.control} fill={fill}
    border={focus.focusVisible || active ? {width: 1, color: color.accent} : {width: 1, color: color.border}}
    opacity={disabled ? 0.4 : 1} cursor={disabled ? "default" : "pointer"}
    transition={held ? instant : tween(0.12, easing.snappy)}
    onPointerEnter={() => setHover(true)} onPointerLeave={() => { setHover(false); setHeld(false); }}
    onPointerDown={() => { if (!disabled) { setHeld(true); press(); } }}
    onPointerUp={() => setHeld(false)}>
    <Group width={width} height={32} transform={[scale(held ? 0.97 : 1)]}
      transition={held ? instant : tween(0.12, easing.snappy)}>
      <Text width={width} y={8} align="center" maxLines={1} {...typography.label}
        color={danger ? color.danger : color.text} interactive={false}>{label}</Text>
    </Group>
  </Rect>;
}

/** The state is a small accent thumb and rim, never a large accent plate. */
function Toggle({x, y, value, press}: {x: number; y: number; value: boolean; press: () => void}) {
  const [hover, setHover] = useState(false);
  const focus = useFocusable({onKeyDown: event => {
    if (event.pressed && !event.repeat && ["Return", "space", "KP_Enter"].includes(event.key)) {
      press();
      return true;
    }
  }});
  return <Rect x={x} y={y} width={46} height={26} radius={radius.pill}
    fill={hover ? color.surfaceHover : value && form ? color.accent + "5C" : color.surfacePressed}
    border={focus.focusVisible || value ? {width: 1, color: color.accent} : {width: 1, color: color.border}}
    cursor="pointer" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
    onPointerDown={press}>
    <Rect x={value ? 23 : 3} y={3} width={20} height={20} radius={radius.pill}
      fill={value ? color.accent : color.text} interactive={false}/>
  </Rect>;
}

/** An inset row: grid spacing, control radius 8, hover and focus state. */
function RowBox({x, y, width, children, active, press, text, onClick}: {
  x: number; y: number; width: number; children: ReactNode;
  active?: boolean; press?: () => void; text?: boolean; onClick?: () => void;
}) {
  const [hover, setHover] = useState(false);
  const focus = useFocusable({disabled: !press && !text, onKeyDown: event => {
    if (event.pressed && !event.repeat && ["Return", "space", "KP_Enter"].includes(event.key)) {
      onClick?.();
      return true;
    }
  }});
  return <Rect x={x} y={y} width={width} height={32} radius={radius.control}
    fill={text ? color.surface : hover ? color.surfaceHover : color.surface}
    border={focus.focusVisible || active ? {width: 1, color: color.accent} :
      text ? {width: 1, color: color.borderSubtle} : undefined}
    cursor={text ? "text" : press ? "pointer" : "default"}
    onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
    onPointerDown={press ?? onClick}>
    {children}
  </Rect>;
}

interface Props { output: OutputInfo; close: () => void }

export function Settings({output, close}: Props) {
  const [schema, setSchema] = useState<Schema | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [tab, setTab] = useState<Tab>("desktop");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("Loading settings…");
  const [plugins, setPlugins] = useState<PluginRow[]>([]);
  const [confirm, setConfirm] = useState<string | null>(null);

  const width = Math.min(760, output.width - 2 * space.xl);
  const height = Math.min(700, output.height - 2 * space.xl);
  const x = Math.round((output.width - width) / 2);
  const y = Math.round((output.height - height) / 2);
  const inner = width - 2 * space.md;
  const controlX = inner - controlWidth;

  useEffect(() => {
    let alive = true;
    console.info("[settings] opened");
    void readSchema().then(next => {
      if (!alive) return;
      setSchema(next);
      setValues(Object.fromEntries(next.fields.map(field => [keyOf(field), field.value])));
      setStatus("Changes apply when saved. Reset restores the captured values.");
    }).catch(error => { if (alive) setStatus(`Settings unavailable: ${error}`); });
    void refreshPlugins();
    return () => { alive = false; console.info("[settings] closed"); };
  }, []);

  useKeyboardGrab(editing ? ({key, text, pressed, modifiers}) => {
    if (!pressed) return;
    if (key === "Escape") { setEditing(null); return; }
    if (key === "Return") { commitEdit(); return; }
    if (key === "BackSpace") { setDraft(current => current.slice(0, -1)); return; }
    if (text && text >= " " && !modifiers.some(modifier => modifier !== "shift"))
      setDraft(current => current + text);
  } : null);

  function applyValue(key: string, value: unknown) {
    setValues(old => {
      const next = {...old, [key]: value};
      if (key.startsWith("panel.")) {
        const get = (name: string) => Number(next[`panel.${name}`] ?? 0);
        if (["size", "iconSize", "paddingStart", "paddingEnd"].some(name => key === `panel.${name}`)) {
          const [size, icon, start, end] = fitPanel(key.slice(6), get("size"), get("iconSize"),
            get("paddingStart"), get("paddingEnd"));
          next["panel.size"] = size;
          next["panel.iconSize"] = icon;
          next["panel.paddingStart"] = start;
          next["panel.paddingEnd"] = end;
        }
      }
      return next;
    });
  }

  function beginEdit(key: string) {
    setEditing(key);
    setDraft(String(values[key] ?? ""));
  }

  function commitEdit() {
    if (!editing) return;
    try {
      if (editing === "install") {
        const path = draft.trim();
        setEditing(null);
        if (path) void runPlugin("install", path);
        return;
      }
      if (editing.startsWith("plugin:")) {
        const [, id, name] = editing.split(":");
        const field = plugins.find(plugin => plugin.id === id)?.settings[name!];
        setEditing(null);
        if (!field) return;
        const parsed = parseField({type: field.type as Field["type"]}, draft);
        void runPlugin("set", id!, name!, typeof parsed === "string" ? JSON.stringify(parsed) : String(parsed));
        return;
      }
      const field = schema?.fields.find(item => keyOf(item) === editing);
      if (!field) { setEditing(null); return; }
      applyValue(editing, parseField(field, draft));
      setStatus("Save to apply changes.");
      setEditing(null);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }

  async function save() {
    try {
      await applyProfile(nest(values));
      setStatus("Saved. Applied to the desktop.");
      notify({title: "Desktop settings saved", body: "Changes applied without a restart"}, {always: true});
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }

  async function resetDefaults() {
    try {
      await resetProfile();
      const fresh = await readSchema();
      setSchema(fresh);
      setValues(Object.fromEntries(fresh.fields.map(field => [keyOf(field), field.value])));
      setStatus("Captured values restored in the form. Save to apply.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }

  async function refreshPlugins() {
    try { setPlugins(await pluginList()); }
    catch (error) { setStatus(error instanceof Error ? error.message : String(error)); }
  }

  async function runPlugin(...args: string[]) {
    try {
      const text = await pluginCommand(...args);
      setStatus(text.trim().split("\n")[0] || "Done");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
    await refreshPlugins();
  }

  function toggle(plugin: PluginRow, on: boolean) {
    if (on && plugin.native && !plugin.system) { setConfirm(plugin.id); return; }
    void runPlugin(on ? "enable" : "disable", plugin.id);
  }

  const horizontal = ["top", "bottom"].includes(String(values["panel.edge"])) ||
    Boolean(values["panel.horizontal"]);

  let cursor = 0;
  const rows: ReactNode[] = [];
  for (const group of schema?.groups ?? []) {
    rows.push(<Text key={`title:${group.name}`} x={0} y={cursor} width={inner} maxLines={1}
      {...typography.title} color={color.text} interactive={false}>{group.label}</Text>);
    cursor += 32;
    const fields = group.fields.map(name => schema!.fields.find(
      field => field.group === group.name && field.name === name)).filter(Boolean) as Field[];
    if (form) rows.push(<Rect key={`group:${group.name}`} x={0} y={cursor - 4} width={inner}
      height={fields.length * 44 + 4} radius={radius.container} fill={color.surface} interactive={false}/>);
    for (const field of fields) {
      const key = keyOf(field);
      const value = values[key];
      const at = cursor;
      const label = <Text x={space.sm} y={at + 9} width={controlX - space.md} maxLines={1}
        {...typography.label} color={color.textSecondary} interactive={false}>{shown(field, horizontal)}</Text>;
      let control: ReactNode;
      if (field.type === "boolean") {
        control = <Toggle x={inner - 46} y={at + 3} value={!!value} press={() => applyValue(key, !value)}/>;
      } else if (field.type === "choice") {
        const choices = field.choices ?? [];
        control = <RowBox x={controlX} y={at} width={controlWidth} press={() =>
          applyValue(key, choices[(choices.indexOf(String(value)) + 1) % choices.length])}>
          <Text x={space.sm} y={8} width={controlWidth - 2 * space.sm} maxLines={1}
            {...typography.label} color={color.text} interactive={false}>{String(value)}</Text>
          <Text x={controlWidth - space.lg} y={8} width={space.md} align="center"
            {...typography.caption} color={color.textMuted} interactive={false}>›</Text>
        </RowBox>;
      } else if (field.type === "integer" || field.type === "number") {
        const number = Number(value);
        const low = field.min ?? -32768, high = field.max ?? 32768;
        const step = ["size", "iconSize", "windowGap"].includes(field.name) ? 2 : 1;
        control = <>
          <Control x={controlX} y={at} width={32} label="−"
            press={() => applyValue(key, Math.max(low, number - step))}/>
          <RowBox x={controlX + 40} y={at} width={controlWidth - 148} text
            onClick={() => beginEdit(key)}>
            <Text x={space.sm} y={8} width={controlWidth - 164} maxLines={1}
              {...typography.label} font={typography.mono} color={color.text} interactive={false}>
              {editing === key ? draft : String(value)}</Text>
          </RowBox>
          <Control x={inner - 32} y={at} width={32} label="+"
            press={() => applyValue(key, Math.min(high, number + step))}/>
          <Text x={controlX + 40} y={at + 32} width={controlWidth - 148} maxLines={1}
            {...typography.micro} font={typography.mono} color={color.textMuted} interactive={false}>
            {field.type === "integer" ? `${field.min} – ${field.max}` : ""}</Text>
        </>;
      } else {
        control = <RowBox x={controlX} y={at} width={controlWidth} text onClick={() => beginEdit(key)}>
          <Text x={space.sm} y={8} width={controlWidth - 2 * space.sm} maxLines={1}
            {...typography.label} font={field.type === "list" ? typography.mono : typography.ui}
            color={color.text} interactive={false}>
            {editing === key ? draft : field.type === "list" ? JSON.stringify(value) : String(value ?? "")}</Text>
        </RowBox>;
      }
      rows.push(<Group key={key}>{label}{control}</Group>);
      cursor += 44;
    }
    cursor += space.md;
  }

  let pluginCursor = 0;
  const pluginRows: ReactNode[] = [];
  pluginRows.push(<Group key="plugins:title" y={pluginCursor}>
    <Text x={0} y={0} width={inner - 96} {...typography.title} color={color.text} interactive={false}>Plugins</Text>
    <Control x={inner - 80} y={0} width={80} label="Refresh" press={() => void refreshPlugins()}/>
  </Group>);
  pluginCursor += 44;
  pluginRows.push(<Text key="plugins:hint" x={0} y={pluginCursor} width={inner} maxLines={1}
    {...typography.label} color={color.textSecondary} interactive={false}>
    {plugins.length ? `${plugins.length} installed · changes apply at once` : "No plugins found"}</Text>);
  pluginCursor += 36;
  pluginRows.push(editing === "install" ? <Group key="plugins:install" y={pluginCursor}>
    <RowBox x={0} y={0} width={inner} text>
      <Text x={space.sm} y={8} width={inner - 2 * space.sm} maxLines={1} {...typography.label}
        color={color.text} interactive={false}>{draft || "Type a folder path and press Enter"}</Text>
    </RowBox>
  </Group> : <Control key="plugins:install" x={0} y={pluginCursor} width={inner}
    label="Install from folder · type a path" press={() => { setEditing("install"); setDraft(""); }}/>);
  pluginCursor += 48;
  for (const plugin of plugins) {
    const at = pluginCursor;
    const reason = plugin.error || (plugin.enabled ? plugin.reason : "Disabled");
    pluginRows.push(<Group key={plugin.id} y={at}>
      <Rect x={0} y={0} width={inner} height={84} radius={radius.container} fill={color.surface}
        border={reason === "enabled" ? {width: 1, color: color.accent} : undefined} interactive={false}>
        <Text x={space.md} y={space.sm} width={inner - 96} maxLines={1} {...typography.label}
          color={color.text} interactive={false}>{plugin.name} · {plugin.version}</Text>
        <Text x={space.md} y={32} width={inner - 80} maxLines={2} {...typography.caption}
          color={reason === "enabled" ? color.success : color.textMuted} interactive={false}>
          {reason === "enabled" ? `${plugin.system ? "Built-in" : "User"} · ${(plugin.contributes ?? []).join(", ")}` : reason}
        </Text>
        <Text x={space.md} y={60} width={inner - 80} maxLines={1} {...typography.micro}
          font={typography.mono} color={color.textMuted} interactive={false}>
          {`Bound: ${plugin.bound?.join(", ") || "none"}`}</Text>
      </Rect>
      <Toggle x={inner - 54} y={4} value={plugin.enabled} press={() => toggle(plugin, !plugin.enabled)}/>
    </Group>);
    pluginCursor += 92;
    const permissions = plugin.permissions ?? [];
    if (permissions.length) {
      pluginRows.push(<Text key={`${plugin.id}:perms`} x={space.md} y={pluginCursor}
        width={inner - space.xl} maxLines={1} {...typography.micro} color={color.textMuted} interactive={false}>
        {`Permissions: ${permissions.join(", ")}`}</Text>);
      pluginCursor += 22;
    }
    for (const [name, field] of Object.entries(plugin.settings ?? {})) {
      const key = `plugin:${plugin.id}:${name}`;
      const at = pluginCursor;
      pluginRows.push(<Group key={key} y={at}>
        <Text x={space.md} y={8} width={controlX - space.md} maxLines={1} {...typography.label}
          color={color.textSecondary} interactive={false}>{field.label}</Text>
        <RowBox x={controlX} y={0} width={controlWidth} text onClick={() => { setEditing(key); setDraft(String((plugin.values ?? {})[name])); }}>
          <Text x={space.sm} y={8} width={controlWidth - 2 * space.sm} maxLines={1}
            {...typography.label} color={color.text} interactive={false}>
            {editing === key ? draft : String((plugin.values ?? {})[name])}</Text>
        </RowBox>
      </Group>);
      pluginCursor += 44;
    }
    pluginCursor += space.sm;
  }

  const contentHeight = tab === "desktop" ? cursor : pluginCursor;

  return <Screen output={output.name}>
    <Rect width={output.width} height={output.height} fill={color.base} opacity={0.7} onPointerDown={close}/>
    <Rect {...popupReveal(0.5, 0.5)} x={x} y={y} width={width} height={height} radius={radius.panel}
      fill={glassFill} blur={blur || undefined} border={border} shadow={elevation.popup} clip>
      <FocusScope trap onEscape={close}>
        <Text x={space.md} y={space.md + 2} width={inner - 96} maxLines={1}
          {...typography.header} color={color.text} interactive={false}>Desktop Settings</Text>
        <Control x={inner - 44} y={space.md} width={32} label="×" press={close}/>
        <Group x={space.md} y={52}>
          <Control x={0} y={0} width={112} label="Desktop" active={tab === "desktop"}
            press={() => { setTab("desktop"); setEditing(null); }}/>
          <Control x={120} y={0} width={112} label="Plugins" active={tab === "plugins"}
            press={() => { setTab("plugins"); setEditing(null); void refreshPlugins(); }}/>
        </Group>
        <Rect x={0} y={92} width={width} height={1} fill={color.borderSubtle} interactive={false}/>
        <Rect x={space.md} y={96} width={inner} height={height - 148}>
          <ScrollView width={inner} height={height - 148} bounces={false}
            contentStyle={{height: contentHeight + space.md}}>
            <Group width={inner} height={contentHeight}>
              {tab === "desktop" ? rows : pluginRows}
            </Group>
          </ScrollView>
        </Rect>
        <Rect x={0} y={height - 52} width={width} height={1} fill={color.borderSubtle} interactive={false}/>
        <Text x={space.md} y={height - 36} width={inner - 284} maxLines={1}
          {...typography.caption} color={color.textSecondary} interactive={false}>
          {tab === "plugins" && status.startsWith("Changes apply")
            ? "Plugin switches apply at once; text fields commit with Enter."
            : status}</Text>
        {tab === "desktop" ? <>
          <Control x={inner - 272} y={height - 44} width={80} label="Reset" press={() => void resetDefaults()}/>
          <Control x={inner - 184} y={height - 44} width={80} label="Save" press={() => void save()}/>
        </> : null}
        <Control x={inner - 80} y={height - 44} width={64} label="Done" press={close}/>
      </FocusScope>
    </Rect>
    {confirm && <Rect x={x + space.md} y={y + height / 2 - 96} width={width - 2 * space.md} height={192}
      radius={radius.container} fill={color.matte} border={border} shadow={elevation.popup}>
      <Text x={space.lg} y={space.lg} width={width - 120} {...typography.title}
        color={color.text} interactive={false}>
        {`Trust ${plugins.find(plugin => plugin.id === confirm)?.name ?? confirm}?`}</Text>
      <Text x={space.lg} y={56} width={width - 120} maxLines={3} {...typography.body}
        color={color.textSecondary} interactive={false}>
        Native plugins run code with full access to your desktop and files. Only enable code you trust.</Text>
      <Control x={space.lg} y={132} width={112} label="Cancel" press={() => setConfirm(null)}/>
      <Control x={width - 224} y={132} width={160} label="Trust and enable"
        press={() => { const id = confirm; setConfirm(null); void runPlugin("enable", id, "--trust-native"); }}/>
    </Rect>}
  </Screen>;
}
