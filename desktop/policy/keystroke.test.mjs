import assert from "node:assert/strict";
import test from "node:test";
import {
  buildWebSearchUrl,
  evaluateAnswer,
  evaluateColor,
  evaluateConversion,
  evaluateMath,
  expandSnippet,
  frecencyBoost,
  fuzzyScore,
  normalizeQueryTerm,
  parseQuery,
  recordUsage,
  searchEmojis,
} from "./keystroke.ts";

test("parseQuery detects mode prefixes, guide, and web quicklinks", () => {
  assert.equal(parseQuery(":fire").mode, "emoji");
  assert.equal(parseQuery(":fire").term, "fire");

  assert.equal(parseQuery("> ls -la").mode, "shell");
  assert.equal(parseQuery("> ls -la").arg, "ls -la");

  assert.equal(parseQuery("f readme").mode, "files");
  assert.equal(parseQuery("f readme").arg, "readme");
  assert.equal(parseQuery("~/Projects").mode, "files");
  assert.equal(parseQuery("/etc/hosts").mode, "files");

  assert.equal(parseQuery("cb token").mode, "clipboard");
  assert.equal(parseQuery("sn uuid").mode, "snippets");
  assert.equal(parseQuery("learn").mode, "guide");
  assert.equal(parseQuery("guide").mode, "guide");

  const gh = parseQuery("gh smoothium");
  assert.equal(gh.mode, "root");
  assert.equal(gh.webShortcut?.id, "github");
  assert.equal(gh.webShortcut?.url, "https://github.com/search?q=smoothium");

  const def = parseQuery("? wayland compositor", "root", "duckduckgo");
  assert.equal(def.webShortcut?.id, "duckduckgo");
  assert.equal(def.webShortcut?.url, "https://duckduckgo.com/?q=wayland%20compositor");
});

test("normalizeQueryTerm strips launcher verbs, detects close intent, and cleans punctuation", () => {
  assert.deepEqual(normalizeQueryTerm("launch brave!"), { term: "brave", intent: "launch" });
  assert.deepEqual(normalizeQueryTerm("Switch to Slack?"), { term: "Slack", intent: "launch" });
  assert.deepEqual(normalizeQueryTerm("close firefox"), { term: "firefox", intent: "close" });
  assert.deepEqual(normalizeQueryTerm("quit telegram."), { term: "telegram", intent: "close" });
  assert.deepEqual(normalizeQueryTerm("2 + 2"), { term: "2 + 2", intent: "default" });
});

test("fuzzyScore supports exact, prefix, boundary, acronym, breadcrumb, and multi-word queries", () => {
  const settings = {
    id: "cmd:settings",
    title: "Desktop Settings",
    subtitle: "Appearance, panel, dock, tiling",
    breadcrumb: "Settings > Appearance",
    keywords: ["preferences", "config"],
  };
  const exact = fuzzyScore("Desktop Settings", settings);
  const prefix = fuzzyScore("desk", settings);
  const acronym = fuzzyScore("ds", settings);
  const multi = fuzzyScore("set app", settings);
  const miss = fuzzyScore("zzzzz", settings);

  assert.ok(exact > prefix);
  assert.ok(prefix > 0);
  assert.ok(acronym > 0);
  assert.ok(multi > 0);
  assert.equal(miss, -1);
});

test("frecencyBoost rewards frequent and recent launches and bounds table size", () => {
  const now = 1_700_000_000_000;
  let usage = {};
  usage = recordUsage(usage, "app:brave", now - 60_000);
  usage = recordUsage(usage, "app:brave", now - 30_000);
  usage = recordUsage(usage, "app:old", now - 30 * 24 * 3_600_000);

  assert.ok(frecencyBoost(usage, "app:brave", now) > frecencyBoost(usage, "app:old", now));
  assert.equal(frecencyBoost(usage, "app:never", now), 0);

  let big = {};
  for (let i = 0; i < 15; i++) big = recordUsage(big, `id:${i}`, now + i * 1000, 10);
  assert.equal(Object.keys(big).length, 10);
  assert.equal(big["id:0"], undefined);
  assert.ok(big["id:14"]);
});

