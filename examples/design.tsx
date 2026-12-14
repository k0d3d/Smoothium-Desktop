// The design board: every token, type role and primitive in one place.
// Run it headless with DESIGN_SHOT=/tmp/design to save design.png:
//   DESIGN_SHOT=/tmp/design SIZE=1200x900 tests/headless.sh examples/design.tsx drive 4
// It is the visual reference for the shell; changing a token should show here.

import { useEffect } from "react";
import { encodePng, Group, Rect, Screen, screenshot, Text, useOutputs, type Color } from "proscenium";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { IconButton, Workspaces } from "./desktop/ui/primitives.js";
import * as tokens from "./desktop/ui/tokens.js";

const swatches: [string, Color][] = [
  ["base", tokens.color.base], ["glass", tokens.color.glass], ["surface", tokens.color.surface],
  ["hover", tokens.color.surfaceHover], ["pressed", tokens.color.surfacePressed],
  ["border", tokens.color.border], ["text", tokens.color.text], ["secondary", tokens.color.textSecondary],
  ["muted", tokens.color.textMuted], ["accent", tokens.color.accent], ["danger", tokens.color.danger],
  ["success", tokens.color.success],
];

const roles = [
  ["micro 11/500", tokens.type.micro], ["caption 12/500", tokens.type.caption],
  ["body 13/400", tokens.type.body], ["label 13/500", tokens.type.label],
  ["title 15/600", tokens.type.title], ["header 18/600", tokens.type.header],
] as const;

export default function Design() {
  const outputs = useOutputs();
  const output = outputs[0];
  useEffect(() => {
    const directory = process.env.DESIGN_SHOT;
    if (!directory || !output) return;
    const timer = setTimeout(async () => {
      const png = await encodePng(await screenshot({output: output.name}));
      await writeFile(join(directory, "design.png"), png);
      console.info(`[design] ${join(directory, "design.png")}`);
    }, 900);
    return () => clearTimeout(timer);
  }, [output]);
  return <Screen>
    <Rect width={1200} height={900} fill={tokens.color.base} />
    <Rect width={1200} height={900} fill={{from: "#1b2330", to: "#2c2033", angle: 120}} />
    <Text x={40} y={32} {...tokens.type.header} color={tokens.color.text}>Proscenium design board</Text>
    <Text x={40} y={58} {...tokens.type.caption} color={tokens.color.textSecondary}>
      {tokens.type.ui} · {tokens.type.mono} · glass {tokens.blur ? "24px" : "off"}
    </Text>

    <Rect x={40} y={92} width={520} height={190} radius={tokens.radius.panel} shadow={tokens.elevation.popup}>
      <Text x={16} y={14} {...tokens.type.title} color={tokens.color.text}>Color</Text>
      {swatches.map(([name, fill], i) => {
        const column = i % 4, row = Math.floor(i / 4);
        return <Rect key={name} x={16 + column * 124} y={44 + row * 44} width={116} height={34}
          radius={tokens.radius.control} fill={fill} border={tokens.border}>
          <Text x={6} y={9} {...tokens.type.micro}
            color={name === "text" || name === "secondary" ? tokens.color.onAccent : tokens.color.text}>
            {name}
          </Text>
        </Rect>;
      })}
    </Rect>

    <Rect x={580} y={92} width={580} height={190} radius={tokens.radius.panel} shadow={tokens.elevation.popup}>
      <Text x={16} y={14} {...tokens.type.title} color={tokens.color.text}>Type and radii</Text>
      {roles.map(([name, role], i) =>
        <Text key={name} x={16} y={42 + i * 22} {...role} color={tokens.color.text}>
          {name} — The quick brown fox
        </Text>)}
      {[6, 8, 12, 14, 20, 999].map((value, i) =>
        <Rect key={value} x={362 + i * 34} y={44} width={26} height={26} radius={value}
          fill={tokens.color.surface} border={tokens.border}>
          <Text y={22} width={26} align="center" {...tokens.type.micro}
            color={tokens.color.textMuted}>{value}</Text>
        </Rect>)}
    </Rect>

    <Rect x={40} y={302} width={520} height={220} radius={tokens.radius.panel} shadow={tokens.elevation.popup}>
      <Text x={16} y={14} {...tokens.type.title} color={tokens.color.text}>Controls</Text>
      <Rect x={16} y={46} width={150} height={32} radius={tokens.radius.control}
        fill={tokens.color.surfacePressed} border={{width: 1, color: tokens.color.accent}}>
        <Text y={8} width={150} align="center" {...tokens.type.caption} color={tokens.color.text}>Active</Text>
      </Rect>
      <Rect x={176} y={46} width={150} height={32} radius={tokens.radius.control} fill={tokens.color.surface}>
        <Text y={8} width={150} align="center" {...tokens.type.caption} color={tokens.color.text}>Resting</Text>
      </Rect>
      <Group x={16} y={96}><Workspaces workspaces={[{id: 1}, {id: 2}, {id: 3}, {id: 4}]} active={1} /></Group>
      <Group x={176} y={96}><IconButton src="/usr/share/icons/Adwaita/symbolic/actions/view-app-grid-symbolic.svg" /></Group>
      <Group x={210} y={96}><IconButton active src="/usr/share/icons/Adwaita/symbolic/status/audio-volume-high-symbolic.svg" /></Group>
      <Text x={16} y={146} {...tokens.type.body} color={tokens.color.textSecondary}>
        Gaps {tokens.space.sm}/{tokens.space.md}/{tokens.space.lg} · controls {tokens.control.button} · dock {tokens.icons.dock}
      </Text>
      <Text x={16} y={170} {...tokens.type.body} color={tokens.color.textMuted}>
        {tokens.dock.railWidth}px rail · {tokens.dock.inset}px inset · {tokens.dock.reserve}px reserve
      </Text>
    </Rect>

    <Rect x={580} y={302} width={580} height={220} radius={tokens.radius.panel}
      fill={{from: "#4b5b74", to: "#a36a3c", angle: 135}}>
      <Rect x={40} y={40} width={220} height={140} radius={tokens.radius.panel} shadow={tokens.elevation.popup}>
        <Text x={16} y={16} {...tokens.type.title} color={tokens.color.text}>Glass over color</Text>
        <Text x={16} y={44} {...tokens.type.body} color={tokens.color.textSecondary}>
          68% fill, 24px blur, a rim that catches light at the top.
        </Text>
      </Rect>
      <Rect x={292} y={40} width={56} height={140} radius={tokens.radius.rail}
        fill={tokens.glassFill} blur={tokens.blur || undefined} border={tokens.border}
        shadow={tokens.elevation.rail} />
    </Rect>

    <Text x={40} y={560} {...tokens.type.title} color={tokens.color.text}>Motion</Text>
    <Text x={40} y={586} {...tokens.type.body} color={tokens.color.textSecondary}>
      pop 0.30s · snappy · exit {tokens.duration.fast}s · reduced via profile
    </Text>
    <Text x={40} y={620} {...tokens.type.body} color={tokens.color.textMuted}>
      Board is a static reference; interactive motion is in the shell.
    </Text>
  </Screen>;
}
