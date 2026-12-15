import { useEffect, useState, type ReactNode } from "react";
import {
  Group,
  Rect,
  Text,
  instant,
  rotate,
  scale,
  spring,
  translate,
  tween,
  type Shadow,
  type Transform,
} from "smoothium";
import { layouts, type Layout } from "../../policy/altscape.js";
import type { OverlayProps } from "../../shell/Plugins.js";
import {
  cardTransform,
  effectOf,
  entranceOf,
  label,
  layoutOf,
  stagePose,
  stageRest,
  type SelectionEffect,
} from "./motion.js";

export { effects, entrances, label, layoutOf, monitorScopes, monitorScopeName, scopes } from "./motion.js";

type SheetProps = Pick<OverlayProps, "settings" | "tokens" | "Action" | "reduceMotion" | "form"> & {
  invoke: (key: string) => void | Promise<void>;
  setHeight?: (height: number) => void;
};

interface MiniCard {
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  angle?: number;
  rotateY?: number;
  opacity?: number;
  active?: boolean;
}

/**
 * Distinct miniature geometry for each of the 12 Altscape layouts inside a
 * 92x46 art canvas, modeled after the original ModeArt.qml.
 */
function layoutArt(layout: Layout): {
  cards: MiniCard[];
  frames?: { x: number; y: number; w: number; h: number; r: number; accent?: boolean }[];
} {
  switch (layout) {
    case "grid": {
      const cards: MiniCard[] = [];
      for (let i = 0; i < 6; i++) {
        const col = i % 3;
        const row = Math.floor(i / 3);
        cards.push({ x: 14 + col * 23, y: 8 + row * 17, w: 19, h: 13, r: 2, active: i === 1 });
      }
      return { cards };
    }
    case "strip": {
      const cards: MiniCard[] = [];
      for (let i = 0; i < 5; i++) {
        cards.push({ x: 10 + i * 15, y: 15, w: 12, h: 16, r: 2, active: i === 2 });
      }
      return { cards };
    }
    case "carousel":
      return {
        cards: [
          { x: 9, y: 16, w: 14, h: 14, r: 2, rotateY: 36, opacity: 0.55 },
          { x: 69, y: 16, w: 14, h: 14, r: 2, rotateY: -36, opacity: 0.55 },
          { x: 20, y: 13, w: 17, h: 20, r: 2.5, rotateY: 24, opacity: 0.82 },
          { x: 55, y: 13, w: 17, h: 20, r: 2.5, rotateY: -24, opacity: 0.82 },
          { x: 33, y: 8, w: 26, h: 30, r: 3, active: true },
        ],
      };
    case "ring": {
      const cards: MiniCard[] = [];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 - Math.PI / 2;
        const active = i === 0;
        const w = active ? 13 : 10;
        const h = active ? 9 : 7;
        cards.push({
          x: 46 + Math.cos(a) * 18 - w / 2,
          y: 23 + Math.sin(a) * 15 - h / 2,
          w,
          h,
          r: 2,
          active,
        });
      }
      return { cards };
    }
    case "list": {
      const cards: MiniCard[] = [];
      for (let i = 0; i < 5; i++) {
        cards.push({ x: 12, y: 7 + i * 7, w: 20, h: 5, r: 1.5, active: i === 1 });
      }
      cards.push({ x: 38, y: 7, w: 42, h: 32, r: 3, active: true, opacity: 0.92 });
      return { cards };
    }
    case "overview":
      return {
        frames: [
          { x: 9, y: 13, w: 22, h: 20, r: 3 },
          { x: 35, y: 13, w: 22, h: 20, r: 3, accent: true },
          { x: 61, y: 13, w: 22, h: 20, r: 3 },
        ],
        cards: [
          { x: 12, y: 16, w: 16, h: 14, r: 1.5 },
          { x: 38, y: 16, w: 8, h: 14, r: 1.5, active: true },
          { x: 47, y: 16, w: 7, h: 14, r: 1.5 },
          { x: 64, y: 16, w: 7, h: 14, r: 1.5 },
          { x: 73, y: 16, w: 7, h: 14, r: 1.5 },
        ],
      };
    case "stack":
      return {
        cards: [3, 2, 1, 0].map((d) => ({
          x: 20 + d * 8,
          y: 13 - d * 2.5,
          w: 34 - d * 2,
          h: 24 - d * 1.5,
          r: 3,
          opacity: 1 - d * 0.2,
          active: d === 0,
        })),
      };
    case "dock": {
      const factors = [1, 1.32, 1.78, 1.32, 1];
      const baseW = 9;
      const baseH = 7;
      const gap = 3;
      const widths = factors.map((f) => Math.round(baseW * f));
      const totalW = widths.reduce((a, b) => a + b, 0) + gap * (factors.length - 1);
      let cx = (92 - totalW) / 2;
      const cards: MiniCard[] = factors.map((f, i) => {
        const w = widths[i];
        const h = Math.round(baseH * f);
        const card: MiniCard = { x: cx, y: 39 - h, w, h, r: 2, active: i === 2 };
        cx += w + gap;
        return card;
      });
      return { cards };
    }
    case "compact":
      return {
        frames: [{ x: 11, y: 9, w: 70, h: 28, r: 5 }],
        cards: [0, 1, 2, 3].map((i) => ({
          x: 16 + i * 16,
          y: 14,
          w: 13,
          h: 14,
          r: 2,
          active: i === 1,
        })),
      };
    case "spread":
      return {
        cards: [
          { x: 13, y: 8, w: 22, h: 13, r: 2 },
          { x: 38, y: 8, w: 12, h: 13, r: 2, active: true },
          { x: 53, y: 8, w: 26, h: 13, r: 2 },
          { x: 20, y: 24, w: 28, h: 13, r: 2 },
          { x: 51, y: 24, w: 21, h: 13, r: 2 },
        ],
      };
    case "columns": {
      const counts = [3, 2, 1, 2];
      const cards: MiniCard[] = [];
      counts.forEach((count, col) => {
        const x = 13 + col * 18;
        cards.push({ x, y: 7, w: 13, h: 2, r: 1, opacity: 0.5 });
        for (let r = 0; r < count; r++) {
          cards.push({
            x,
            y: 12 + r * 10,
            w: 13,
            h: 8,
            r: 1.5,
            active: col === 1 && r === 0,
          });
        }
      });
      return { cards };
    }
    case "fan": {
      const cards: MiniCard[] = [];
      for (let i = 0; i < 5; i++) {
        const deg = (i - 2) * 18;
        const rad = (deg * Math.PI) / 180;
        const active = i === 2;
        const reach = active ? 35 : 31;
        const w = 14;
        const h = 18;
        cards.push({
          x: 46 + Math.sin(rad) * reach - w / 2,
          y: 54 - Math.cos(rad) * reach - h / 2,
          w,
          h,
          r: 2,
          angle: active ? 0 : deg,
          active,
        });
      }
      return { cards };
    }
  }
}