test("evaluateMath computes expressions safely without eval", () => {
  assert.equal(evaluateMath("2 + 3 * 4")?.copyValue, "14");
  assert.equal(evaluateMath("(2 + 3) * 4")?.copyValue, "20");
  assert.equal(evaluateMath("2^10")?.copyValue, "1024");
  assert.equal(evaluateMath("sqrt(144) + 8")?.copyValue, "20");
  assert.equal(evaluateMath("2(3 + 4)")?.copyValue, "14");
  assert.equal(evaluateMath("15% of 240")?.copyValue, "36");
  assert.equal(evaluateMath("200 + 15%")?.copyValue, "230");
  assert.equal(evaluateMath("200 - 25%")?.copyValue, "150");
  assert.equal(evaluateMath("1 / 0"), null);
  assert.equal(evaluateMath("firefox"), null);
  assert.equal(evaluateMath("42"), null); // bare single number shouldn't hijack app search
  assert.equal(evaluateMath("=42")?.copyValue, "42");
});

test("evaluateConversion handles length, mass, data, temperature, and number bases", () => {
  const miles = evaluateConversion("100 km to mi");
  assert.equal(miles?.kind, "unit");
  assert.ok(miles?.result.startsWith("62.137"));

  const c = evaluateConversion("72 f to c");
  assert.equal(c?.kind, "unit");
  assert.ok(c?.result.startsWith("22.2222"));

  const k = evaluateConversion("0 c to k");
  assert.equal(k?.result, "273.15 K");

  const mb = evaluateConversion("2.5 gb in mb");
  assert.equal(mb?.result, "2,500 MB");

  const hex = evaluateConversion("255 to hex");
  assert.equal(hex?.result, "0xFF");

  const dec = evaluateConversion("0xff");
  assert.equal(dec?.result, "255");

  const bin = evaluateConversion("42 to bin");
  assert.equal(bin?.result, "0b101010");
});

test("evaluateColor inspects HEX, RGB, and HSL with swatch and alternates", () => {
  const fromHex = evaluateColor("#E5A50A");
  assert.equal(fromHex?.kind, "color");
  assert.equal(fromHex?.swatch, "#E5A50A");
  assert.ok(fromHex?.detail.includes("rgb(229, 165, 10)"));
  assert.equal(fromHex?.alternates?.length, 3);

  const fromShort = evaluateColor("#f80");
  assert.equal(fromShort?.result, "#FF8800");

  const fromRgb = evaluateColor("rgb(229, 165, 10)");
  assert.equal(fromRgb?.result, "#E5A50A");

  const fromHsl = evaluateColor("hsl(0, 100%, 50%)");
  assert.equal(fromHsl?.result, "#FF0000");

  assert.equal(evaluateAnswer("#E5A50A")?.kind, "color");
  assert.equal(evaluateAnswer("10 kg to lb")?.kind, "unit");
  assert.equal(evaluateAnswer("6 * 7")?.kind, "math");
});

test("searchEmojis, expandSnippet, and buildWebSearchUrl work accurately", () => {
  const fire = searchEmojis("fire");
  assert.equal(fire[0]?.char, "🔥");

  const rocket = searchEmojis("deploy");
  assert.ok(rocket.some((e) => e.char === "🚀"));

  const fixed = new Date("2026-12-16T08:05:00.000Z");
  const expanded = expandSnippet("{iso}", fixed);
  assert.equal(expanded, "2026-12-16T08:05:00.000Z");
  assert.match(expandSnippet("{uuid}", fixed), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  assert.equal(buildWebSearchUrl("kagi", "smoothium").url, "https://kagi.com/search?q=smoothium");
  assert.equal(buildWebSearchUrl("unknown", "test").label, "Google");
});
