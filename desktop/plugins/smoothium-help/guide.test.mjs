import test from "node:test";
import assert from "node:assert/strict";
import {
  CHAPTERS,
  DOCK_SANDBOX_ZONES,
  KEY_CHALLENGES,
  PLUGIN_FEATURES,
  QUESTS,
  SHORTCUTS,
  SHORTCUT_CATEGORIES,
  SLIDING_WIDTH_PRESETS,
  TIPS,
  calculateTotalXp,
  chapterById,
  completeQuest,
  computeLayoutDemoBoxes,
  defaultProgress,
  explorerRank,
  matchKeyChallenge,
  nextTipIndex,
  parsePluginReadme,
  recordDojoSuccess,
  searchGuide,
} from "./guide.ts";

test("chapters cover all six core Smoothium guide domains with unique IDs and numbers", () => {
  assert.equal(CHAPTERS.length, 6);
  const ids = CHAPTERS.map((c) => c.id);
  assert.deepEqual(ids, ["welcome", "layouts", "docks", "overview", "shortcuts", "plugins"]);
  CHAPTERS.forEach((ch, idx) => {
    assert.equal(ch.number, idx + 1);
    assert.ok(ch.title.length > 0);
    assert.ok(ch.icon.length > 0);
    assert.ok(QUESTS.some((q) => q.id === ch.questId), `missing quest for ${ch.id}`);
  });
  assert.equal(chapterById("docks").id, "docks");
  assert.equal(chapterById("unknown").id, "welcome");
});

test("shortcuts include all key Smoothium chords across categories", () => {
  assert.ok(SHORTCUTS.length >= 25);
  for (const cat of SHORTCUT_CATEGORIES) {
    assert.ok(SHORTCUTS.some((s) => s.category === cat), `empty category: ${cat}`);
  }
  const allChords = SHORTCUTS.map((s) => s.keys.join("+"));
  for (const expected of [
    "Super+Shift+L",
    "Super+R",
    "Super+[",
    "Super+]",
    "Super+Shift+Wheel",
    "Super+D",
    "Super+`",
    "Super+P",
    "Super+Shift+P",
    "Super+Right-Click",
    "Super",
    "Super+Alt+Tab",
    "Super+Space",
    "Super+Shift+V",
    "Super+Shift+R",
    "Super+Shift+S",
    "Print",
    "Super+S",
    "Super+V",
    "Super+L",
    "Super+F1",
  ]) {
    assert.ok(allChords.includes(expected), `missing shortcut chord: ${expected}`);
  }
  // Every shortcut linking to a Dojo challenge references a real challenge
  for (const sc of SHORTCUTS) {
    if (sc.challengeId) {
      assert.ok(
        KEY_CHALLENGES.some((c) => c.id === sc.challengeId),
        `broken challenge link ${sc.challengeId} on ${sc.id}`,
      );
    }
  }
});

test("tips shuffle wraps around cleanly", () => {
  assert.ok(TIPS.length >= 6);
  assert.equal(nextTipIndex(0, TIPS.length), 1);
  assert.equal(nextTipIndex(TIPS.length - 1, TIPS.length), 0);
  assert.equal(nextTipIndex(0, 1), 0);
});

test("interactive layout demo computes bounded miniature windows for all three modes", () => {
  for (const mode of ["floating", "columns", "sliding"]) {
    const boxes = computeLayoutDemoBoxes(mode, 1, 560, 184);
    assert.equal(boxes.length, 4);
    assert.ok(boxes.some((b) => b.focused));
    for (const b of boxes) {
      assert.ok(b.width > 0 && b.height > 0);
      assert.ok(b.y >= 0 && b.y + b.height <= 184);
    }
  }
  // Cycling sliding width presets actually resizes the focused first column
  const narrow = computeLayoutDemoBoxes("sliding", 0, 560, 184)[0].width;
  const wide = computeLayoutDemoBoxes("sliding", SLIDING_WIDTH_PRESETS.length - 1, 560, 184)[0].width;
  assert.ok(wide > narrow);
});

test("dock sandbox includes all 6 zones split evenly across desktop and ontop layers", () => {
  assert.equal(DOCK_SANDBOX_ZONES.length, 6);
  assert.equal(DOCK_SANDBOX_ZONES.filter((z) => z.layer === "desktop").length, 3);
  assert.equal(DOCK_SANDBOX_ZONES.filter((z) => z.layer === "ontop").length, 3);
  assert.ok(PLUGIN_FEATURES.some((p) => p.id === "smoothium-help"));
});

test("explorerRank climbs cleanly through all five Smoothium mastery tiers", () => {
  assert.equal(explorerRank(0).title, "Curious Wanderer");
  assert.equal(explorerRank(0).level, 1);
  assert.equal(explorerRank(75).title, "Glass Navigator");
  assert.equal(explorerRank(175).title, "Tile Architect");
  assert.equal(explorerRank(300).title, "Dock Captain");
  assert.equal(explorerRank(450).title, "Smoothium Master");
  assert.equal(explorerRank(450).nextThreshold, null);
  assert.equal(explorerRank(450).progress, 1);
  assert.equal(explorerRank(-50).xp, 0);
});