function TileButton({
  x = 0,
  y = 0,
  width,
  height,
  selected = false,
  primary = false,
  form,
  tokens,
  reduceMotion,
  onPress,
  onHoverChange,
  children,
}: {
  x?: number;
  y?: number;
  width: number;
  height: number;
  selected?: boolean;
  primary?: boolean;
  form: boolean;
  tokens: OverlayProps["tokens"];
  reduceMotion: boolean;
  onPress: () => void;
  onHoverChange?: (hover: boolean) => void;
  children: ReactNode;
}) {
  const { color, easing, radius } = tokens;
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);

  const active = selected || primary;
  const fill = held
    ? color.surfacePressed
    : active
      ? form
        ? `${color.accent}38`
        : color.surfacePressed
      : hover
        ? color.surfaceHover
        : color.surface;
  const rim = active
    ? { width: 1, color: color.accent }
    : hover
      ? { width: 1, color: color.border }
      : { width: 1, color: color.borderSubtle };

  // Press applies immediately on pointer down; only the release eases (§6).
  const scaleMotion = held || reduceMotion ? instant : tween(0.08, easing.snappy);
  const fillMotion = held || reduceMotion ? instant : tween(0.12, easing.snappy);

  return (
    <Rect
      x={x}
      y={y}
      width={width}
      height={height}
      cursor="pointer"
      onPointerEnter={() => {
        setHover(true);
        onHoverChange?.(true);
      }}
      onPointerLeave={() => {
        setHover(false);
        setHeld(false);
        onHoverChange?.(false);
      }}
      onPointerDown={() => {
        setHeld(true);
        onPress();
      }}
      onPointerUp={() => setHeld(false)}
    >
      <Group
        width={width}
        height={height}
        originX={0.5}
        originY={0.5}
        transform={[scale(held && !reduceMotion ? 0.97 : 1)]}
        transition={scaleMotion}
      >
        <Rect
          width={width}
          height={height}
          radius={radius.control}
          fill={fill}
          border={rim}
          transition={fillMotion}
          interactive={false}
        />
        {children}
      </Group>
    </Rect>
  );
}

