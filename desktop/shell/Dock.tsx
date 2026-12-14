import { useEffect, useMemo, useState } from "react";
import {
  Group, Image, launch, Mirror, Rect, scale, Text, tween, usePersistentState, type WindowInfo,
} from "proscenium";
import { Icon } from "proscenium/ui";
import { iconFile, launchApplication, useApplications } from "../system/applications.js";
import { run } from "../system/source.js";
import { settingsCommand } from "../policy/activities.js";
import { cycle, entries, favorites, type Entry } from "../policy/dockModel.js";
import { bar, dock } from "../settings.js";
import * as tokens from "../ui/tokens.js";
import { popupReveal } from "../ui/motion.js";

interface Props {
  width: number;
  height: number;
  windows: readonly WindowInfo[];
  focused: number | null;
  activate: (id: number) => void;
  showApps: () => void;
  popup: string | null;
  open: (key: string | null) => void;
}

export function Dock({width,height,windows,focused,activate,showApps,popup,open}: Props) {
  const apps = useApplications();
  const [pins,setPins] = usePersistentState<string[] | null>("desktop.favorites",null);
  useEffect(() => {
    if (pins !== null) return;
    const override = process.env.DESKTOP_FAVORITES;
    if (override !== undefined) return setPins(favorites(override));
    let alive = true;
    void run("gsettings",["get","org.gnome.shell","favorite-apps"]).then(value => {
      if (alive && value) setPins(old => old ?? favorites(value));
    });
    return () => { alive = false; };
  },[pins]);
  const items = useMemo(() => entries(apps,pins ?? [],windows),[apps,pins,windows]);
  const [offset,setOffset] = useState(0);
  const [hover,setHover] = useState<string | null>(null);
  const [tip,setTip] = useState<string | null>(null);
  const [page,setPage] = useState(0);

  const railWidth = tokens.dock.railWidth;
  const inset = tokens.dock.inset;
  const left = width - railWidth - inset;
  const top = bar + inset;
  const railHeight = height - bar - inset * 2;
  const cell = tokens.dock.iconSize + 12;
  const step = tokens.dock.iconSize + 16;
  const innerX = Math.round((railWidth - cell) / 2);
  const pad = tokens.space.md;
  const actions = dock.appsAtTop || dock.trash ? cell + tokens.space.sm : 0;
  const listTop = pad + (dock.appsAtTop ? step + tokens.space.sm : 0);
  const listBottom = railHeight - pad - actions;
  const count = Math.max(1, Math.floor((listBottom - listTop) / step));
  const start = Math.max(0, Math.min(offset, items.length - count));
  const visible = items.slice(start,start+count);
  const iconSize = tokens.dock.iconSize;

  const selected = items.find(item => item.key === popup);
  const rows = Math.max(1, Math.min(6, Math.floor((height - 240) / 60)));
  const first = Math.min(page, Math.max(0,(selected?.ids.length ?? 0) - rows));
  const previews = selected?.ids.slice(first,first+rows) ?? [];
  const panelHeight = 48 + previews.length * 60 + (selected?.app ? 40 : 8);
  const itemY = listTop + (visible.findIndex(i => i.key === popup) + 0.5) * step;
  const center = top + (visible.findIndex(i => i.key === popup) >= 0 ? itemY : railHeight / 2);
  const panelY = Math.max(top, Math.min(height - inset - panelHeight - 16, center - panelHeight / 2));
  const panelWidth = 300;
  const pinned = selected && pins?.includes(selected.key);

  useEffect(() => {
    if (!hover || popup) { setTip(null); return; }
    const timer = setTimeout(() => setTip(hover), 400);
    return () => clearTimeout(timer);
  }, [hover,popup]);

  function startApp(item: Entry) {
    open(null);
    if (item.key === "org.gnome.Settings") launch(settingsCommand()!);
    else if (item.app) launchApplication(item.app.id);
    else if (item.ids.length) activate(item.ids[0]);
  }

  function choose(item: Entry, button: number | undefined, shift: boolean) {
    if (button === 274 || (!item.ids.length && button !== 273)) return startApp(item);
    if (shift && item.ids.length) return activate(cycle(item.ids,focused));
    setPage(0);
    setHover(null);
    open(popup === item.key ? null : item.key);
  }

  const bottomY = railHeight - pad - cell;
  const showAppsAtBottom = !dock.appsAtTop;
  const actionY = (index: number) => bottomY - index * (cell + tokens.space.xs);

  return <>
    <Rect x={left} y={top} width={railWidth} height={railHeight} radius={tokens.radius.rail}
      fill={tokens.glassFill} blur={tokens.blur || undefined} border={tokens.border}
      shadow={tokens.elevation.rail}
      onWheel={e => setOffset(Math.max(0, Math.min(items.length - count, start + Math.sign(e.delta) * 3)))}>
      {dock.appsAtTop && <Rect x={innerX} y={pad} width={cell} height={cell} radius={tokens.radius.control}
        fill={hover === "show-apps" ? tokens.color.surfaceHover : undefined}
        onPointerEnter={() => setHover("show-apps")} onPointerLeave={() => setHover(null)}
        onPointerDown={showApps}>
        <Icon src="/usr/share/icons/Adwaita/symbolic/actions/view-app-grid-symbolic.svg"
          size={tokens.icons.launcher} tint={tokens.color.textSecondary}
          x={(cell - tokens.icons.launcher) / 2} y={(cell - tokens.icons.launcher) / 2} interactive={false} />
      </Rect>}
      <Rect x={tokens.space.md} y={0} width={railWidth - tokens.space.xl} height={1}
        fill="#FFFFFF2E" interactive={false} />
      {dock.appsAtTop && <Rect x={tokens.space.md} y={pad + step} width={railWidth - tokens.space.xl}
        height={1} fill={tokens.color.borderSubtle} interactive={false} />}

      {visible.map((item,i) => {
        const src = item.app && iconFile(item.app.icon);
        const active = item.ids.includes(focused ?? -1);
        const raised = hover === item.key || popup === item.key;
        return <Rect key={item.key} x={innerX} y={listTop+i*step} width={cell} height={cell}
          radius={tokens.radius.control}
          fill={raised ? tokens.color.surfaceHover : undefined}
          onPointerEnter={() => setHover(item.key)} onPointerLeave={() => setHover(null)}
          onPointerDown={e => choose(item,e.button,e.modifiers.includes("shift"))}>
          {src ? <Group width={cell} height={cell} originX={cell/2} originY={cell/2}
            transform={hover === item.key ? [scale(1.05)] : undefined}
            transition={tween(tokens.duration.fast, tokens.easing.snappy)}>
            <Image src={src} x={(cell-iconSize)/2} y={4} width={iconSize}
              height={iconSize} fit="contain" interactive={false} />
          </Group> :
            <Text width={cell} y={(cell-18)/2} size={15} weight={600} align="center"
              color={tokens.color.text} interactive={false}>
              {item.name.slice(0,2).toUpperCase()}
            </Text>}
          {!!item.ids.length && <Rect x={cell/2-2} y={39} width={4} height={4} radius={2}
            fill={active ? tokens.color.accent : tokens.color.textSecondary} interactive={false} />}
          {tip === item.key && !popup && <Rect x={-12-184} y={cell/2-14} width={184} height={28}
            radius={tokens.radius.micro} fill={tokens.glassFill} blur={tokens.blur || undefined}
            border={tokens.border} shadow={tokens.elevation.popup} interactive={false}>
            <Text x={8} y={7} size={12} weight={500} width={168} align="center" maxLines={1}
              color={tokens.color.text} interactive={false}>{item.name}</Text>
          </Rect>}
        </Rect>;
      })}

      {items.length > count && <Text x={0} y={listTop - 10} width={railWidth} align="center"
        size={11} weight={500} color={tokens.color.textMuted} interactive={false}>
        {start ? "·" : ""}{start + count < items.length ? "·" : ""}
      </Text>}


      {!!actions && <Rect x={tokens.space.md} y={bottomY - tokens.space.sm} width={railWidth - tokens.space.xl}
        height={1} fill={tokens.color.borderSubtle} interactive={false} />}
      {dock.trash && <Rect x={innerX} y={actionY(0)} width={cell} height={cell} radius={tokens.radius.control}
        fill={hover === "trash" ? tokens.color.surfaceHover : undefined}
        onPointerEnter={() => setHover("trash")} onPointerLeave={() => setHover(null)}
        onPointerDown={() => launch(["gio","open","trash:///"])}>
        <Icon src="/usr/share/icons/Adwaita/symbolic/places/user-trash-symbolic.svg"
          size={tokens.icons.launcher} tint={tokens.color.textSecondary}
          x={(cell - tokens.icons.launcher) / 2} y={(cell - tokens.icons.launcher) / 2} interactive={false} />
      </Rect>}
      {showAppsAtBottom && <Rect x={innerX} y={actionY(dock.trash ? 1 : 0)} width={cell} height={cell}
        radius={tokens.radius.control}
        fill={hover === "show-apps" ? tokens.color.surfaceHover : undefined}
        onPointerEnter={() => setHover("show-apps")} onPointerLeave={() => setHover(null)}
        onPointerDown={showApps}>
        <Icon src="/usr/share/icons/Adwaita/symbolic/actions/view-app-grid-symbolic.svg"
          size={tokens.icons.launcher} tint={tokens.color.textSecondary}
          x={(cell - tokens.icons.launcher) / 2} y={(cell - tokens.icons.launcher) / 2} interactive={false} />
      </Rect>}
    </Rect>

    {selected && <Rect {...popupReveal(1, 0.5)} x={left - tokens.space.lg - panelWidth} y={panelY} width={panelWidth}
      height={panelHeight} radius={tokens.radius.panel} fill={tokens.glassFill}
      blur={tokens.blur || undefined} border={tokens.border} shadow={tokens.elevation.popup}
      onWheel={e => setPage(Math.max(0,Math.min(selected.ids.length-rows,first+Math.sign(e.delta))))}>
      <Text x={12} y={14} width={panelWidth-24} maxLines={1} {...tokens.type.title}
        color={tokens.color.text}>{selected.name}</Text>
      {previews.map((id,i) => {
        const w = windows.find(w => w.id === id)!;
        const thumb = Math.min(84 / Math.max(1,w.width), 44 / Math.max(1,w.height));
        return <Rect key={id} x={12} y={48+i*60} width={panelWidth-24} height={56}
          radius={tokens.radius.control}
          fill={id===focused ? tokens.color.surfacePressed : tokens.color.surface}
          border={id===focused ? tokens.border : undefined}
          onPointerDown={() => activate(id)}>
          <Mirror window={id} x={44-w.width*thumb/2} y={28-w.height*thumb/2}
            width={w.width*thumb} height={w.height*thumb} />
          <Text x={90} y={16} width={panelWidth-106} maxLines={2} {...tokens.type.body}
            color={tokens.color.text} interactive={false}>{w.title || selected.name}</Text>
        </Rect>;
      })}
      {selected.app && <Rect x={12} y={panelHeight-36} width={panelWidth-24} height={28}
        radius={tokens.radius.control} fill={tokens.color.surface}
        onPointerDown={() => {
          setPins(pinned ? pins!.filter(key=>key!==selected.key) : [...(pins ?? []),selected.key]);
          open(null);
        }}>
        <Text y={6} width={panelWidth-24} align="center" size={12} weight={500}
          color={tokens.color.textSecondary} interactive={false}>
          {pinned ? "Remove from Favorites" : "Add to Favorites"}
        </Text>
      </Rect>}
    </Rect>}
  </>;
}