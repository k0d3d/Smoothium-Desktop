// The shell's smallest widgets, built from the frozen tokens.
//
// These are the pieces every part of the desktop composes: a glass or matte
// surface, a square icon button, the workspace switcher's segmented pill and a
// hairline divider. Each one takes its numbers from `tokens.ts`, so a theme
// change reaches all of them at once; none sets a color or a size of its own.

import { useState } from "react";
import { Box, Rect, instant, scale, tween, type BoxProps, type Shadow } from "smoothium";
import { Icon } from "smoothium/ui";
import * as tokens from "./tokens.js";
import { motionFor } from "./motion.js";

export interface SurfaceProps extends Omit<BoxProps, "radius" | "shadow" | "blur"> {
  /** Frosted glass over content, or the opaque matte fallback. Defaults to glass. */
  variant?: "glass" | "matte";
  /** Pixels; defaults to the container radius. */
  radius?: number;
  /** Spread one of `elevation`'s objects here; unchecked, the surface has none. */
  shadow?: Shadow | false;
  /** Backdrop blur in pixels; defaults to the theme's own radius when glass is on. */
  blur?: number | false;
}

/**
 * A rounded surface: a 1px border, an optional shadow and, when the profile
 * allows it, a frosted backdrop. `<Surface shadow={elevation.popup}>` is the
 * floating-panel look.
 */
export function Surface({
  variant = "glass", radius = tokens.radius.container, shadow, blur, children, ...rest
}: SurfaceProps) {
  const frosted = variant === "glass" && tokens.blur > 0;
  return (
    <Box
      radius={radius}
      fill={frosted ? tokens.glassFill : tokens.color.matte}
      border={tokens.border}
      blur={frosted && blur !== false ? (typeof blur === "number" ? blur : tokens.blur) : undefined}
      shadow={shadow === false ? undefined : shadow}
      {...rest}
    >
      {children}
    </Box>
  );
}

export interface IconButtonProps {
  /** The icon file, as `<Icon src>` takes it. */
  src: string;
  /** Its square hit area, in pixels; defaults to 28. */
  size?: number;
  /** The icon's side, in pixels; defaults to the control size, 18. */
  iconSize?: number;
  /** The control's state is on, e.g. a muting toggle. */
  active?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}

/**
 * A square, centered icon button: a hover fill, a darker fill while held, and
 * the accent for an active control. It answers a press on pointer down, as the
 * rest of the desktop does, so its target feels immediate.
 */
export function IconButton({
  src, size = tokens.control.button, iconSize = tokens.icons.control,
  active = false, disabled = false, onPress,
}: IconButtonProps) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const fill = disabled ? undefined
    : held ? tokens.color.surfacePressed
    : hover ? tokens.color.surfaceHover
    : active ? tokens.color.surface
    : undefined;
  const tint = disabled ? tokens.color.textMuted
    : active ? tokens.color.accent
    : hover ? tokens.color.text
    : tokens.color.textSecondary;
  return (
    <Box
      width={size}
      height={size}
      radius={tokens.radius.control}
      fill={fill}
      border={active && !disabled ? tokens.border : undefined}
      alignItems="center"
      justifyContent="center"
      cursor={disabled ? "not-allowed" : "pointer"}
      transform={[scale(held ? 0.97 : 1)]}
      transition={held ? instant : tween(tokens.duration.instant, tokens.easing.snappy)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => { setHover(false); setHeld(false); }}
      onPointerDown={() => {
        if (disabled) return;
        setHeld(true);
        onPress?.();
      }}
      onPointerUp={() => setHeld(false)}
    >
      <Icon src={src} size={iconSize} tint={tint} interactive={false} />
    </Box>
  );
}

export interface WorkspaceItem {
  id: number | string;
  label?: string;
}

export interface WorkspacesProps {
  /** The workspaces, in order: the active one gets the accent thumb. */
  workspaces: readonly WorkspaceItem[];
  /** The index shown as active. */
  active: number;
  /** Called with a workspace's index and the item on a press. */
  onSelect?: (index: number, workspace: WorkspaceItem) => void;
  /** The pill's height, and each hit area's; defaults to 28. */
  height?: number;
}

/**
 * The segmented workspace switcher: a row of dots in a pill, where the active
 * workspace is a 16x6 accent thumb that slides to its new place on a spring.
 * Each workspace has its own 28px-high hit area.
 */
export function Workspaces({
  workspaces, active, onSelect, height = tokens.workspaces.hitHeight,
}: WorkspacesProps) {
  const step = tokens.workspaces.hitWidth + tokens.space.xs;
  return (
    <Box
      flexDirection="row"
      alignItems="center"
      gap={tokens.space.xs}
      paddingX={tokens.space.xs}
      height={height}
      radius={tokens.radius.pill}
      fill={tokens.color.surface}
      cursor="pointer"
      onPointerDown={(event) => {
        const index = Math.max(0, Math.min(workspaces.length - 1,
          Math.floor((event.localX - tokens.space.xs) / step)));
        onSelect?.(index, workspaces[index]);
      }}
    >
      {workspaces.map((workspace) => (
        <Box
          key={workspace.id}
          width={tokens.workspaces.hitWidth}
          height={height}
          alignItems="center"
          justifyContent="center"
        >
          <Rect
            width={tokens.workspaces.dot}
            height={tokens.workspaces.dot}
            radius={tokens.radius.pill}
            fill={tokens.color.surfacePressed}
            interactive={false}
          />
        </Box>
      ))}
      <Rect
        position="absolute"
        x={tokens.space.xs + active * step + (tokens.workspaces.hitWidth - tokens.workspaces.thumb) / 2}
        y={(height - tokens.workspaces.dot) / 2}
        width={tokens.workspaces.thumb}
        height={tokens.workspaces.dot}
        radius={tokens.radius.pill}
        fill={tokens.color.accent}
        transition={motionFor("slidePill")}
        interactive={false}
      />
    </Box>
  );
}

export interface DividerProps {
  /** A line between items of a row rather than of a column. */
  vertical?: boolean;
  /** Its length; without one it stretches across its Box. */
  length?: number;
}

/** A 1px hairline in the subtle border color. */
export function Divider({ vertical = false, length }: DividerProps) {
  return (
    <Rect
      width={vertical ? tokens.hairline.width : length}
      height={vertical ? length : tokens.hairline.width}
      alignSelf={length === undefined ? "stretch" : undefined}
      fill={tokens.color.borderSubtle}
      interactive={false}
    />
  );
}