function ModeArt({
  layout,
  selected,
  hovered,
  motion,
  speedMs,
  reduceMotion,
  tokens,
}: {
  layout: Layout;
  selected: boolean;
  hovered: boolean;
  motion: SelectionEffect;
  speedMs: number;
  reduceMotion: boolean;
  tokens: OverlayProps["tokens"];
}) {
  const { color, easing } = tokens;
  const art = layoutArt(layout);
  const animated = !reduceMotion && motion !== "none";
  const lively = animated && (selected || hovered);
  const cardMotion = animated
    ? spring({
        duration: Math.max(0.16, Math.min(0.45, (speedMs / 1000) * 1.4)),
        bounce: motion === "bounce" ? 0.34 : 0.1,
      })
    : instant;
  const paintMotion = animated ? tween(0.12, easing.snappy) : instant;

  const activeFill = selected ? color.accent : `${color.accent}CC`;
  const restFill = selected ? color.textSecondary : color.textMuted;

  return (
    <Group x={8} y={4} width={92} height={46} interactive={false}>
      {art.frames?.map((f, idx) => (
        <Rect
          key={`f-${idx}`}
          x={f.x}
          y={f.y}
          width={f.w}
          height={f.h}
          radius={f.r}
          fill={color.surface}
          border={{
            width: 1,
            color: f.accent && selected ? color.accent : color.border,
          }}
          interactive={false}
        />
      ))}
      {art.cards.map((c, idx) => {
        const isHero = Boolean(c.active);
        const liftY = isHero && lively && (motion === "lift" || motion === "bounce") ? -2.5 : 0;
        const boost =
          isHero && lively
            ? motion === "grow"
              ? 1.14
              : motion === "bounce"
                ? 1.1
                : 1.04
            : 1;
        const alpha =
          (c.opacity ?? 1) * (lively && motion === "spotlight" && !isHero ? 0.38 : 1);
        const shadow: Shadow | undefined =
          isHero && lively && motion === "glow" ? { color: color.accent, blur: 6, y: 0 } : undefined;
        const border =
          isHero && lively && motion === "outline"
            ? { width: 1.4, color: color.accent }
            : undefined;
        const tf: Transform = cardTransform(0, liftY, c.rotateY ?? 0, c.angle ?? 0, boost);

        return (
          <Rect
            key={idx}
            x={c.x}
            y={c.y}
            width={c.w}
            height={c.h}
            originX={0.5}
            originY={0.5}
            radius={c.r ?? 2}
            fill={isHero ? activeFill : restFill}
            opacity={alpha}
            shadow={shadow}
            border={border}
            transform={tf}
            transition={{ default: paintMotion, transform: cardMotion }}
            interactive={false}
          />
        );
      })}
    </Group>
  );
}

