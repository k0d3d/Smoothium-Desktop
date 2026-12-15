// The design tokens, checked where a number can be wrong without anyone seeing
// it: text contrast, monotonic scales, pure-white text and positive motion.
//
// The tokens are TypeScript importing each other as .js, so bundle them for
// node, with the SDK's own motion module behind the one spring they take.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "../../sdk/node_modules/esbuild/lib/main.js";

delete process.env.DESKTOP_OPTIONS;
// The suite may run inside a login session whose profile marker is set; these
// tokens are the defaults, so take the personal policy explicitly.
process.env.DESKTOP_BASELINE = "0";
process.env.DESKTOP_CONFIG = "/nonexistent/smoothium/desktop.json";

const sdk = new URL("../../sdk/src/motion.ts", import.meta.url).pathname;
const result = await build({
  entryPoints: [fileURLToPath(new URL("./tokens.ts", import.meta.url))],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  alias: { smoothium: sdk },
});
const tokens = await import("data:text/javascript;base64,"
  + Buffer.from(result.outputFiles[0].text).toString("base64"));

/** A color as straight-alpha components in 0..1. */
function rgba(hex) {
  const digits = hex.trim().replace("#", "");
  const full = digits.length <= 4
    ? [...digits].map((digit) => digit + digit).join("")
    : digits;
  const channel = (index) => parseInt(full.slice(index * 2, index * 2 + 2), 16) / 255;
  return [channel(0), channel(1), channel(2), full.length === 8 ? channel(3) : 1];
}

/** A color as components, from a hex string or from an existing composite. */
function components(value) {
  return typeof value === "string" ? rgba(value) : value;
}

/** FG drawn over BG, both straight alpha. */
function over(fg, bg) {
  const [r, g, b, a] = components(fg);
  const [br, bgc, bb] = components(bg);
  return [r * a + br * (1 - a), g * a + bgc * (1 - a), b * a + bb * (1 - a), 1];
}

/** WCAG relative luminance. */
function luminance([r, g, b]) {
  const channel = (value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio: 1 for equal colors, 21 for black on white. */
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

test("body text on glass over the desktop base clears WCAG AA", () => {
  const surface = over(tokens.color.glass, tokens.color.base);
  const body = over(tokens.color.text, surface);
  assert.ok(contrast(body, surface) >= 4.5, `body text contrast ${contrast(body, surface).toFixed(2)}`);
  const secondary = over(tokens.color.textSecondary, surface);
  assert.ok(contrast(secondary, surface) >= 4.5,
    `secondary text contrast ${contrast(secondary, surface).toFixed(2)}`);
});

test("text on the accent color is legible in both directions", () => {
  const accent = over(tokens.color.accent, tokens.color.base);
  const onAccent = over(tokens.color.onAccent, accent);
  assert.ok(contrast(onAccent, accent) >= 4.5, `onAccent contrast ${contrast(onAccent, accent).toFixed(2)}`);
  const accentOnBase = contrast(accent, rgba(tokens.color.base));
  assert.ok(accentOnBase >= 4.5, `accent contrast ${accentOnBase.toFixed(2)}`);
});

test("no text token is pure white", () => {
  for (const name of ["text", "textSecondary", "textMuted", "onAccent"]) {
    const [r, g, b, a] = rgba(tokens.color[name]);
    assert.ok(!(r === 1 && g === 1 && b === 1 && a === 1), `${name} is pure white`);
  }
});

test("space and radii grow monotonically", () => {
  const space = Object.values(tokens.space);
  for (let i = 1; i < space.length; i++) assert.ok(space[i] > space[i - 1], `space[${i}] is not larger`);
  const radii = [tokens.radius.micro, tokens.radius.control, tokens.radius.container,
    tokens.radius.rail, tokens.radius.pill];
  for (let i = 1; i < radii.length; i++) assert.ok(radii[i] > radii[i - 1], `radius[${i}] is not larger`);
});

test("type roles carry their family, size and weight", () => {
  assert.equal(tokens.type.ui, "Inter");
  assert.equal(tokens.type.mono, "JetBrains Mono");
  assert.deepEqual(tokens.fontOf("ui"), "Inter");
  assert.deepEqual(tokens.fontOf("mono"), "JetBrains Mono");
  const sizes = ["micro", "caption", "body", "label", "title", "header"].map((name) => tokens.type[name].size);
  assert.deepEqual(sizes, [11, 12, 13, 13, 15, 18]);
  for (const name of ["micro", "caption", "body", "label", "title", "header"]) {
    assert.equal(tokens.type[name].font, tokens.type.ui);
    assert.equal(tokens.type[name].lineHeight, 1.2);
  }
});

test("motion durations, springs and easings are positive where they move", () => {
  for (const [name, seconds] of Object.entries(tokens.duration)) {
    assert.ok(seconds > 0, `duration.${name} is not positive`);
  }
  for (const [name, points] of Object.entries(tokens.easing)) {
    assert.equal(points.length, 4, `easing.${name} is not a cubic-bezier`);
    assert.ok(points[0] >= 0 && points[0] <= 1 && points[2] >= 0 && points[2] <= 1,
      `easing.${name} has an out-of-range x control point`);
  }
  for (const spring of [tokens.springSnappy, tokens.springPop]) {
    assert.equal(spring.type, "spring");
    assert.ok(spring.stiffness > 0 && spring.damping > 0 && spring.mass > 0, "spring is not positive");
  }
});

test("dock metrics agree with the settings they are derived from", () => {
  assert.equal(tokens.dock.iconSize, 32);
  assert.equal(tokens.dock.iconSize, tokens.icons.dock);
  assert.equal(tokens.dock.railWidth, tokens.dock.width + 8);
  assert.equal(tokens.dock.inset, 4);
  assert.equal(tokens.dock.reserve, tokens.dock.railWidth + 8);
  assert.equal(tokens.dock.width, tokens.dock.iconSize + 8);
  assert.equal(tokens.blur, 32);
  assert.equal(tokens.glassFill, tokens.color.glass);
});
