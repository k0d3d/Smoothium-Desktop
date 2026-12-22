import { unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useEffect, useMemo, useRef, useState } from "react";
import { encodePng, Group, Image, Rect, Screen, screenshot, Text, useKeyboardGrab, type StageDragEvent } from "smoothium";
import { Icon } from "smoothium/ui";
import type { OverlayProps } from "../../shell/Plugins.js";
import { ICON } from "./icons.js";
import {
  ANNOTATION_COLORS,
  ANNOTATION_WIDTHS,
  arrowPoints,
  formatElapsed,
  normalizeRegion,
  smoothedPoints,
  type AnnotationShape,
  type AnnotationTool,
  type Region,
} from "./state.js";
import {
  clearAnnotations,
  commitShape,
  nextShapeId,
  redoAnnotation,
  setAnnotationFrame,
  setSelectingRegion,
  startRecording,
  stopRecording,
  togglePause,
  undoAnnotation,
  useAnnotations,
  useElapsed,
  useRecorder,
  useSelectingRegion,
} from "./store.js";

const TOOLS: Array<{ id: AnnotationTool; label: string; key: string }> = [
  { id: "pen", label: "Pen", key: "1" },
  { id: "highlighter", label: "Hi", key: "2" },
  { id: "arrow", label: "↗", key: "3" },
  { id: "rect", label: "□", key: "4" },
  { id: "ellipse", label: "○", key: "5" },
];

const EQ_WEIGHTS = [0.45, 0.75, 1.0, 0.85, 0.95, 0.7, 0.55, 0.4];

function renderShapeNodes(shape: AnnotationShape, pillRadius: number) {
  if (!shape.points.length) return null;
  if (shape.tool === "rect" || shape.tool === "ellipse") {
    const start = shape.points[0]!;
    const end = shape.points[shape.points.length - 1]!;
    const box = normalizeRegion(start.x, start.y, end.x, end.y);
    if (box.width < 2 && box.height < 2) return null;
    return (
      <Rect
        key={`shape-${shape.id}`}
        x={box.x}
        y={box.y}
        width={Math.max(4, box.width)}
        height={Math.max(4, box.height)}
        radius={shape.tool === "ellipse" ? pillRadius : 8}
        fill="transparent"
        border={{ width: Math.max(2, shape.width), color: shape.color }}
        opacity={shape.opacity}
        interactive={false}
      />
    );
  }

  const diameter = shape.tool === "highlighter" ? Math.round(shape.width * 2.4) : shape.width;
  const half = diameter / 2;
  const pts =
    shape.tool === "arrow"
      ? arrowPoints(shape.points[0]!, shape.points[shape.points.length - 1]!, shape.width)
      : smoothedPoints(shape.points, Math.max(2.5, diameter * 0.35));

  return (
    <Group key={`shape-${shape.id}`} opacity={shape.opacity} interactive={false}>
      {pts.map((p, idx) => (
        <Rect
          key={idx}
          x={p.x - half}
          y={p.y - half}
          width={diameter}
          height={diameter}
          radius={pillRadius}
          fill={shape.color}
          interactive={false}
        />
      ))}
    </Group>
  );
}