export function Gallery({ settings, tokens, invoke, reduceMotion, form, setHeight }: SheetProps) {
  const { color, easing, radius, space, type } = tokens;
  const [options, setOptions] = useState(false);
  const [hoveredLayout, setHoveredLayout] = useState<Layout | null>(null);
  const [pulse, setPulse] = useState(true);

  const current = layoutOf(settings.layout);
  const motion = effectOf(settings.motion);
  const speedMs = Number(settings.speed) || 180;
  const animate = !reduceMotion && motion !== "none";

  useEffect(() => {
    setHeight?.(options ? 532 : 500);
  }, [options, setHeight]);

  // Only tick preview animation while the Motion & settings subpage is visible.
  useEffect(() => {
    if (!options || reduceMotion) return;
    const timer = setInterval(() => setPulse((p) => !p), 1100);
    return () => clearInterval(timer);
  }, [options, reduceMotion]);

  if (options) {
    const previewMotion = reduceMotion
      ? instant
      : spring({ duration: Math.max(0.18, Math.min(0.5, (speedMs / 1000) * 1.4)), bounce: 0.14 });
    const rows: readonly [string, string, boolean][] = [
      ["opening", "Opening", false],
      ["closing", "Closing", false],
      ["motion", "Selection", false],
      ["speed", "Duration (ms)", true],
      ["scope", "Workspaces", false],
      ["monitor", "Monitors", false],
      ["backdrop", "Blur backdrop", false],
      ["switch-on-release", "Switch on release", false],
      ["titles", "Window titles", false],
    ];
    return (
      <>
        <TileButton
          width={344}
          height={40}
          form={form}
          tokens={tokens}
          reduceMotion={reduceMotion}
          onPress={() => setOptions(false)}
        >
          <Text x={space.md} y={11} {...type.label} color={color.text} interactive={false}>
            ‹  Layouts
          </Text>
        </TileButton>
        {rows.map(([key, title, mono], i) => {
          const value = settings[key];
          const text = typeof value === "boolean" ? (value ? "On" : "Off") : label(String(value));
          const isStageRow = key === "opening" || key === "closing";
          const hidden = !reduceMotion && isStageRow && entranceOf(value) !== "none" && !pulse;
          const selActive = !reduceMotion && key === "motion" && animate && pulse;
          const selLift = selActive && (motion === "lift" || motion === "bounce") ? -3 : 0;
          const selScale = selActive && (motion === "grow" || motion === "bounce") ? 1.12 : 1;

          return (
            <TileButton
              key={key}
              y={52 + i * 52}
              width={344}
              height={44}
              form={form}
              tokens={tokens}
              reduceMotion={reduceMotion}
              onPress={() => void invoke(`option:${key}`)}
            >
              <Text x={space.md} y={13} {...type.label} color={color.text} interactive={false}>
                {title}
              </Text>
              {i < 3 && (
                <Rect
                  x={170}
                  y={13}
                  width={26}
                  height={18}
                  originX={0.5}
                  originY={0.5}
                  radius={radius.micro - 2}
                  interactive={false}
                  transition={{ default: tween(0.14, easing.snappy), transform: previewMotion }}
                  opacity={hidden ? 0 : 1}
                  transform={
                    isStageRow
                      ? hidden
                        ? stagePose(value, 10)
                        : stageRest
                      : [translate(0, selLift), rotate(0), scale(selScale)]
                  }
                  fill={color.surfacePressed}
                  border={{ width: 1, color: color.accent }}
                />
              )}
              <Text
                x={204}
                y={13}
                width={126}
                align="end"
                font={mono ? type.mono : type.ui}
                size={13}
                weight={500}
                color={color.textSecondary}
                interactive={false}
              >
                {text}  ›
              </Text>
            </TileButton>
          );
        })}
      </>
    );
  }

  return (
    <>
      <TileButton
        width={344}
        height={40}
        primary
        form={form}
        tokens={tokens}
        reduceMotion={reduceMotion}
        onPress={() => void invoke("panel")}
      >
        <Text
          y={11}
          width={344}
          align="center"
          {...type.label}
          color={color.text}
          interactive={false}
        >
          Open window switcher
        </Text>
      </TileButton>

      <Text y={56} {...type.title} color={color.text} interactive={false}>
        Layouts
      </Text>

      {layouts.map((layout, i) => {
        const chosen = current === layout;
        const hovered = hoveredLayout === layout;
        return (
          <TileButton
            key={layout}
            x={(i % 3) * 118}
            y={84 + Math.floor(i / 3) * 88}
            width={108}
            height={80}
            selected={chosen}
            form={form}
            tokens={tokens}
            reduceMotion={reduceMotion}
            onHoverChange={(h) => setHoveredLayout(h ? layout : hovered ? null : hoveredLayout)}
            onPress={() => void invoke(`layout:${layout}`)}
          >
            <ModeArt
              layout={layout}
              selected={chosen}
              hovered={hovered}
              motion={motion}
              speedMs={speedMs}
              reduceMotion={reduceMotion}
              tokens={tokens}
            />
            <Text
              y={56}
              width={108}
              align="center"
              {...type.caption}
              weight={chosen ? 600 : 500}
              color={chosen ? color.text : color.textSecondary}
              interactive={false}
            >
              {label(layout)}
            </Text>
          </TileButton>
        );
      })}

      <TileButton
        y={444}
        width={344}
        height={44}
        form={form}
        tokens={tokens}
        reduceMotion={reduceMotion}
        onPress={() => setOptions(true)}
      >
        <Text x={space.md} y={13} {...type.label} color={color.text} interactive={false}>
          Motion &amp; settings
        </Text>
        <Text
          x={180}
          y={13}
          width={150}
          align="end"
          {...type.caption}
          color={color.textSecondary}
          interactive={false}
        >
          {reduceMotion ? "Reduced" : `${label(motion)}  ›`}
        </Text>
      </TileButton>
    </>
  );
}