test("completeQuest and recordDojoSuccess update progress immutably and award XP", () => {
  const initial = defaultProgress();
  assert.equal(calculateTotalXp(initial), 0);

  const after1 = completeQuest(initial, "visit-welcome");
  assert.notEqual(after1, initial);
  assert.equal(initial.completedQuests.length, 0);
  assert.ok(calculateTotalXp(after1) > 0);

  // Idempotent on duplicate completion
  const dup = completeQuest(after1, "visit-welcome");
  assert.equal(dup, after1);

  // Completing Dojo challenges unlocks first-clear and streak-3 quests
  const d1 = recordDojoSuccess(after1, "dojo-show-desktop", 1);
  assert.ok(d1.completedChallenges.includes("dojo-show-desktop"));
  assert.ok(d1.completedQuests.includes("dojo-first-clear"));
  assert.ok(!d1.completedQuests.includes("dojo-streak-3"));
  assert.equal(d1.bestStreak, 1);

  const d3 = recordDojoSuccess(d1, "dojo-layout-cycle", 3);
  assert.ok(d3.completedQuests.includes("dojo-streak-3"));
  assert.equal(d3.bestStreak, 3);
  assert.ok(calculateTotalXp(d3) > calculateTotalXp(d1));
});

test("matchKeyChallenge accurately grades Smoothium StageKeyEvents", () => {
  const layoutCycle = KEY_CHALLENGES.find((c) => c.id === "dojo-layout-cycle");
  assert.ok(layoutCycle);
  // Exact match (Super+Shift+L, uppercase L from Shift)
  assert.equal(
    matchKeyChallenge({ key: "L", modifiers: ["logo", "shift"], pressed: true, repeat: false }, layoutCycle),
    true,
  );
  // Rejects release or key repeat
  assert.equal(
    matchKeyChallenge({ key: "L", modifiers: ["logo", "shift"], pressed: false, repeat: false }, layoutCycle),
    false,
  );
  assert.equal(
    matchKeyChallenge({ key: "L", modifiers: ["logo", "shift"], pressed: true, repeat: true }, layoutCycle),
    false,
  );
  // Rejects missing shift or extra ctrl
  assert.equal(
    matchKeyChallenge({ key: "l", modifiers: ["logo"], pressed: true }, layoutCycle),
    false,
  );
  assert.equal(
    matchKeyChallenge({ key: "L", modifiers: ["logo", "shift", "control"], pressed: true }, layoutCycle),
    false,
  );

  // Bracket & backtick chords
  const stack = KEY_CHALLENGES.find((c) => c.id === "dojo-stack");
  assert.equal(matchKeyChallenge({ key: "bracketleft", modifiers: ["logo"], pressed: true }, stack), true);
  const ontop = KEY_CHALLENGES.find((c) => c.id === "dojo-ontop-toggle");
  assert.equal(matchKeyChallenge({ key: "grave", modifiers: ["logo"], pressed: true }, ontop), true);
  const wsNext = KEY_CHALLENGES.find((c) => c.id === "dojo-workspace-next");
  assert.equal(matchKeyChallenge({ key: "Page_Down", modifiers: ["logo"], pressed: true }, wsNext), true);
});

test("searchGuide ranks chapters, shortcuts, plugins, dojo challenges, and tips accurately", () => {
  assert.deepEqual(searchGuide(""), []);
  assert.deepEqual(searchGuide("   "), []);

  const slidingHits = searchGuide("sliding");
  assert.ok(slidingHits.length > 0);
  assert.ok(slidingHits.some((r) => r.chapter === "layouts"));

  const dockHits = searchGuide("Super+D");
  assert.ok(dockHits.length > 0);
  assert.equal(dockHits[0].chapter, "docks");
  assert.equal(dockHits[0].challengeId, "dojo-show-desktop");

  const ocrHits = searchGuide("ocr");
  assert.ok(ocrHits.some((r) => r.kind === "plugin" || r.kind === "shortcut"));

  const dojoHits = searchGuide("dojo");
  assert.ok(dojoHits.some((r) => r.kind === "challenge"));

  const dynHits = searchGuide("vram", [
    { id: "system-monitor", name: "System Monitor", description: "Live CPU, RAM, and GPU VRAM telemetry" },
  ]);
  assert.ok(dynHits.some((r) => r.id === "plugin:system-monitor"));
});

test("parsePluginReadme extracts summary, highlights, shortcuts, and settings tables", () => {
  const md = [
    "# System Monitor (`system-monitor`)",
    "",
    "Built-in native plugin for **CPU, Memory, and GPU** telemetry.",
    "",
    "## Features",
    "- **Panel Face:** 3 live vertical micro-bars.",
    "- **Floating HUD:** Draggable glass pill.",
    "",
    "## Shortcuts",
    "| Key | Action |",
    "| --- | --- |",
    "| `Super+Alt+M` | Toggle floating telemetry HUD |",
    "",
    "## Settings",
    "| Key | Type | Default | Range | Description |",
    "| --- | --- | --- | --- | --- |",
    "| `refresh-ms` | `integer` | `1500` | `500`-`5000` | Sampling interval in ms |",
  ].join("\n");
  const parsed = parsePluginReadme(md);
  assert.equal(parsed.summary, "Built-in native plugin for CPU, Memory, and GPU telemetry.");
  assert.equal(parsed.highlights.length, 2);
  assert.deepEqual(parsed.shortcuts, [{ key: "Super+Alt+M", action: "Toggle floating telemetry HUD" }]);
  assert.deepEqual(parsed.settings, [{ key: "refresh-ms", defaultVal: "1500", description: "Sampling interval in ms" }]);
});