/** Floating Studio Recording Bar, Countdown, Region Selector, and Annotation Studio. */
export function RecorderHUD({ target, blocked, tokens, form, settings }: OverlayProps) {
  const recorder = useRecorder();
  const elapsed = useElapsed(recorder);
  const selecting = useSelectingRegion();
  const { shapes, redoStack } = useAnnotations();

  const [regionBox, setRegionBox] = useState<Region | undefined>(undefined);
  const [annotating, setAnnotating] = useState(false);
  const [frozen, setFrozen] = useState("");
  const [tool, setTool] = useState<AnnotationTool>("pen");
  const [inkColor, setInkColor] = useState<string>(ANNOTATION_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(ANNOTATION_WIDTHS[1].size);
  const [draft, setDraft] = useState<AnnotationShape | null>(null);

  // Draggable HUD position (offset from default bottom-center).
  const [hudPos, setHudPos] = useState<{ x: number; y: number } | null>(null);
  const dragOrigin = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const draftRef = useRef<AnnotationShape | null>(null);

  useEffect(() => {
    setAnnotating(false);
    setDraft(null);
    draftRef.current = null;
    setHudPos(null);
    setFrozen(prev => {
      if (prev) { try { unlinkSync(prev); } catch {} }
      return "";
    });
  }, [recorder.since]);

  async function toggleAnnotate(): Promise<void> {
    if (annotating) {
      setAnnotating(false);
      setDraft(null);
      draftRef.current = null;
      if (frozen) {
        try { unlinkSync(frozen); } catch {}
        setFrozen("");
      }
      return;
    }
    if (!target) return;
    try {
      const shot = await screenshot({ output: target.name });
      const file = join(tmpdir(), `smoothium-pen-${process.pid}-${Date.now()}.png`);
      writeFileSync(file, await encodePng(shot), { mode: 0o600 });
      setAnnotationFrame(target.name, target.width, target.height);
      setFrozen(file);
      setAnnotating(true);
    } catch (error) {
      console.warn("[recorder] could not capture frame to annotate:", error);
    }
  }

  // Keyboard shortcuts for region selection & Annotation Studio
  useKeyboardGrab(
    !blocked && (selecting || annotating)
      ? ({ pressed, key, modifiers }) => {
          if (!pressed) return;
          if (selecting) {
            if (key === "Escape") {
              setSelectingRegion(false);
              setRegionBox(undefined);
            }
            return;
          }
          if (annotating) {
            if (key === "Escape") {
              void toggleAnnotate();
              return;
            }
            if (modifiers.includes("control") && (key === "z" || key === "Z")) {
              if (modifiers.includes("shift")) redoAnnotation();
              else undoAnnotation();
              return;
            }
            if (modifiers.includes("control") && (key === "y" || key === "Y")) {
              redoAnnotation();
              return;
            }
            if (!modifiers.length) {
              const matchedTool = TOOLS.find(t => t.key === key);
              if (matchedTool) {
                setTool(matchedTool.id);
                return;
              }
              if (key === "c" || key === "C") {
                clearAnnotations();
              }
            }
          }
        }
      : null,
  );

  // Memoize committed shapes rendering so HUD audio-level ticks don't re-tessellate strokes.
  const renderedShapes = useMemo(
    () => shapes.map(s => renderShapeNodes(s, tokens.radius.pill)),
    [shapes, tokens.radius.pill],
  );

  /* ---- 1. Region Selector ---- */
  if (selecting && target && !blocked) {
    const { color, radius, type, border, elevation } = tokens;
    const shade = { fill: color.base, opacity: 0.5, interactive: false } as const;
    function drag(e: StageDragEvent, done = false) {
      const gx = Math.round(e.grabX ?? 0);
      const gy = Math.round(e.grabY ?? 0);
      const region = normalizeRegion(gx, gy, e.x + gx, e.y + gy);
      if (done) {
        setSelectingRegion(false);
        setRegionBox(undefined);
        if (region.width >= 16 && region.height >= 16) {
          startRecording({ ...settings, source: "monitor", region });
        }
      } else {
        setRegionBox(region.width && region.height ? region : undefined);
      }
    }
    const b = regionBox;
    const badgeW = 108;
    const badgeX = b ? Math.max(12, Math.min(target.width - badgeW - 12, b.x)) : 0;
    const badgeY = b ? (b.y >= 42 ? b.y - 34 : b.y + 10) : 0;
    return (
      <Screen output={target.name} excludeFromCapture>
        <Rect
          width={target.width}
          height={target.height}
          fill="transparent"
          cursor="crosshair"
          draggable
          onDragStart={e => drag(e)}
          onDrag={e => drag(e)}
          onDragEnd={e => drag(e, true)}
        />
        {b ? (
          <>
            <Rect {...shade} width={target.width} height={b.y} />
            <Rect {...shade} y={b.y + b.height} width={target.width} height={target.height - b.y - b.height} />
            <Rect {...shade} y={b.y} width={b.x} height={b.height} />
            <Rect {...shade} x={b.x + b.width} y={b.y} width={target.width - b.x - b.width} height={b.height} />
            <Rect
              x={b.x}
              y={b.y}
              width={b.width}
              height={b.height}
              fill="transparent"
              border={{ width: 2, color: color.accent }}
              interactive={false}
            />
            {/* Corner handles */}
            {[
              [b.x - 4, b.y - 4],
              [b.x + b.width - 4, b.y - 4],
              [b.x - 4, b.y + b.height - 4],
              [b.x + b.width - 4, b.y + b.height - 4],
            ].map(([cx, cy], idx) => (
              <Rect key={idx} x={cx} y={cy} width={8} height={8} radius={radius.pill} fill={color.accent} interactive={false} />
            ))}
            {/* Live dimensions badge */}
            <Rect
              x={badgeX}
              y={badgeY}
              width={badgeW}
              height={26}
              radius={radius.micro}
              fill={color.matte}
              border={border}
              shadow={elevation.popup}
              interactive={false}
            >
              <Text y={5} width={badgeW} align="center" {...type.micro} font={type.mono} color={color.text} interactive={false}>
                {b.width} × {b.height}
              </Text>
            </Rect>
          </>
        ) : (
          <>
            <Rect {...shade} width={target.width} height={target.height} />
            <Rect
              x={Math.round((target.width - 332) / 2)}
              y={28}
              width={332}
              height={36}
              radius={radius.pill}
              fill={color.matte}
              border={border}
              shadow={elevation.popup}
              interactive={false}
            >
              <Text y={9} width={332} align="center" {...type.caption} color={color.text} interactive={false}>
                Drag to select recording region · Esc to cancel
              </Text>
            </Rect>
          </>
        )}
      </Screen>
    );
  }

  if (blocked || !target || recorder.status === "idle" || recorder.status === "picking") return null;

  const { color, radius, type, border, hairline, elevation, glassFill, blur } = tokens;
  const running = recorder.status === "recording" || recorder.status === "paused";
  const micOn = recorder.audio === "mic" || recorder.audio === "both";
  const level = recorder.status === "recording" ? (recorder.level ?? 0) : 0;
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;

  const hudW = 396;
  const hudH = 48;
  const defaultX = Math.round((target.width - hudW) / 2);
  const defaultY = Math.max(12, target.height - 68);
  const clampedX = Math.max(12, Math.min(target.width - hudW - 12, hudPos?.x ?? defaultX));
  const clampedY = Math.max(12, Math.min(target.height - hudH - 12, hudPos?.y ?? defaultY));

  const label = recorder.status === "countdown"
    ? `00:0${recorder.countdown ?? 0}`
    : recorder.status === "saving"
      ? "Saving"
      : formatElapsed(elapsed);

  /* ---- Annotation drag handlers ---- */
  function onAnnotateStart(e: StageDragEvent) {
    const x = Math.round(e.grabX ?? 0);
    const y = Math.round(e.grabY ?? 0);
    const next: AnnotationShape = {
      id: nextShapeId(),
      tool,
      color: inkColor,
      width: strokeWidth,
      opacity: tool === "highlighter" ? 0.34 : 1,
      t: elapsed,
      points: [{ x, y }],
    };
    draftRef.current = next;
    setDraft(next);
  }

  function onAnnotateDrag(e: StageDragEvent) {
    const cur = draftRef.current;
    if (!cur) return;
    const x = Math.round(e.x + (e.grabX ?? 0));
    const y = Math.round(e.y + (e.grabY ?? 0));
    if (cur.tool === "pen" || cur.tool === "highlighter") {
      const last = cur.points[cur.points.length - 1];
      if (last && Math.abs(last.x - x) + Math.abs(last.y - y) < 3) return;
      const updated = { ...cur, points: [...cur.points, { x, y }] };
      draftRef.current = updated;
      setDraft(updated);
    } else {
      const updated = { ...cur, points: [cur.points[0]!, { x, y }] };
      draftRef.current = updated;
      setDraft(updated);
    }
  }

  function onAnnotateEnd() {
    const cur = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (!cur || !cur.points.length) return;
    commitShape(cur);
  }

  /* ---- Annotation toolbar geometry (anchored above or below HUD pill) ---- */
  const barW = 582;
  const barH = 48;
  const barX = Math.max(12, Math.min(target.width - barW - 12, Math.round(clampedX + (hudW - barW) / 2)));
  const barY = clampedY >= barH + 24 ? clampedY - barH - 12 : clampedY + hudH + 12;

  return (
    <>
      {/* Freeze-frame annotation canvas (NOT capture-excluded: burns into the recording) */}
      {annotating && frozen && (
        <Screen output={target.name}>
          <Image src={frozen} width={target.width} height={target.height} fit="fill" interactive={false} />
          <Rect
            width={target.width}
            height={target.height}
            fill="transparent"
            cursor="crosshair"
            draggable
            onDragStart={onAnnotateStart}
            onDrag={onAnnotateDrag}
            onDragEnd={onAnnotateEnd}
          />
          {renderedShapes}
          {draft && renderShapeNodes(draft, radius.pill)}
        </Screen>
      )}

      {/* Capture-excluded HUD overlay: Countdown, Annotation Toolbar, and Studio Control Pill */}
      <Screen output={target.name} excludeFromCapture>
        {/* Centered countdown card */}
        {recorder.status === "countdown" && (
          <Rect
            x={Math.round((target.width - 136) / 2)}
            y={Math.round((target.height - 136) / 2)}
            width={136}
            height={136}
            radius={radius.panel}
            fill={glassFill}
            blur={blur || undefined}
            border={border}
            shadow={elevation.popup}
            interactive={false}
          >
            <Text
              y={22}
              width={136}
              align="center"
              size={52}
              weight={600}
              font={type.mono}
              color={color.text}
              interactive={false}
            >
              {String(recorder.countdown ?? "")}
            </Text>
            <Text y={96} width={136} align="center" {...type.caption} color={color.textSecondary} interactive={false}>
              Recording…
            </Text>
          </Rect>
        )}

        {/* Floating Annotation Studio Toolbar */}
        {annotating && (
          <Rect
            x={barX}
            y={barY}
            width={barW}
            height={barH}
            radius={radius.pill}
            fill={glassFill}
            blur={blur || undefined}
            border={border}
            shadow={elevation.popup}
          >
            {/* 5 Drawing tools */}
            {TOOLS.map((t, i) => {
              const active = tool === t.id;
              return (
                <Rect
                  key={t.id}
                  x={10 + i * 36}
                  y={8}
                  width={32}
                  height={32}
                  radius={radius.pill}
                  fill={active ? activeFill : color.surface}
                  border={active ? { width: 1, color: color.accent } : undefined}
                  cursor="pointer"
                  onPointerDown={() => setTool(t.id)}
                >
                  <Text
                    y={7}
                    width={32}
                    align="center"
                    {...type.caption}
                    weight={active ? 600 : 500}
                    color={active ? color.text : color.textSecondary}
                    interactive={false}
                  >
                    {t.label}
                  </Text>
                </Rect>
              );
            })}

            {/* Divider */}
            <Rect x={194} y={13} width={1} height={22} fill={color.borderSubtle} interactive={false} />

            {/* 5 Ink colors */}
            {ANNOTATION_COLORS.map((c, i) => {
              const active = inkColor === c.hex;
              return (
                <Rect
                  key={c.id}
                  x={203 + i * 26}
                  y={12}
                  width={24}
                  height={24}
                  radius={radius.pill}
                  fill={active ? color.surfacePressed : "transparent"}
                  border={active ? { width: 1, color: color.text } : undefined}
                  cursor="pointer"
                  onPointerDown={() => setInkColor(c.hex)}
                >
                  <Rect x={5} y={5} width={14} height={14} radius={radius.pill} fill={c.hex} interactive={false} />
                </Rect>
              );
            })}

            {/* Divider */}
            <Rect x={338} y={13} width={1} height={22} fill={color.borderSubtle} interactive={false} />

            {/* 3 Stroke widths */}
            {ANNOTATION_WIDTHS.map((w, i) => {
              const active = strokeWidth === w.size;
              const dot = w.size === 4 ? 5 : w.size === 7 ? 8 : 12;
              const off = Math.round((26 - dot) / 2);
              return (
                <Rect
                  key={w.id}
                  x={347 + i * 30}
                  y={11}
                  width={26}
                  height={26}
                  radius={radius.pill}
                  fill={active ? activeFill : color.surface}
                  border={active ? { width: 1, color: color.accent } : undefined}
                  cursor="pointer"
                  onPointerDown={() => setStrokeWidth(w.size)}
                >
                  <Rect
                    x={off}
                    y={off}
                    width={dot}
                    height={dot}
                    radius={radius.pill}
                    fill={active ? color.text : color.textSecondary}
                    interactive={false}
                  />
                </Rect>
              );
            })}

            {/* Divider */}
            <Rect x={440} y={13} width={1} height={22} fill={color.borderSubtle} interactive={false} />

            {/* Undo / Redo / Clear / Done */}
            <Rect
              x={448}
              y={8}
              width={30}
              height={32}
              radius={radius.pill}
              fill={color.surface}
              opacity={shapes.length ? 1 : 0.35}
              cursor={shapes.length ? "pointer" : "default"}
              onPointerDown={undoAnnotation}
            >
              <Icon src={ICON.undo} size={14} x={8} y={9} tint={color.text} interactive={false} />
            </Rect>
            <Rect
              x={482}
              y={8}
              width={30}
              height={32}
              radius={radius.pill}
              fill={color.surface}
              opacity={redoStack.length ? 1 : 0.35}
              cursor={redoStack.length ? "pointer" : "default"}
              onPointerDown={redoAnnotation}
            >
              <Icon src={ICON.redo} size={14} x={8} y={9} tint={color.text} interactive={false} />
            </Rect>
            <Rect
              x={516}
              y={8}
              width={56}
              height={32}
              radius={radius.pill}
              fill={color.surfacePressed}
              border={hairline}
              cursor="pointer"
              onPointerDown={() => void toggleAnnotate()}
            >
              <Text y={8} width={56} align="center" {...type.caption} weight={600} color={color.text} interactive={false}>
                Done
              </Text>
            </Rect>
          </Rect>
        )}

        {/* Draggable Studio Recording Status Pill */}
        <Rect
          x={clampedX}
          y={clampedY}
          width={hudW}
          height={hudH}
          radius={radius.pill}
          fill={glassFill}
          blur={blur || undefined}
          border={border}
          shadow={elevation.popup}
        >
          {/* Drag handle */}
          <Rect
            x={8}
            y={8}
            width={22}
            height={32}
            radius={radius.pill}
            fill="transparent"
            cursor="grab"
            draggable
            onDragStart={() => {
              dragOrigin.current = { x: clampedX, y: clampedY };
            }}
            onDrag={e => {
              setHudPos({
                x: Math.round(dragOrigin.current.x + e.x),
                y: Math.round(dragOrigin.current.y + e.y),
              });
            }}
          >
            <Icon src={ICON.dragHandle} size={14} x={4} y={9} tint={color.textMuted} interactive={false} />
          </Rect>

          {/* Status dot + monospace timer */}
          <Rect
            x={34}
            y={19}
            width={10}
            height={10}
            radius={radius.pill}
            fill={recorder.status === "paused" ? color.warning : color.danger}
            interactive={false}
          />
          <Text x={50} y={15} width={54} {...type.label} font={type.mono} color={color.text} interactive={false}>
            {label}
          </Text>

          {/* Dynamic 8-bar audio level visualizer */}
          {EQ_WEIGHTS.map((weight, i) => {
            const amp = Math.min(1, level * weight * 1.35);
            const barHeight = Math.max(4, Math.round(4 + amp * 16));
            const barTop = Math.round((hudH - barHeight) / 2);
            const barFill = amp > 0.82 ? color.danger : amp > 0.58 ? color.warning : amp > 0.08 ? color.success : color.surfacePressed;
            return (
              <Rect
                key={i}
                x={110 + i * 7}
                y={barTop}
                width={4}
                height={barHeight}
                radius={2}
                fill={barFill}
                interactive={false}
              />
            );
          })}

          {/* Mic status icon */}
          <Icon
            src={micOn ? ICON.micOn : ICON.micMuted}
            size={15}
            x={172}
            y={16}
            tint={micOn ? color.success : color.textMuted}
            interactive={false}
          />

          {/* Divider */}
          <Rect x={198} y={13} width={1} height={22} fill={color.borderSubtle} interactive={false} />

          {/* Pause / Resume */}
          <Rect
            x={208}
            y={7}
            width={34}
            height={34}
            radius={radius.pill}
            fill={recorder.status === "paused" ? activeFill : color.surface}
            border={recorder.status === "paused" ? { width: 1, color: color.warning } : undefined}
            opacity={running ? 1 : 0.4}
            cursor={running ? "pointer" : "default"}
            onPointerDown={() => {
              if (running) togglePause();
            }}
          >
            <Icon
              src={recorder.status === "paused" ? ICON.play : ICON.pause}
              size={14}
              x={10}
              y={10}
              tint={recorder.status === "paused" ? color.warning : color.text}
              interactive={false}
            />
          </Rect>

          {/* Annotate toggle */}
          <Rect
            x={248}
            y={7}
            width={34}
            height={34}
            radius={radius.pill}
            fill={annotating ? activeFill : color.surface}
            border={annotating ? { width: 1, color: color.accent } : undefined}
            opacity={running ? 1 : 0.4}
            cursor={running ? "pointer" : "default"}
            onPointerDown={() => {
              if (running) void toggleAnnotate();
            }}
          >
            <Icon
              src={ICON.pen}
              size={14}
              x={10}
              y={10}
              tint={annotating ? color.accent : color.text}
              interactive={false}
            />
          </Rect>

          {/* Clear strokes shortcut (visible when strokes exist) */}
          <Rect
            x={288}
            y={7}
            width={24}
            height={34}
            radius={radius.pill}
            fill={color.surface}
            opacity={shapes.length ? 1 : 0.3}
            cursor={shapes.length ? "pointer" : "default"}
            onPointerDown={clearAnnotations}
          >
            <Icon src={ICON.clear} size={13} x={5} y={10} tint={color.textSecondary} interactive={false} />
          </Rect>

          {/* Stop / Cancel pill */}
          <Rect
            x={318}
            y={7}
            width={70}
            height={34}
            radius={radius.pill}
            fill={running ? color.danger + "2E" : color.surfacePressed}
            border={running ? { width: 1, color: color.danger } : hairline}
            opacity={recorder.status === "saving" ? 0.4 : 1}
            cursor={recorder.status === "saving" ? "default" : "pointer"}
            onPointerDown={() => {
              if (recorder.status === "saving") return;
              setAnnotating(false);
              stopRecording();
            }}
          >
            <Icon
              src={ICON.stop}
              size={12}
              x={10}
              y={11}
              tint={running ? color.danger : color.text}
              interactive={false}
            />
            <Text x={25} y={9} width={40} {...type.caption} weight={600} color={color.text} interactive={false}>
              {running ? "Stop" : "Cancel"}
            </Text>
          </Rect>
        </Rect>
      </Screen>
    </>
  );
}
