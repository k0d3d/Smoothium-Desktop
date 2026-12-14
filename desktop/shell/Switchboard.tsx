import { useEffect, useState } from "react";
import {
  Mirror, Rect, Screen, Text, useKeyboardGrab, useModifiers, usePersistentState,
  type OutputInfo, type WindowInfo,
} from "proscenium";
import { rank, visit, type History } from "../policy/switching.js";
import { switcher } from "../settings.js";

export function useVisits(app: string | undefined) {
  const [history, setHistory] = usePersistentState<History>("desktop.visits", {});
  const enabled = switcher.trackUsage && process.env.SWITCHBOARD_HISTORY !== "0";
  useEffect(() => {
    if (!app || !enabled) return;
    const timer = setTimeout(() => setHistory(old => visit(old, app, Date.now())), switcher.visitMs);
    return () => clearTimeout(timer);
  }, [app, enabled]);
  return enabled ? history : {};
}

export type Trigger = "Super+w" | "Alt+Tab" | "Super+Tab";
interface Props {
  trigger: Trigger;
  output: OutputInfo;
  windows: readonly WindowInfo[];
  stack: number[];
  focused: number | null;
  history: History;
  finish: (id?: number) => void;
}

export function Switchboard({trigger, output, windows, stack, focused, history, finish}: Props) {
  const holding = useModifiers().includes(trigger === "Alt+Tab" ? "alt" : "logo");
  // Freeze order while navigating, but never activate a client that has gone away.
  const [groups] = useState(() => rank(windows, stack, trigger === "Super+w" ? history : {}, Date.now()));
  const [app, setApp] = useState(() => groups.length > 1 && groups[0].ids.includes(focused ?? -1) ? 1 : 0);
  const [child, setChild] = useState(0);
  const selected = groups[app];
  const target = selected?.ids[child];
  const [preview, setPreview] = useState(false);
  const commit = () => finish(windows.some(w => w.id === target) ? target : undefined);
  useEffect(() => {
    if (!holding || !selected) commit();
  }, [holding, selected]);
  useEffect(() => {
    setPreview(false);
    const timer = setTimeout(() => setPreview(true), switcher.previewMs);
    return () => clearTimeout(timer);
  }, [app]);
  useKeyboardGrab(({key, pressed, modifiers}) => {
    if (!pressed || !selected) return;
    if (key === "Escape") return finish();
    if (key === "Return") return commit();
    if (key === "Up" || key === "Down") {
      const n = selected.ids.length;
      setChild(i => (i + n + (key === "Up" ? -1 : 1)) % n);
      setPreview(true);
    } else if (["w", "W", "Left", "Right", "Tab", "ISO_Left_Tab"].includes(key)) {
      const reverse = key === "Left" || modifiers.includes("shift");
      setApp(i => (i + groups.length + (reverse ? -1 : 1)) % groups.length);
      setChild(0);
    }
  });
  if (!selected) return null;
  const width = Math.min(output.width - 32, 760);
  const count = Math.max(1, Math.min(groups.length, Math.floor(width / 140)));
  const start = Math.max(0, Math.min(app - Math.floor(count / 2), groups.length - count));
  const step = (width - 24) / count;
  const show = preview && selected.ids.length > 1;
  const height = show ? 264 : 86;
  const columns = Math.max(1, Math.min(selected.ids.length, Math.floor(width / 210)));
  const first = Math.floor(child / columns) * columns;
  const cell = (width - 24) / columns;
  return (
    <Screen output={output.name}>
      <Rect width={output.width} height={output.height} fill="#00000055" onPointerDown={() => finish()} />
      <Rect x={(output.width-width)/2} y={(output.height-height)/2} width={width} height={height}
        fill="#202027fa" radius={22} shadow={{color:"#00000077",blur:32,y:8}}>
        {groups.slice(start,start+count).map((group,i) => (
          <Rect key={group.app} x={12+step*i} y={12} width={step-4} height={62} radius={14}
            fill={group === selected ? "#4166a5" : "#32323b"}
            onPointerDown={() => { setApp(start+i); setChild(0); setPreview(true); }}>
            <Text y={12} width={step-4} align="center" color="white" weight={600} size={15} maxLines={1}>
              {group.app.split(".").at(-1)}
            </Text>
            <Text y={34} width={step-4} align="center" color="#dddded" size={12}>
              {`${group.ids.length} window${group.ids.length === 1 ? "" : "s"}`}
            </Text>
          </Rect>
        ))}
        {show && selected.ids.slice(first,first+columns).map((id,i) => {
          const w = windows.find(client => client.id === id);
          if (!w) return null;
          const scale = Math.min((cell-24)/Math.max(1,w.width), 116/Math.max(1,w.height));
          return (
            <Rect key={id} x={12+i*cell} y={88} width={cell-4} height={162} radius={12}
              fill={id === target ? "#4166a5" : "#15151b"} onPointerDown={() => finish(id)}>
              <Mirror window={id} x={(cell-4-w.width*scale)/2} y={66-w.height*scale/2}
                width={w.width*scale} height={w.height*scale} />
              <Text x={8} y={134} width={cell-20} size={13} maxLines={1} align="center" color="white">{w.title}</Text>
            </Rect>
          );
        })}
      </Rect>
    </Screen>
  );
}
