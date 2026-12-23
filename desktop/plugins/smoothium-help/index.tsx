import { readFileSync } from "node:fs";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Group,
  Rect,
  Screen,
  Text,
  instant,
  scale,
  spring,
  translate,
  tween,
  useKeyboardGrab,
  usePersistentState,
  type StageKeyEvent,
} from "smoothium";
import { Icon, ScrollView, TextField, type TextFieldHandle } from "smoothium/ui";
import { notify as shellNotify } from "../../system/notifications.js";
import { popupReveal } from "../../ui/motion.js";
import type { DesktopPlugin, HelpProps, SurfaceProps } from "../../shell/Plugins.js";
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
  type ChapterId,
  type ParsedPluginDoc,
  type HelpProgress,
  type LayoutDemoMode,
  type QuestId,
  type ShortcutCategory,
} from "./guide.js";

const SYM = "/usr/share/icons/Adwaita/symbolic";
const iconSrc = (name: string) => `${SYM}/${name}-symbolic.svg`;

const PROGRESS_KEY = "smoothium-help.progress.v1";

const ALTSCAPE_LAYOUTS = [
  "Grid",
  "Strip",
  "Carousel",
  "Ring",
  "List",
  "Overview",
  "Stack",
  "Dock",
  "Compact",
  "Spread",
  "Columns",
  "Fan",
] as const;

const KEYSTROKE_PREFIXES = [
  { prefix: ":", title: "Emoji & Symbols", example: ":rocket", detail: "Enter copies · Ctrl+Enter pastes" },
  { prefix: "cb", title: "Clipboard History", example: "cb report", detail: "Filter copied entries & paste" },
  { prefix: "f ", title: "File Search", example: "f notes", detail: "Search home or type ~/path" },
  { prefix: "sn", title: "Text Snippets", example: "sn date", detail: "Expand {date}, {time}, {uuid}" },
  { prefix: ">", title: "Shell Command", example: "> uname -a", detail: "Run inline or Ctrl+Enter in terminal" },
  { prefix: "g / gh / ?", title: "Web Quicklinks", example: "gh smoothium", detail: "Jump to Google, GitHub, YT, MDN" },
  { prefix: "15% of 240", title: "Math, Units & HEX", example: "#E5A50A", detail: "Instant answers with color swatches" },
] as const;

type Tokens = HelpProps["tokens"];

function keyCapWidth(label: string, compact: boolean): number {
  const perChar = compact ? 6.6 : 7.4;
  const pad = compact ? 10 : 14;
  return Math.max(compact ? 22 : 26, Math.round(label.length * perChar + pad));
}

function keyCapsTotalWidth(keys: readonly string[], compact: boolean): number {
  const gap = compact ? 3 : 4;
  return keys.reduce((sum, k, i) => sum + keyCapWidth(k, compact) + (i > 0 ? gap : 0), 0);
}

function KeyCapRow({
  keys,
  x,
  y,
  tokens,
  compact = false,
  alignRight = false,
  litKeys,
  successFlash = false,
}: {
  keys: readonly string[];
  x: number;
  y: number;
  tokens: Tokens;
  compact?: boolean;
  alignRight?: boolean;
  litKeys?: ReadonlySet<string>;
  successFlash?: boolean;
}) {
  const { color, hairline, radius, type } = tokens;
  const h = compact ? 20 : 24;
  const gap = compact ? 3 : 4;
  const total = keyCapsTotalWidth(keys, compact);
  let cursor = alignRight ? x - total : x;

  return (
    <Group interactive={false}>
      {keys.map((k, idx) => {
        const w = keyCapWidth(k, compact);
        const cx = cursor;
        cursor += w + gap;
        const isLit = !!litKeys?.has(k.toLowerCase());
        const borderStyle = successFlash
          ? { width: 1, color: color.success }
          : isLit
            ? { width: 1, color: color.accent }
            : hairline;
        const fill = successFlash
          ? color.surfacePressed
          : isLit
            ? color.surfacePressed
            : color.surfaceHover;
        return (
          <Rect
            key={`${k}:${idx}`}
            x={cx}
            y={y}
            width={w}
            height={h}
            radius={radius.micro}
            fill={fill}
            border={borderStyle}
            interactive={false}
          >
            <Text
              y={compact ? 3 : 4}
              width={w}
              align="center"
              {...(compact ? type.micro : type.caption)}
              font={type.mono}
              color={successFlash ? color.success : isLit ? color.accent : color.text}
              maxLines={1}
              interactive={false}
            >
              {k}
            </Text>
          </Rect>
        );
      })}
    </Group>
  );
}

function StudioButton({
  x = 0,
  y = 0,
  width,
  height = 32,
  label,
  icon,
  active = false,
  danger = false,
  disabled = false,
  tokens,
  form,
  reduceMotion,
  press,
}: {
  x?: number;
  y?: number;
  width: number;
  height?: number;
  label?: string;
  icon?: string;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
  tokens: Tokens;
  form: boolean;
  reduceMotion: boolean;
  press: () => void;
}) {
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const { color, easing, hairline, radius, type } = tokens;
  const hoverMotion = reduceMotion ? instant : tween(0.08, easing.snappy);
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;
  const fill = disabled
    ? color.surface
    : held
      ? color.surfacePressed
      : hover
        ? color.surfaceHover
        : active
          ? activeFill
          : color.surface;
  const borderStyle = danger
    ? { width: 1, color: color.danger }
    : active
      ? { width: 1, color: color.accent }
      : hairline;
  const hasBoth = !!(icon && label);
  const ink = danger ? color.danger : color.text;

  return (
    <Rect
      x={x}
      y={y}
      width={width}
      height={height}
      radius={radius.control}
      fill={fill}
      border={borderStyle}
      opacity={disabled ? 0.45 : 1}
      cursor={disabled ? "default" : "pointer"}
      originX={0.5}
      originY={0.5}
      transform={[scale(held && !reduceMotion ? 0.97 : 1)]}
      transition={held ? instant : hoverMotion}
      onPointerEnter={() => {
        if (!disabled) setHover(true);
      }}
      onPointerLeave={() => {
        setHover(false);
        setHeld(false);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (!disabled) {
          setHeld(true);
          press();
        }
      }}
      onPointerUp={() => setHeld(false)}
    >
      {icon && (
        <Icon
          src={iconSrc(icon)}
          size={16}
          x={hasBoth ? 10 : Math.round((width - 16) / 2)}
          y={Math.round((height - 16) / 2)}
          tint={danger ? color.danger : active ? color.accent : color.text}
          interactive={false}
        />
      )}
      {label && (
        <Text
          x={hasBoth ? 32 : 6}
          y={Math.round(height / 2 - 8)}
          width={width - (hasBoth ? 40 : 12)}
          align={hasBoth ? "start" : "center"}
          {...type.label}
          color={ink}
          maxLines={1}
          interactive={false}
        >
          {label}
        </Text>
      )}
    </Rect>
  );
}

function XpBar({
  x,
  y,
  width,
  progress,
  tokens,
  reduceMotion,
}: {
  x: number;
  y: number;
  width: number;
  progress: number;
  tokens: Tokens;
  reduceMotion: boolean;
}) {
  const { color, easing, radius } = tokens;
  const fillW = Math.max(progress > 0 ? 6 : 0, Math.round(width * Math.max(0, Math.min(1, progress))));
  return (
    <Group x={x} y={y} width={width} height={6} interactive={false}>
      <Rect width={width} height={6} radius={radius.pill} fill={color.surfacePressed} interactive={false} />
      {fillW > 0 && (
        <Rect
          width={fillW}
          height={6}
          radius={radius.pill}
          fill={color.accent}
          transition={reduceMotion ? instant : tween(0.22, easing.snappy)}
          interactive={false}
        />
      )}
    </Group>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 Panel Face                                 */
/* -------------------------------------------------------------------------- */

function HelpFace({ tokens, size }: SurfaceProps) {
  const iconSize = Math.min(tokens.icons.control, Math.max(tokens.icons.tray, Math.round(size * 0.48)));
  return (
    <Icon
      src={iconSrc("legacy/help-browser")}
      size={iconSize}
      x={Math.round((size - iconSize) / 2)}
      y={Math.round((size - iconSize) / 2)}
      tint={tokens.color.text}
      interactive={false}
    />
  );
}

/* -------------------------------------------------------------------------- */
/*                                 Panel Sheet                                */
/* -------------------------------------------------------------------------- */

function HelpSheet(props: SurfaceProps) {
  const { tokens, settings, form, reduceMotion, close, setHeight, openHelp } = props;
  const { color, hairline, radius, space, type } = tokens;
  const showQuests = settings["show-quests"] !== false;
  const showDailyTip = settings["daily-tip"] !== false;
  const compactKeycaps = settings["compact-keycaps"] === true;

  const [progress, setProgress] = usePersistentState<HelpProgress>(PROGRESS_KEY, defaultProgress);
  const [tipIdx, setTipIdx] = useState(0);

  const xp = calculateTotalXp(progress);
  const rank = explorerRank(xp);
  const tip = TIPS[tipIdx % TIPS.length]!;
  const essentials = useMemo(() => SHORTCUTS.filter((s) => s.essential).slice(0, 4), []);

  let cursorY = 0;
  const rankY = cursorY;
  if (showQuests) cursorY += 68 + space.md;
  const tipY = cursorY;
  if (showDailyTip) cursorY += 108 + space.md;
  const quickHeaderY = cursorY;
  cursorY += 22;
  const quickListY = cursorY;
  cursorY += essentials.length * 40 + space.sm;
  const ctaY = cursorY;
  const totalHeight = ctaY + 42;

  useEffect(() => {
    setHeight?.(totalHeight);
  }, [setHeight, totalHeight]);

  function launchStudio(section?: string) {
    close?.();
    openHelp?.(section);
  }

  return (
    <Group width={344} height={totalHeight}>
      {showQuests && (
        <Rect
          y={rankY}
          width={344}
          height={68}
          radius={radius.container}
          fill={color.surface}
          border={hairline}
          interactive={false}
        >
          <Icon
            src={iconSrc("status/starred")}
            size={16}
            x={12}
            y={13}
            tint={color.accent}
            interactive={false}
          />
          <Text x={34} y={12} width={186} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
            {rank.title}
          </Text>
          <Text
            x={224}
            y={13}
            width={108}
            align="end"
            maxLines={1}
            {...type.micro}
            font={type.mono}
            color={color.textSecondary}
            interactive={false}
          >
            {`${xp} XP · ${progress.completedQuests.length}/${QUESTS.length}`}
          </Text>
          <XpBar x={12} y={38} width={320} progress={rank.progress} tokens={tokens} reduceMotion={reduceMotion} />
          <Text x={12} y={49} width={320} maxLines={1} {...type.micro} color={color.textMuted} interactive={false}>
            {rank.nextThreshold !== null
              ? `Level ${rank.level} · ${rank.nextThreshold - xp} XP to next rank`
              : `Level ${rank.level} · Maximum Smoothium mastery`}
          </Text>
        </Rect>
      )}

      {showDailyTip && (
        <Rect
          y={tipY}
          width={344}
          height={108}
          radius={radius.container}
          fill={color.surface}
          border={hairline}
        >
          <Text x={12} y={10} width={220} maxLines={1} {...type.micro} color={color.textMuted} interactive={false}>
            TIP OF THE MOMENT
          </Text>
          <StudioButton
            x={256}
            y={8}
            width={76}
            height={24}
            icon="actions/view-refresh"
            label="Next"
            tokens={tokens}
            form={form}
            reduceMotion={reduceMotion}
            press={() => {
              setTipIdx((n) => nextTipIndex(n));
              setProgress((old) => completeQuest(old, "shuffle-tip"));
            }}
          />
          <Text x={12} y={32} width={320} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
            {tip.title}
          </Text>
          <Text x={12} y={54} width={320} maxLines={3} {...type.caption} color={color.textSecondary} interactive={false}>
            {tip.body}
          </Text>
        </Rect>
      )}

      <Text x={4} y={quickHeaderY} width={200} maxLines={1} {...type.micro} color={color.textMuted} interactive={false}>
        ESSENTIAL SHORTCUTS
      </Text>
      <Text
        x={204}
        y={quickHeaderY}
        width={136}
        align="end"
        maxLines={1}
        {...type.micro}
        font={type.mono}
        color={color.textMuted}
        interactive={false}
      >
        Click to explore
      </Text>

      {essentials.map((sc, i) => (
        <Rect
          key={sc.id}
          y={quickListY + i * 40}
          width={344}
          height={36}
          radius={radius.control}
          fill={color.surface}
          border={hairline}
          cursor="pointer"
          onPointerDown={() => launchStudio(sc.chapter)}
        >
          <Text x={12} y={10} width={174} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
            {sc.label}
          </Text>
          <KeyCapRow
            keys={sc.keys}
            x={334}
            y={compactKeycaps ? 8 : 6}
            tokens={tokens}
            compact={compactKeycaps}
            alignRight
          />
        </Rect>
      ))}

      <StudioButton
        y={ctaY}
        width={344}
        height={40}
        icon="legacy/help-browser"
        label="Open Smoothium Help Studio"
        active
        tokens={tokens}
        form={form}
        reduceMotion={reduceMotion}
        press={() => launchStudio()}
      />
      <KeyCapRow keys={["Super", "F1"]} x={334} y={ctaY + 10} tokens={tokens} compact alignRight />
    </Group>
  );
}

/* -------------------------------------------------------------------------- */
/*                       Interactive Help Studio Modal                        */
/* -------------------------------------------------------------------------- */

function normalizedHeldLabels(event: StageKeyEvent): Set<string> {
  const out = new Set<string>();
  for (const mod of event.modifiers) {
    if (mod === "logo") out.add("super");
    else if (mod === "shift") out.add("shift");
    else if (mod === "control") out.add("ctrl");
    else if (mod === "alt") out.add("alt");
  }
  if (event.pressed) {
    const low = event.key.toLowerCase();
    if (low === "super_l" || low === "super_r") out.add("super");
    else if (low === "shift_l" || low === "shift_r") out.add("shift");
    else if (low === "control_l" || low === "control_r") out.add("ctrl");
    else if (low === "alt_l" || low === "alt_r") out.add("alt");
    else if (low === "bracketleft") out.add("[");
    else if (low === "bracketright") out.add("]");
    else if (low === "grave" || low === "asciitilde") out.add("`");
    else if (low === "page_down" || low === "pagedown") out.add("pagedown");
    else if (low === "space") out.add("space");
    else out.add(low);
  }
  return out;
}

function formatPressedChord(event: StageKeyEvent): string {
  const parts: string[] = [];
  if (event.modifiers.includes("logo")) parts.push("Super");
  if (event.modifiers.includes("control")) parts.push("Ctrl");
  if (event.modifiers.includes("alt")) parts.push("Alt");
  if (event.modifiers.includes("shift")) parts.push("Shift");
  const k = event.key;
  if (!/^(Super|Shift|Control|Alt)_[LR]$/.test(k)) {
    const pretty =
      k === "bracketleft"
        ? "["
        : k === "bracketright"
          ? "]"
          : k === "grave"
            ? "`"
            : k === "space"
              ? "Space"
              : k === "Page_Down"
                ? "PageDown"
                : k.length === 1
                  ? k.toUpperCase()
                  : k;
    parts.push(pretty);
  }
  return parts.join(" + ") || event.key;
}

function HelpStudio(props: HelpProps) {
  const { output, outputs, workspaces, plugins, settings, tokens, form, reduceMotion, close, initialSection } = props;
  const { blur, border, color, easing, elevation, glassFill, hairline, radius, space, type } = tokens;

  const showQuests = settings["show-quests"] !== false;
  const compactKeycaps = settings["compact-keycaps"] === true;
  const rawInitial = initialSection || String(settings["default-chapter"] || "welcome");
  const initialPluginDoc = rawInitial.startsWith("plugins:") ? rawInitial.slice("plugins:".length) : null;
  const startingChapter = chapterById(initialPluginDoc ? "plugins" : rawInitial).id;

  const [chapterId, setChapterId] = useState<ChapterId>(startingChapter);
  const [selectedPluginDocId, setSelectedPluginDocId] = useState<string | null>(initialPluginDoc);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [progress, setProgress] = usePersistentState<HelpProgress>(PROGRESS_KEY, defaultProgress);
  const [tipIdx, setTipIdx] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);

  // Interactive Layout Sandbox state
  const [demoMode, setDemoMode] = useState<LayoutDemoMode>("sliding");
  const [widthPresetIdx, setWidthPresetIdx] = useState(1);

  // Interactive 4-Layer Dock Sandbox state
  const [sandboxShowDesktop, setSandboxShowDesktop] = useState(false);
  const [sandboxHideOntop, setSandboxHideOntop] = useState(false);
  const [sandboxTranslucent, setSandboxTranslucent] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState<string>("ontop-top-right");

  // Shortcuts filter & Keystroke Dojo state
  const [shortcutFilter, setShortcutFilter] = useState<ShortcutCategory | "All">("All");
  const [dojoActive, setDojoActive] = useState(false);
  const [challengeIdx, setChallengeIdx] = useState(0);
  const [streak, setStreak] = useState(0);
  const [litKeys, setLitKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [lastChordText, setLastChordText] = useState("");
  const [dojoFlash, setDojoFlash] = useState<string | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<TextFieldHandle>(null);

  const chapter = chapterById(chapterId);
  const challenge = KEY_CHALLENGES[challengeIdx % KEY_CHALLENGES.length]!;
  const xp = calculateTotalXp(progress);
  const rank = explorerRank(xp);

  const markQuest = (questId: QuestId) => {
    setProgress((old) => completeQuest(old, questId));
  };

  // Mark chapter visit quest automatically whenever user navigates to a chapter
  useEffect(() => {
    markQuest(chapter.questId);
  }, [chapter.questId]);

  // Mark search quest when user types a search query
  useEffect(() => {
    if (query.trim().length >= 2) {
      markQuest("run-search");
    }
  }, [query]);

  useEffect(
    () => () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    },
    [],
  );

  // Live snapshot of desktop telemetry for the Welcome Live Tour
  const liveSnapshot = useMemo(() => {
    const clients = workspaces.windows().clients;
    const activePlugins = plugins.filter((p) => p.active).length;
    const wsIndex = Math.max(0, workspaces.order.indexOf(workspaces.active)) + 1;
    return {
      monitors: outputs.length,
      workspacesCount: workspaces.order.length,
      activeWorkspaceNum: wsIndex,
      windowsCount: clients.length,
      activePlugins,
      totalPlugins: plugins.length,
    };
  }, [outputs.length, workspaces, plugins]);

  // Dynamically load & parse each installed plugin's README.md so Smoothium Help stays centralized.
  const pluginDocs = useMemo(() => {
    const map = new Map<string, ParsedPluginDoc>();
    for (const p of plugins) {
      if (!p.docPath) continue;
      try {
        map.set(p.id, parsePluginReadme(readFileSync(p.docPath, "utf8")));
      } catch {}
    }
    return map;
  }, [plugins]);

  const searchResults = useMemo(
    () =>
      searchGuide(
        query,
        plugins.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description || pluginDocs.get(p.id)?.summary,
          highlights: pluginDocs.get(p.id)?.highlights,
        })),
      ),
    [query, plugins, pluginDocs],
  );
  const isSearching = query.trim().length > 0;

  function jumpToChallenge(challengeId: string) {
    const idx = KEY_CHALLENGES.findIndex((c) => c.id === challengeId);
    if (idx >= 0) setChallengeIdx(idx);
    setQuery("");
    setChapterId("shortcuts");
    setDojoActive(true);
    setDojoFlash(null);
    setLastChordText("");
  }

  function advanceChallenge(random = false) {
    setDojoFlash(null);
    setLastChordText("");
    setChallengeIdx((prev) => {
      if (random && KEY_CHALLENGES.length > 1) {
        let next = (prev + 1 + Math.floor(Math.random() * (KEY_CHALLENGES.length - 1))) % KEY_CHALLENGES.length;
        if (next === prev) next = (prev + 1) % KEY_CHALLENGES.length;
        return next;
      }
      return (prev + 1) % KEY_CHALLENGES.length;
    });
  }

  // Keyboard grab when search TextField is not focused
  useKeyboardGrab(
    searchFocused
      ? null
      : (event: StageKeyEvent) => {
          if (dojoActive && chapterId === "shortcuts" && !isSearching) {
            setLitKeys(normalizedHeldLabels(event));
            if (!event.pressed) return;
            if (event.key === "Escape") {
              setDojoActive(false);
              setLitKeys(new Set());
              setLastChordText("");
              return;
            }
            if (!event.repeat) {
              setLastChordText(formatPressedChord(event));
              if (matchKeyChallenge(event, challenge)) {
                const nextStreak = streak + 1;
                setStreak(nextStreak);
                setProgress((old) => recordDojoSuccess(old, challenge.id, nextStreak));
                setDojoFlash(`Nice! ${challenge.keys.join(" + ")} nailed · +${challenge.xp} XP`);
                if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
                flashTimerRef.current = setTimeout(() => {
                  setDojoFlash(null);
                  setLitKeys(new Set());
                  setChallengeIdx((prev) => (prev + 1) % KEY_CHALLENGES.length);
                }, 900);
              } else if (!/^(Super|Shift|Control|Alt)_[LR]$/.test(event.key)) {
                setStreak(0);
              }
            }
            return;
          }

          if (!event.pressed || event.repeat) return;
          if (event.key === "Escape") {
            if (confirmReset) {
              setConfirmReset(false);
              return;
            }
            if (isSearching) {
              setQuery("");
              return;
            }
            close();
            return;
          }
          if (event.modifiers.length === 0) {
            if (event.key === "slash" || event.text === "/") {
              searchRef.current?.focus();
              return;
            }
            const digit = Number(event.text || event.key);
            if (digit >= 1 && digit <= CHAPTERS.length) {
              setQuery("");
              setChapterId(CHAPTERS[digit - 1]!.id);
              return;
            }
          }
        },
  );

  // Modal dimensions clamped neatly inside output work bounds
  const width = Math.min(920, Math.max(420, output.width - 32));
  const height = Math.min(640, Math.max(380, output.height - 32));
  const x = Math.round((output.width - width) / 2);
  const y = Math.round((output.height - height) / 2);

  const sidebarW = width >= 720 ? 212 : 60;
  const collapsed = sidebarW <= 60;
  const headerH = 64;
  const footerH = 52;
  const bodyX = sidebarW + space.lg;
  const bodyW = width - sidebarW - space.lg * 2;
  const bodyH = height - headerH - footerH;
  const innerW = bodyW - 12; // reserve scrollbar breathing room

  const demoMotion = reduceMotion ? instant : spring({ duration: 0.34, bounce: 0.14 });
  const layerMotion = reduceMotion ? instant : tween(0.24, easing.snappy);

  /* -------------------------- Build Scrollable Body -------------------------- */
  const nodes: ReactNode[] = [];
  let cy = 0;

  if (isSearching) {
    nodes.push(
      <Text key="search-meta" y={cy} width={innerW} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
        {searchResults.length
          ? `${searchResults.length} matching ${searchResults.length === 1 ? "result" : "results"} for "${query.trim()}"`
          : `No results for "${query.trim()}". Try "sliding", "dock", "altscape", or "Super+D".`}
      </Text>,
    );
    cy += 26;

    for (const res of searchResults) {
      const rowH = 62;
      const badgeLabel =
        res.kind === "chapter"
          ? "Chapter"
          : res.kind === "shortcut"
            ? "Shortcut"
            : res.kind === "challenge"
              ? "Dojo"
              : res.kind === "plugin"
                ? "Plugin"
                : "Tip";
      const hasPractice = !!res.challengeId;
      const rowY = cy;
      nodes.push(
        <Rect
          key={res.id}
          y={rowY}
          width={innerW}
          height={rowH}
          radius={radius.container}
          fill={color.surface}
          border={hairline}
          cursor="pointer"
          onPointerDown={() => {
            if (hasPractice && res.kind === "challenge") {
              jumpToChallenge(res.challengeId!);
            } else if (res.kind === "plugin" && res.id.startsWith("plugin:")) {
              setQuery("");
              setChapterId("plugins");
              setSelectedPluginDocId(res.id.slice("plugin:".length));
            } else {
              setQuery("");
              setChapterId(res.chapter);
              setSelectedPluginDocId(null);
            }
          }}
        >
          <Rect x={12} y={11} width={66} height={20} radius={radius.micro} fill={color.surfacePressed} border={hairline} interactive={false}>
            <Text y={3} width={66} align="center" {...type.micro} font={type.mono} color={color.textSecondary} maxLines={1} interactive={false}>
              {badgeLabel}
            </Text>
          </Rect>
          <Text x={86} y={11} width={innerW - 260} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
            {res.title}
          </Text>
          <Text x={12} y={36} width={innerW - 120} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
            {res.subtitle}
          </Text>
          {res.keys && res.keys.length > 0 && (
            <KeyCapRow
              keys={res.keys}
              x={innerW - (hasPractice ? 92 : 12)}
              y={10}
              tokens={tokens}
              compact={compactKeycaps}
              alignRight
            />
          )}
          {hasPractice && (
            <StudioButton
              x={innerW - 84}
              y={15}
              width={72}
              height={32}
              label="Practice"
              active
              tokens={tokens}
              form={form}
              reduceMotion={reduceMotion}
              press={() => jumpToChallenge(res.challengeId!)}
            />
          )}
        </Rect>,
      );
      cy += rowH + space.sm;
    }
  } else if (chapterId === "welcome") {
    // Tagline & summary
    nodes.push(
      <Text key="w-tag" y={cy} width={innerW} maxLines={2} {...type.body} color={color.textSecondary} interactive={false}>
        {chapter.summary}
      </Text>,
    );
    cy += 44;

    // Live System Pulse strip (4 live cards)
    nodes.push(
      <Text key="w-pulse-h" y={cy} width={innerW} maxLines={1} {...type.title} color={color.text} interactive={false}>
        Live Session Pulse
      </Text>,
    );
    cy += 26;

    const pulseItems = [
      { label: "Monitors", value: String(liveSnapshot.monitors), detail: output.name, icon: "devices/video-display" },
      { label: "Workspaces", value: `${liveSnapshot.activeWorkspaceNum}/${liveSnapshot.workspacesCount}`, detail: "Active strip", icon: "actions/view-grid" },
      { label: "Open Windows", value: String(liveSnapshot.windowsCount), detail: "Across outputs", icon: "ui/focus-windows" },
      { label: "Active Plugins", value: `${liveSnapshot.activePlugins}/${liveSnapshot.totalPlugins}`, detail: "Composable slots", icon: "mimetypes/application-x-addon" },
    ];
    const cardGap = space.sm;
    const cardW = Math.floor((innerW - cardGap * 3) / 4);
    nodes.push(
      <Group key="w-pulse-row" y={cy} width={innerW} height={78}>
        {pulseItems.map((m, i) => (
          <Rect
            key={m.label}
            x={i * (cardW + cardGap)}
            width={cardW}
            height={78}
            radius={radius.container}
            fill={color.surface}
            border={hairline}
            interactive={false}
          >
            <Icon src={iconSrc(m.icon)} size={15} x={12} y={12} tint={color.accent} interactive={false} />
            <Text x={32} y={12} width={cardW - 42} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
              {m.label}
            </Text>
            <Text x={12} y={32} width={cardW - 24} maxLines={1} {...type.header} font={type.mono} color={color.text} interactive={false}>
              {m.value}
            </Text>
            <Text x={12} y={56} width={cardW - 24} maxLines={1} {...type.micro} color={color.textMuted} interactive={false}>
              {m.detail}
            </Text>
          </Rect>
        ))}
      </Group>,
    );
    cy += 78 + space.lg;

    // 4-Layer Architecture Cards
    nodes.push(
      <Text key="w-layers-h" y={cy} width={innerW} maxLines={1} {...type.title} color={color.text} interactive={false}>
        Four-Layer Compositor Architecture
      </Text>,
    );
    cy += 26;

    for (const h of chapter.highlights) {
      nodes.push(
        <Rect
          key={h.title}
          y={cy}
          width={innerW}
          height={60}
          radius={radius.container}
          fill={color.surface}
          border={hairline}
          interactive={false}
        >
          <Rect x={12} y={12} width={58} height={22} radius={radius.micro} fill={color.surfacePressed} border={hairline} interactive={false}>
            <Text y={4} width={58} align="center" {...type.micro} font={type.mono} color={color.accent} maxLines={1} interactive={false}>
              {h.badge}
            </Text>
          </Rect>
          <Text x={80} y={11} width={innerW - 200} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
            {h.title}
          </Text>
          <Text x={80} y={31} width={innerW - 96} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
            {h.detail}
          </Text>
          {h.keys && <KeyCapRow keys={h.keys} x={innerW - 12} y={10} tokens={tokens} compact={compactKeycaps} alignRight />}
        </Rect>,
      );
      cy += 60 + space.sm;
    }

    cy += space.sm;
    // Interactive Tip Shuffler
    const currentTip = TIPS[tipIdx % TIPS.length]!;
    nodes.push(
      <Rect key="w-tip-card" y={cy} width={innerW} height={96} radius={radius.container} fill={color.surface} border={hairline}>
        <Icon src={iconSrc("status/starred")} size={16} x={14} y={14} tint={color.accent} interactive={false} />
        <Text x={36} y={13} width={220} maxLines={1} {...type.micro} color={color.textMuted} interactive={false}>
          {`PRO TIP · ${(tipIdx % TIPS.length) + 1} / ${TIPS.length}`}
        </Text>
        <StudioButton
          x={innerW - 196}
          y={10}
          width={88}
          height={28}
          icon="actions/view-refresh"
          label="Shuffle"
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => {
            setTipIdx((n) => nextTipIndex(n));
            markQuest("shuffle-tip");
          }}
        />
        <StudioButton
          x={innerW - 100}
          y={10}
          width={88}
          height={28}
          label="Explore"
          active
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => setChapterId(currentTip.chapter)}
        />
        <Text x={14} y={40} width={innerW - 28} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
          {currentTip.title}
        </Text>
        <Text x={14} y={60} width={innerW - 28} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
          {currentTip.body}
        </Text>
      </Rect>,
    );
    cy += 96 + space.lg;

    // Explorer Quests Checklist (if enabled)
    if (showQuests) {
      nodes.push(
        <Text key="w-quests-h" y={cy} width={innerW} maxLines={1} {...type.title} color={color.text} interactive={false}>
          {`Explorer Quests · ${progress.completedQuests.length} of ${QUESTS.length} Complete`}
        </Text>,
      );
      cy += 26;

      const cols = 2;
      const qGap = space.sm;
      const qW = Math.floor((innerW - qGap) / cols);
      const qH = 54;
      for (let i = 0; i < QUESTS.length; i++) {
        const q = QUESTS[i]!;
        const done = progress.completedQuests.includes(q.id);
        const col = i % cols;
        const row = Math.floor(i / cols);
        nodes.push(
          <Rect
            key={q.id}
            x={col * (qW + qGap)}
            y={cy + row * (qH + qGap)}
            width={qW}
            height={qH}
            radius={radius.control}
            fill={done ? color.surfacePressed : color.surface}
            border={done ? { width: 1, color: color.success } : hairline}
            cursor="pointer"
            onPointerDown={() => setChapterId(q.chapter)}
          >
            <Icon
              src={iconSrc(done ? "ui/checkbox-checked" : "status/starred")}
              size={15}
              x={10}
              y={11}
              tint={done ? color.success : color.textMuted}
              interactive={false}
            />
            <Text x={30} y={9} width={qW - 84} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
              {q.title}
            </Text>
            <Text
              x={qW - 52}
              y={10}
              width={42}
              align="end"
              maxLines={1}
              {...type.micro}
              font={type.mono}
              color={done ? color.success : color.accent}
              interactive={false}
            >
              {`+${q.xp}`}
            </Text>
            <Text x={30} y={29} width={qW - 40} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
              {q.detail}
            </Text>
          </Rect>,
        );
      }
      cy += Math.ceil(QUESTS.length / cols) * (qH + qGap) + space.sm;
    }
  } else if (chapterId === "layouts") {
    nodes.push(
      <Text key="l-sum" y={cy} width={innerW} maxLines={2} {...type.body} color={color.textSecondary} interactive={false}>
        {chapter.summary}
      </Text>,
    );
    cy += 42;

    // Interactive Mini-Desktop Preview Card
    const previewCardH = 290;
    const monitorW = innerW - 24;
    const monitorH = 184;
    const demoBoxes = computeLayoutDemoBoxes(demoMode, widthPresetIdx, monitorW, monitorH);
    const widthPct = Math.round(SLIDING_WIDTH_PRESETS[widthPresetIdx % SLIDING_WIDTH_PRESETS.length]! * 100);
    const modes: { id: LayoutDemoMode; label: string }[] = [
      { id: "floating", label: "Floating" },
      { id: "columns", label: "Columns" },
      { id: "sliding", label: "Sliding Tiles" },
    ];

    nodes.push(
      <Rect key="l-demo" y={cy} width={innerW} height={previewCardH} radius={radius.container} fill={color.surface} border={hairline}>
        <Text x={12} y={12} width={220} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
          Live Interactive Layout Preview
        </Text>
        {/* Mode segmented buttons */}
        {modes.map((m, i) => (
          <StudioButton
            key={m.id}
            x={12 + i * 112}
            y={38}
            width={104}
            height={30}
            label={m.label}
            active={demoMode === m.id}
            tokens={tokens}
            form={form}
            reduceMotion={reduceMotion}
            press={() => {
              setDemoMode(m.id);
              markQuest("try-layout-demo");
            }}
          />
        ))}
        {demoMode === "sliding" && (
          <StudioButton
            x={innerW - 156}
            y={38}
            width={144}
            height={30}
            label={`Width ${widthPct}% (Super+R)`}
            active
            tokens={tokens}
            form={form}
            reduceMotion={reduceMotion}
            press={() => {
              setWidthPresetIdx((n) => (n + 1) % SLIDING_WIDTH_PRESETS.length);
              markQuest("try-layout-demo");
            }}
          />
        )}

        {/* Miniature Monitor Frame */}
        <Rect
          x={12}
          y={78}
          width={monitorW}
          height={monitorH}
          radius={radius.container}
          fill={color.base}
          border={border}
          clip
        >
          {/* Miniature top bar hint */}
          <Rect width={monitorW} height={8} fill={color.surface} interactive={false} />
          <Group y={6} width={monitorW} height={monitorH - 6} interactive={false}>
            {demoBoxes.map((b) => (
              <Rect
                key={b.id}
                x={b.x}
                y={b.y}
                width={b.width}
                height={b.height}
                radius={radius.control}
                fill={b.focused ? color.surfacePressed : color.surfaceHover}
                border={b.focused ? { width: 1.5, color: color.accent } : hairline}
                transition={demoMotion}
                interactive={false}
              >
                <Rect x={8} y={8} width={Math.min(48, Math.max(16, b.width - 16))} height={4} radius={radius.pill}
                  fill={b.focused ? color.accent : color.textMuted} interactive={false} />
                <Text
                  x={8}
                  y={18}
                  width={Math.max(20, b.width - 16)}
                  maxLines={1}
                  {...type.micro}
                  font={type.mono}
                  color={b.focused ? color.text : color.textSecondary}
                  interactive={false}
                >
                  {b.label}
                </Text>
                {b.stacked && (
                  <Text
                    x={8}
                    y={Math.max(32, b.height - 20)}
                    width={Math.max(20, b.width - 16)}
                    maxLines={1}
                    {...type.micro}
                    color={color.textMuted}
                    interactive={false}
                  >
                    Stacked col
                  </Text>
                )}
              </Rect>
            ))}
          </Group>
        </Rect>

        <Text x={12} y={previewCardH - 22} width={innerW - 24} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
          {demoMode === "floating"
            ? "Floating: drag freely, snap to left/right/top edges, or hold 1.5s at an edge to carry windows across workspaces."
            : demoMode === "columns"
              ? "Columns: master on the left, stack on the right. Drag the center divider or tap Super+Shift+T to rotate presets."
              : "Sliding Tiles: horizontal ribbon — Super+R cycles width, Super+[ / ] stacks, Super+Shift+Wheel pans."}
        </Text>
      </Rect>,
    );
    cy += previewCardH + space.lg;

    // Layout Shortcut Cards
    nodes.push(
      <Text key="l-sc-h" y={cy} width={innerW} maxLines={1} {...type.title} color={color.text} interactive={false}>
        Layout & Tiling Shortcuts
      </Text>,
    );
    cy += 26;

    const layoutShortcuts = SHORTCUTS.filter((s) => s.category === "Layouts & Tiling");
    for (const sc of layoutShortcuts) {
      nodes.push(
        <Rect key={sc.id} y={cy} width={innerW} height={48} radius={radius.control} fill={color.surface} border={hairline}>
          <Text x={12} y={7} width={innerW - 250} maxLines={1} {...type.label} color={color.text} interactive={false}>
            {sc.label}
          </Text>
          <Text x={12} y={26} width={innerW - 250} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
            {sc.detail}
          </Text>
          <KeyCapRow
            keys={sc.keys}
            x={innerW - (sc.challengeId ? 90 : 12)}
            y={compactKeycaps ? 14 : 12}
            tokens={tokens}
            compact={compactKeycaps}
            alignRight
          />
          {sc.challengeId && (
            <StudioButton
              x={innerW - 82}
              y={10}
              width={70}
              height={28}
              label="Practice"
              tokens={tokens}
              form={form}
              reduceMotion={reduceMotion}
              press={() => jumpToChallenge(sc.challengeId!)}
            />
          )}
        </Rect>,
      );
      cy += 48 + space.xs;
    }
  } else if (chapterId === "docks") {
    nodes.push(
      <Text key="d-sum" y={cy} width={innerW} maxLines={2} {...type.body} color={color.textSecondary} interactive={false}>
        {chapter.summary}
      </Text>,
    );
    cy += 42;

    const selectedZone = DOCK_SANDBOX_ZONES.find((z) => z.id === selectedZoneId) ?? DOCK_SANDBOX_ZONES[0]!;
    const sandboxH = 316;
    const mapW = innerW - 24;
    const mapH = 196;

    nodes.push(
      <Rect key="d-sandbox" y={cy} width={innerW} height={sandboxH} radius={radius.container} fill={color.surface} border={hairline}>
        <Text x={12} y={12} width={280} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
          Live 4-Layer Dock Sandbox
        </Text>

        {/* Interactive layer toggles */}
        <StudioButton
          x={12}
          y={38}
          width={168}
          height={30}
          label={sandboxShowDesktop ? "Show Desktop: ON" : "Show Desktop (Super+D)"}
          active={sandboxShowDesktop}
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => {
            setSandboxShowDesktop((v) => !v);
            markQuest("try-dock-sandbox");
          }}
        />
        <StudioButton
          x={188}
          y={38}
          width={162}
          height={30}
          label={sandboxHideOntop ? "On-Top Docks: HIDDEN" : "Hide On-Top (Super+`)"}
          active={sandboxHideOntop}
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => {
            setSandboxHideOntop((v) => !v);
            markQuest("try-dock-sandbox");
          }}
        />
        <StudioButton
          x={358}
          y={38}
          width={136}
          height={30}
          label={sandboxTranslucent ? "Opacity: 65%" : "Opacity: 100%"}
          active={sandboxTranslucent}
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => {
            setSandboxTranslucent((v) => !v);
            markQuest("try-dock-sandbox");
          }}
        />

        {/* Miniature 4-Layer Monitor Map */}
        <Rect x={12} y={78} width={mapW} height={mapH} radius={radius.container} fill={color.base} border={border} clip>
          {/* Layer 1: Desktop Dock Zones (always over wallpaper, revealed when Layer 2 slides away) */}
          {DOCK_SANDBOX_ZONES.filter((z) => z.layer === "desktop").map((z) => {
            const zx = Math.round(z.x * mapW);
            const zy = Math.round(z.y * mapH);
            const zw = Math.round(z.width * mapW);
            const zh = Math.round(z.height * mapH);
            const sel = z.id === selectedZone.id;
            return (
              <Rect
                key={z.id}
                x={zx}
                y={zy}
                width={zw}
                height={zh}
                radius={radius.control}
                fill={sel ? color.surfacePressed : color.surface}
                border={sel ? { width: 1.5, color: color.accent } : hairline}
                cursor="pointer"
                onPointerDown={() => {
                  setSelectedZoneId(z.id);
                  markQuest("try-dock-sandbox");
                }}
              >
                <Rect width={zw} height={18} radius={radius.micro} fill={color.surfaceHover} interactive={false}>
                  <Text x={6} y={3} width={zw - 12} maxLines={1} {...type.micro} font={type.mono} color={color.text} interactive={false}>
                    {`L1 · ${z.label}`}
                  </Text>
                </Rect>
                <Text x={6} y={24} width={zw - 12} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
                  {z.sampleApp}
                </Text>
              </Rect>
            );
          })}

          {/* Layer 2: Workspace Windows (slide down & fade out when Show Desktop is active) */}
          <Group
            width={mapW}
            height={mapH}
            opacity={sandboxShowDesktop ? 0 : 0.9}
            transform={[translate(0, sandboxShowDesktop ? 28 : 0)]}
            transition={layerMotion}
            interactive={false}
          >
            <Rect
              x={Math.round(mapW * 0.14)}
              y={Math.round(mapH * 0.14)}
              width={Math.round(mapW * 0.48)}
              height={Math.round(mapH * 0.72)}
              radius={radius.control}
              fill={color.matte}
              border={border}
              interactive={false}
            >
              <Text
                x={12}
                y={Math.max(46, Math.round(mapH * 0.72) - 52)}
                width={Math.round(mapW * 0.48) - 24}
                maxLines={1}
                {...type.caption}
                weight={600}
                color={color.text}
                interactive={false}
              >
                Layer 2 · Workspace Window
              </Text>
              <Text
                x={12}
                y={Math.max(66, Math.round(mapH * 0.72) - 32)}
                width={Math.round(mapW * 0.48) - 24}
                maxLines={2}
                {...type.micro}
                color={color.textSecondary}
                interactive={false}
              >
                Toggle Show Desktop (Super+D) to slide this away and expose Layer 1 widgets.
              </Text>
            </Rect>
          </Group>

          {/* Layer 3: On-Top Dock Zones (float above workspaces, toggleable via Super+` and translucent!) */}
          <Group
            width={mapW}
            height={mapH}
            opacity={sandboxHideOntop ? 0 : sandboxTranslucent ? 0.65 : 1}
            transform={[translate(0, sandboxHideOntop ? -18 : 0)]}
            transition={layerMotion}
            interactive={!sandboxHideOntop}
          >
            {DOCK_SANDBOX_ZONES.filter((z) => z.layer === "ontop").map((z) => {
              const zx = Math.round(z.x * mapW);
              const zy = Math.round(z.y * mapH);
              const zw = Math.round(z.width * mapW);
              const zh = Math.round(z.height * mapH);
              const sel = z.id === selectedZone.id;
              return (
                <Rect
                  key={z.id}
                  x={zx}
                  y={zy}
                  width={zw}
                  height={zh}
                  radius={radius.control}
                  fill={sel ? color.surfacePressed : color.matte}
                  border={sel ? { width: 1.5, color: color.accent } : { width: 1, color: color.border }}
                  cursor="pointer"
                  onPointerDown={() => {
                    setSelectedZoneId(z.id);
                    markQuest("try-dock-sandbox");
                  }}
                >
                  <Rect width={zw} height={18} radius={radius.micro} fill={color.surfaceHover} interactive={false}>
                    <Text x={6} y={3} width={zw - 12} maxLines={1} {...type.micro} font={type.mono} color={color.accent} interactive={false}>
                      {`L3 · ${z.label}`}
                    </Text>
                  </Rect>
                  <Text x={6} y={24} width={zw - 12} maxLines={1} {...type.micro} color={color.text} interactive={false}>
                    {z.sampleApp}
                  </Text>
                </Rect>
              );
            })}
          </Group>
        </Rect>

        {/* Selected Zone Inspector Footer */}
        <Text x={12} y={284} width={innerW - 24} maxLines={1} {...type.caption} color={color.text} interactive={false}>
          {`${selectedZone.label} (${selectedZone.layer === "desktop" ? "Layer 1 Desktop Dock" : "Layer 3 On-Top Dock"}) · Example: ${selectedZone.sampleApp} · Bind with ${selectedZone.layer === "desktop" ? "Super+Shift+P" : "Super+P"}`}
        </Text>
      </Rect>,
    );
    cy += sandboxH + space.lg;

    // Dock highlight & shortcut cards
    nodes.push(
      <Text key="d-sc-h" y={cy} width={innerW} maxLines={1} {...type.title} color={color.text} interactive={false}>
        Stacked Dock Controls
      </Text>,
    );
    cy += 26;

    const dockShortcuts = SHORTCUTS.filter((s) => s.category === "Stacked Docks & Windows");
    for (const sc of dockShortcuts) {
      nodes.push(
        <Rect key={sc.id} y={cy} width={innerW} height={48} radius={radius.control} fill={color.surface} border={hairline}>
          <Text x={12} y={7} width={innerW - 250} maxLines={1} {...type.label} color={color.text} interactive={false}>
            {sc.label}
          </Text>
          <Text x={12} y={26} width={innerW - 250} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
            {sc.detail}
          </Text>
          <KeyCapRow
            keys={sc.keys}
            x={innerW - (sc.challengeId ? 90 : 12)}
            y={compactKeycaps ? 14 : 12}
            tokens={tokens}
            compact={compactKeycaps}
            alignRight
          />
          {sc.challengeId && (
            <StudioButton
              x={innerW - 82}
              y={10}
              width={70}
              height={28}
              label="Practice"
              tokens={tokens}
              form={form}
              reduceMotion={reduceMotion}
              press={() => jumpToChallenge(sc.challengeId!)}
            />
          )}
        </Rect>,
      );
      cy += 48 + space.xs;
    }
  } else if (chapterId === "overview") {
    nodes.push(
      <Text key="o-sum" y={cy} width={innerW} maxLines={2} {...type.body} color={color.textSecondary} interactive={false}>
        {chapter.summary}
      </Text>,
    );
    cy += 42;

    // AltScape 12 Layouts Showcase
    const altCardH = 166;
    const pillCols = 4;
    const pillGap = 6;
    const pillW = Math.floor((innerW - 24 - pillGap * (pillCols - 1)) / pillCols);
    nodes.push(
      <Rect key="o-altscape" y={cy} width={innerW} height={altCardH} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
        <Icon src={iconSrc("ui/focus-windows")} size={16} x={12} y={13} tint={color.accent} interactive={false} />
        <Text x={34} y={12} width={innerW - 180} maxLines={1} {...type.title} color={color.text} interactive={false}>
          AltScape · 12 Live Overview Layouts
        </Text>
        <KeyCapRow keys={["Super"]} x={innerW - 12} y={10} tokens={tokens} compact={compactKeycaps} alignRight />
        <Text x={12} y={36} width={innerW - 24} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
          Live Mirror previews with Dock Layer badges and wheel modes (edge-switch or ctrl-windows). Switcher: Super+Alt+Tab.
        </Text>
        {ALTSCAPE_LAYOUTS.map((layout, idx) => {
          const c = idx % pillCols;
          const r = Math.floor(idx / pillCols);
          return (
            <Rect
              key={layout}
              x={12 + c * (pillW + pillGap)}
              y={64 + r * 30}
              width={pillW}
              height={24}
              radius={radius.micro}
              fill={idx === 5 ? color.surfacePressed : color.surfaceHover}
              border={idx === 5 ? { width: 1, color: color.accent } : hairline}
              interactive={false}
            >
              <Text y={4} width={pillW} align="center" {...type.micro} font={type.mono} color={color.text} maxLines={1} interactive={false}>
                {layout}
              </Text>
            </Rect>
          );
        })}
      </Rect>,
    );
    cy += altCardH + space.lg;

    // Keystroke Command Palette Prefixes
    nodes.push(
      <Text key="o-ks-h" y={cy} width={innerW - 140} maxLines={1} {...type.title} color={color.text} interactive={false}>
        Keystroke Launcher Prefixes (Super+Space)
      </Text>,
    );
    nodes.push(
      <StudioButton
        key="o-ks-practice"
        x={innerW - 116}
        y={cy - 4}
        width={116}
        height={28}
        label="Practice Chord"
        active
        tokens={tokens}
        form={form}
        reduceMotion={reduceMotion}
        press={() => jumpToChallenge("dojo-keystroke")}
      />,
    );
    cy += 30;

    for (const p of KEYSTROKE_PREFIXES) {
      nodes.push(
        <Rect key={p.prefix} y={cy} width={innerW} height={46} radius={radius.control} fill={color.surface} border={hairline} interactive={false}>
          <Rect x={10} y={11} width={96} height={24} radius={radius.micro} fill={color.surfacePressed} border={hairline} interactive={false}>
            <Text y={4} width={96} align="center" {...type.micro} font={type.mono} color={color.accent} maxLines={1} interactive={false}>
              {p.prefix}
            </Text>
          </Rect>
          <Text x={116} y={7} width={innerW - 236} maxLines={1} {...type.label} color={color.text} interactive={false}>
            {p.title}
          </Text>
          <Text x={116} y={25} width={innerW - 236} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
            {p.detail}
          </Text>
          <Rect x={innerW - 114} y={11} width={104} height={24} radius={radius.micro} fill={color.surfaceHover} border={hairline} interactive={false}>
            <Text y={4} width={104} align="center" {...type.micro} font={type.mono} color={color.textSecondary} maxLines={1} interactive={false}>
              {p.example}
            </Text>
          </Rect>
        </Rect>,
      );
      cy += 46 + space.xs;
    }
  } else if (chapterId === "shortcuts") {
    // Hero Interactive Keystroke Dojo Card
    const dojoH = 188;
    const isCompleted = progress.completedChallenges.includes(challenge.id);
    nodes.push(
      <Rect
        key="dojo-card"
        y={cy}
        width={innerW}
        height={dojoH}
        radius={radius.container}
        fill={dojoActive ? color.surfacePressed : color.surface}
        border={
          dojoFlash
            ? { width: 1.5, color: color.success }
            : dojoActive
              ? { width: 1.5, color: color.accent }
              : hairline
        }
      >
        <Icon
          src={iconSrc(dojoFlash ? "ui/checkbox-checked" : "devices/input-keyboard")}
          size={18}
          x={14}
          y={14}
          tint={dojoFlash ? color.success : color.accent}
          interactive={false}
        />
        <Text x={38} y={14} width={220} maxLines={1} {...type.title} color={color.text} interactive={false}>
          Keystroke Dojo
        </Text>
        {/* Streak & XP Pills */}
        <Rect x={innerW - 220} y={10} width={96} height={24} radius={radius.pill} fill={color.surfaceHover} border={hairline} interactive={false}>
          <Text y={4} width={96} align="center" {...type.micro} font={type.mono} color={streak > 0 ? color.accent : color.textSecondary} maxLines={1} interactive={false}>
            {`Streak ${streak}`}
          </Text>
        </Rect>
        <Rect x={innerW - 116} y={10} width={104} height={24} radius={radius.pill} fill={color.surfaceHover} border={hairline} interactive={false}>
          <Text y={4} width={104} align="center" {...type.micro} font={type.mono} color={isCompleted ? color.success : color.text} maxLines={1} interactive={false}>
            {isCompleted ? "Cleared ✓" : `+${challenge.xp} XP`}
          </Text>
        </Rect>

        <Text x={14} y={44} width={innerW - 28} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
          {`Challenge ${(challengeIdx % KEY_CHALLENGES.length) + 1}/${KEY_CHALLENGES.length} · ${challenge.title}`}
        </Text>
        <Text x={14} y={64} width={innerW - 28} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
          {dojoFlash || challenge.prompt}
        </Text>

        {/* Live-lighting Target KeyCaps */}
        <Rect x={14} y={88} width={innerW - 28} height={46} radius={radius.control} fill={color.base} border={hairline} interactive={false}>
          <KeyCapRow
            keys={challenge.keys}
            x={14}
            y={11}
            tokens={tokens}
            compact={false}
            litKeys={dojoActive ? litKeys : undefined}
            successFlash={!!dojoFlash}
          />
          <Text
            x={Math.round(innerW * 0.48)}
            y={15}
            width={Math.round(innerW * 0.45)}
            align="end"
            maxLines={1}
            {...type.micro}
            font={type.mono}
            color={dojoFlash ? color.success : dojoActive ? color.accent : color.textMuted}
            interactive={false}
          >
            {dojoFlash
              ? "Perfect match!"
              : dojoActive
                ? lastChordText
                  ? `Heard: ${lastChordText}`
                  : "Listening — press the chord now"
                : "Press Start Practice to test safely"}
          </Text>
        </Rect>

        {/* Dojo Controls */}
        <StudioButton
          x={14}
          y={144}
          width={156}
          height={32}
          icon={dojoActive ? "ui/window-close" : "actions/media-playback-start"}
          label={dojoActive ? "Stop Practice" : "Start Practice"}
          active={!dojoActive}
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => {
            setDojoActive((v) => !v);
            setLitKeys(new Set());
            setLastChordText("");
            setDojoFlash(null);
          }}
        />
        <StudioButton
          x={178}
          y={144}
          width={86}
          height={32}
          label="Skip"
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => advanceChallenge(false)}
        />
        <StudioButton
          x={272}
          y={144}
          width={98}
          height={32}
          icon="actions/view-refresh"
          label="Random"
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => advanceChallenge(true)}
        />
        <Text
          x={380}
          y={152}
          width={innerW - 394}
          align="end"
          maxLines={1}
          {...type.micro}
          font={type.mono}
          color={color.textMuted}
          interactive={false}
        >
          {`Cleared ${progress.completedChallenges.length}/${KEY_CHALLENGES.length} · Best ${progress.bestStreak}`}
        </Text>
      </Rect>,
    );
    cy += dojoH + space.lg;

    // Filterable Full Shortcut Reference
    nodes.push(
      <Text key="sc-ref-h" y={cy} width={innerW} maxLines={1} {...type.title} color={color.text} interactive={false}>
        Complete Shortcut Reference
      </Text>,
    );
    cy += 26;

    const filterChoices: (ShortcutCategory | "All")[] = ["All", ...SHORTCUT_CATEGORIES];
    let fx = 0;
    let fy = cy;
    const filterButtons: ReactNode[] = [];
    for (const cat of filterChoices) {
      const shortLabel =
        cat === "All"
          ? "All"
          : cat === "Layouts & Tiling"
            ? "Layouts"
            : cat === "Stacked Docks & Windows"
              ? "Docks"
              : cat === "Overview & Launcher"
                ? "Overview"
                : cat === "Capture & System"
                  ? "System"
                  : cat;
      const bw = Math.max(66, shortLabel.length * 8 + 20);
      if (fx + bw > innerW) {
        fx = 0;
        fy += 32;
      }
      filterButtons.push(
        <StudioButton
          key={cat}
          x={fx}
          y={fy}
          width={bw}
          height={26}
          label={shortLabel}
          active={shortcutFilter === cat}
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={() => setShortcutFilter(cat)}
        />,
      );
      fx += bw + 6;
    }
    nodes.push(<Group key="sc-filters">{filterButtons}</Group>);
    cy = fy + 36;

    const visibleShortcuts =
      shortcutFilter === "All" ? SHORTCUTS : SHORTCUTS.filter((s) => s.category === shortcutFilter);
    for (const sc of visibleShortcuts) {
      nodes.push(
        <Rect key={sc.id} y={cy} width={innerW} height={46} radius={radius.control} fill={color.surface} border={hairline}>
          <Text x={12} y={6} width={innerW - 252} maxLines={1} {...type.label} color={color.text} interactive={false}>
            {sc.label}
          </Text>
          <Text x={12} y={24} width={innerW - 252} maxLines={1} {...type.micro} color={color.textSecondary} interactive={false}>
            {sc.detail}
          </Text>
          <KeyCapRow
            keys={sc.keys}
            x={innerW - (sc.challengeId ? 90 : 12)}
            y={compactKeycaps ? 13 : 11}
            tokens={tokens}
            compact={compactKeycaps}
            alignRight
          />
          {sc.challengeId && (
            <StudioButton
              x={innerW - 82}
              y={9}
              width={70}
              height={28}
              label="Practice"
              tokens={tokens}
              form={form}
              reduceMotion={reduceMotion}
              press={() => jumpToChallenge(sc.challengeId!)}
            />
          )}
        </Rect>,
      );
      cy += 46 + space.xs;
    }
  } else if (chapterId === "plugins") {
    const pluginIconFor = (id: string): string => {
      const staticMatch = PLUGIN_FEATURES.find((pf) => pf.id === id);
      if (staticMatch) return staticMatch.icon;
      if (id === "recorder") return "devices/camera-video";
      if (id === "system-monitor") return "devices/computer";
      if (id === "smoothium-help") return "status/dialog-information";
      return "mimetypes/application-x-addon";
    };

    const selectedPlugin = selectedPluginDocId ? plugins.find((p) => p.id === selectedPluginDocId) ?? null : null;

    if (selectedPlugin) {
      const parsed = pluginDocs.get(selectedPlugin.id);
      const fallback = PLUGIN_FEATURES.find((pf) => pf.id === selectedPlugin.id);
      const summaryText = parsed?.summary || selectedPlugin.description || fallback?.summary || "Smoothium desktop plugin.";
      const highlights = parsed?.highlights?.length ? parsed.highlights : (fallback?.highlights ?? []);
      const docShortcuts = parsed?.shortcuts?.length
        ? parsed.shortcuts
        : Object.entries(selectedPlugin.shortcuts ?? {}).map(([, [desc, keys]]) => ({
            key: keys.replace(/LOGO/g, "Super"),
            action: desc,
          }));
      const docSettings = parsed?.settings?.length
        ? parsed.settings
        : Object.entries(selectedPlugin.settings ?? {}).map(([k, f]) => ({
            key: k,
            defaultVal: String(f.default),
            description: f.label,
          }));

      // Back button + plugin doc header
      nodes.push(
        <Group key="pdoc-head" y={cy} width={innerW} height={44}>
          <Rect
            width={116}
            height={32}
            radius={radius.control}
            fill={color.surface}
            border={hairline}
            cursor="pointer"
            onPointerDown={() => setSelectedPluginDocId(null)}
          >
            <Icon src={iconSrc("actions/go-previous")} size={14} x={10} y={9} tint={color.text} interactive={false} />
            <Text x={30} y={8} width={80} {...type.caption} color={color.text} interactive={false}>
              All Plugins
            </Text>
          </Rect>
          <Text x={128} y={5} width={innerW - 210} maxLines={1} {...type.title} color={color.text} interactive={false}>
            {selectedPlugin.name}{selectedPlugin.version ? ` · v${selectedPlugin.version}` : ""}
          </Text>
          <Rect x={innerW - 72} y={6} width={72} height={22} radius={radius.pill} fill={color.surfaceHover} border={hairline} interactive={false}>
            <Rect x={8} y={8} width={6} height={6} radius={radius.pill} fill={selectedPlugin.active ? color.success : color.textMuted} interactive={false} />
            <Text x={18} y={4} width={48} maxLines={1} {...type.micro} color={selectedPlugin.active ? color.text : color.textMuted} interactive={false}>
              {selectedPlugin.active ? "Active" : "Off"}
            </Text>
          </Rect>
        </Group>,
      );
      cy += 48;

      // Summary card
      nodes.push(
        <Rect key="pdoc-summary" y={cy} width={innerW} height={74} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
          <Text x={14} y={12} width={innerW - 28} maxLines={2} {...type.body} color={color.text} interactive={false}>
            {summaryText}
          </Text>
          <Text x={14} y={50} width={innerW - 28} maxLines={1} {...type.micro} font={type.mono} color={color.textMuted} interactive={false}>
            Slots: {selectedPlugin.contributes.join(" · ")}{selectedPlugin.docPath ? "  ·  Source: README.md" : ""}
          </Text>
        </Rect>,
      );
      cy += 86;

      if (highlights.length > 0) {
        nodes.push(
          <Text key="pdoc-feat-h" y={cy} width={innerW} {...type.title} color={color.text} interactive={false}>
            Features
          </Text>,
        );
        cy += 26;
        for (let i = 0; i < highlights.length; i++) {
          nodes.push(
            <Rect key={`pdoc-feat-${i}`} y={cy} width={innerW} height={44} radius={radius.control} fill={color.surface} border={hairline} interactive={false}>
              <Rect x={12} y={19} width={5} height={5} radius={radius.pill} fill={color.accent} interactive={false} />
              <Text x={26} y={7} width={innerW - 38} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
                {highlights[i]}
              </Text>
            </Rect>,
          );
          cy += 50;
        }
        cy += space.sm;
      }

      if (docShortcuts.length > 0) {
        nodes.push(
          <Text key="pdoc-keys-h" y={cy} width={innerW} {...type.title} color={color.text} interactive={false}>
            Shortcuts & Controls
          </Text>,
        );
        cy += 26;
        for (let i = 0; i < docShortcuts.length; i++) {
          const sc = docShortcuts[i]!;
          nodes.push(
            <Rect key={`pdoc-key-${i}`} y={cy} width={innerW} height={38} radius={radius.control} fill={color.surface} border={hairline} interactive={false}>
              <Text x={12} y={10} width={156} maxLines={1} {...type.caption} font={type.mono} color={color.accent} interactive={false}>
                {sc.key}
              </Text>
              <Text x={176} y={10} width={innerW - 188} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
                {sc.action}
              </Text>
            </Rect>,
          );
          cy += 44;
        }
        cy += space.sm;
      }

      if (docSettings.length > 0) {
        nodes.push(
          <Text key="pdoc-set-h" y={cy} width={innerW} {...type.title} color={color.text} interactive={false}>
            Settings
          </Text>,
        );
        cy += 26;
        for (let i = 0; i < docSettings.length; i++) {
          const st = docSettings[i]!;
          nodes.push(
            <Rect key={`pdoc-set-${i}`} y={cy} width={innerW} height={42} radius={radius.control} fill={color.surface} border={hairline} interactive={false}>
              <Text x={12} y={12} width={136} maxLines={1} {...type.caption} font={type.mono} color={color.text} interactive={false}>
                {st.key}
              </Text>
              <Text x={152} y={12} width={68} maxLines={1} {...type.micro} font={type.mono} color={color.textMuted} interactive={false}>
                {st.defaultVal}
              </Text>
              <Text x={226} y={11} width={innerW - 238} maxLines={1} {...type.caption} color={color.textSecondary} interactive={false}>
                {st.description}
              </Text>
            </Rect>,
          );
          cy += 48;
        }
      }
    } else {
      nodes.push(
        <Text key="p-sum" y={cy} width={innerW} maxLines={2} {...type.body} color={color.textSecondary} interactive={false}>
          {chapter.summary} Click any plugin card to read its live README documentation.
        </Text>,
      );
      cy += 42;

      const list = plugins.length
        ? plugins
        : PLUGIN_FEATURES.map((pf) => ({
            id: pf.id,
            name: pf.name,
            active: false,
            contributes: [] as readonly string[],
            description: pf.summary,
          }));
      const cols = innerW >= 540 ? 2 : 1;
      const gap = space.sm;
      const cardW = cols === 2 ? Math.floor((innerW - gap) / 2) : innerW;
      const cardH = 126;

      for (let i = 0; i < list.length; i++) {
        const live = list[i]!;
        const fallback = PLUGIN_FEATURES.find((pf) => pf.id === live.id);
        const parsed = pluginDocs.get(live.id);
        const isActive = live.active;
        const slots = live.contributes ?? [];
        const summaryText = parsed?.summary || live.description || fallback?.summary || "Smoothium desktop plugin";
        const firstShortcut = fallback?.shortcut;
        const col = i % cols;
        const row = Math.floor(i / cols);
        nodes.push(
          <Rect
            key={live.id}
            x={col * (cardW + gap)}
            y={cy + row * (cardH + gap)}
            width={cardW}
            height={cardH}
            radius={radius.container}
            fill={color.surface}
            border={isActive ? hairline : { width: 1, color: color.borderSubtle }}
            cursor="pointer"
            onPointerDown={() => setSelectedPluginDocId(live.id)}
          >
            <Rect x={12} y={12} width={30} height={30} radius={radius.control} fill={color.surfacePressed} border={hairline} interactive={false}>
              <Icon src={iconSrc(pluginIconFor(live.id))} size={16} x={7} y={7} tint={isActive ? color.accent : color.textMuted} interactive={false} />
            </Rect>
            <Text x={50} y={11} width={cardW - 134} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
              {live.name}
            </Text>
            {/* Live Status Pill */}
            <Rect x={cardW - 76} y={13} width={64} height={20} radius={radius.pill} fill={color.surfaceHover} border={hairline} interactive={false}>
              <Rect x={8} y={7} width={6} height={6} radius={radius.pill} fill={isActive ? color.success : color.textMuted} interactive={false} />
              <Text x={18} y={3} width={42} maxLines={1} {...type.micro} color={isActive ? color.text : color.textMuted} interactive={false}>
                {isActive ? "Active" : "Off"}
              </Text>
            </Rect>
            <Text x={50} y={29} width={cardW - 134} maxLines={1} {...type.micro} font={type.mono} color={color.textMuted} interactive={false}>
              {slots.length ? slots.join(" · ") : "Built-in plugin"}
            </Text>
            <Text x={12} y={50} width={cardW - 24} maxLines={2} {...type.caption} color={color.textSecondary} interactive={false}>
              {summaryText}
            </Text>
            <Text x={12} y={96} width={cardW - (firstShortcut ? 116 : 24)} maxLines={1} {...type.micro} color={color.accent} interactive={false}>
              Read docs →
            </Text>
            {firstShortcut && (
              <KeyCapRow keys={firstShortcut} x={cardW - 12} y={92} tokens={tokens} compact alignRight />
            )}
          </Rect>,
        );
      }
      cy += Math.ceil(list.length / cols) * (cardH + gap) + space.md;

      // Built-in Shell Services highlight card
      nodes.push(
        <Rect key="p-shell-services" y={cy} width={innerW} height={86} radius={radius.container} fill={color.surface} border={hairline} interactive={false}>
          <Icon src={iconSrc("categories/preferences-system")} size={16} x={12} y={14} tint={color.accent} interactive={false} />
          <Text x={36} y={13} width={innerW - 50} maxLines={1} {...type.label} weight={600} color={color.text} interactive={false}>
            Built-in Shell Services · Quick Settings, Notifications & OSD
          </Text>
          <Text x={12} y={38} width={innerW - 24} maxLines={3} {...type.caption} color={color.textSecondary} interactive={false}>
            Quick Settings (Super+S) manages multi-NIC Wi-Fi adapters with remembered states, Bluetooth, per-app sound mixer, and power profiles. Notifications (Super+V / M) group by app alongside clean volume & brightness OSD indicators.
          </Text>
        </Rect>,
      );
      cy += 86 + space.sm;
    }
  }

  const scrollKey = isSearching ? "search" : selectedPluginDocId ? `pdoc:${selectedPluginDocId}` : chapterId;

  return (
    <Screen output={output.name}>
      {/* Working modal scrim (0.48 per Smoked Glass contract) */}
      <Rect width={output.width} height={output.height} fill={color.base} opacity={0.48} onPointerDown={close} />

      <Rect
        {...popupReveal(0.5, 0.5, reduceMotion)}
        x={x}
        y={y}
        width={width}
        height={height}
        radius={radius.panel}
        fill={glassFill}
        blur={blur || undefined}
        border={border}
        shadow={elevation.popup}
        clip
      >
        {/* Left Navigation Sidebar */}
        <Rect width={sidebarW} height={height} fill={color.surface} interactive={false} />
        <Rect x={sidebarW} width={1} height={height} fill={color.borderSubtle} interactive={false} />

        {!collapsed ? (
          <>
            <Icon src={iconSrc("legacy/help-browser")} size={18} x={16} y={20} tint={color.accent} interactive={false} />
            <Text x={40} y={19} width={sidebarW - 52} maxLines={1} {...type.title} color={color.text} interactive={false}>
              Smoothium Help
            </Text>
            {showQuests && (
              <Rect x={12} y={54} width={sidebarW - 24} height={64} radius={radius.container} fill={color.surfaceHover} border={hairline} interactive={false}>
                <Text x={10} y={8} width={sidebarW - 44} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
                  {rank.title}
                </Text>
                <Text x={10} y={25} width={sidebarW - 44} maxLines={1} {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
                  {`LVL ${rank.level} · ${xp} XP`}
                </Text>
                <XpBar x={10} y={46} width={sidebarW - 44} progress={rank.progress} tokens={tokens} reduceMotion={reduceMotion} />
              </Rect>
            )}
          </>
        ) : (
          <Icon src={iconSrc("legacy/help-browser")} size={20} x={20} y={20} tint={color.accent} interactive={false} />
        )}

        {/* 6 Chapter Sidebar Items */}
        {CHAPTERS.map((ch, idx) => {
          const active = !isSearching && ch.id === chapterId;
          const navTop = (!collapsed && showQuests ? 132 : 64) + idx * 44;
          const activeFill = form ? color.accent + "3F" : color.surfacePressed;
          return (
            <Rect
              key={ch.id}
              x={10}
              y={navTop}
              width={sidebarW - 20}
              height={40}
              radius={radius.container}
              fill={active ? activeFill : "transparent"}
              cursor="pointer"
              onPointerDown={() => {
                setQuery("");
                setChapterId(ch.id);
                setDojoActive(false);
              }}
            >
              {active && (
                <Rect x={2} y={12} width={3} height={16} radius={radius.pill} fill={color.accent} interactive={false} />
              )}
              <Icon
                src={iconSrc(ch.icon)}
                size={18}
                x={collapsed ? 11 : 12}
                y={11}
                tint={active ? color.accent : color.textSecondary}
                interactive={false}
              />
              {!collapsed && (
                <>
                  <Text
                    x={38}
                    y={11}
                    width={sidebarW - 88}
                    maxLines={1}
                    {...type.label}
                    color={active ? color.text : color.textSecondary}
                    interactive={false}
                  >
                    {ch.shortTitle}
                  </Text>
                  <Text
                    x={sidebarW - 46}
                    y={13}
                    width={16}
                    align="end"
                    maxLines={1}
                    {...type.micro}
                    font={type.mono}
                    color={color.textMuted}
                    interactive={false}
                  >
                    {String(ch.number)}
                  </Text>
                </>
              )}
            </Rect>
          );
        })}

        {/* Sidebar Keystroke Dojo Quick Badge */}
        {!collapsed && (
          <Rect
            x={12}
            y={height - 68}
            width={sidebarW - 24}
            height={54}
            radius={radius.container}
            fill={dojoActive ? color.surfacePressed : color.surfaceHover}
            border={dojoActive ? { width: 1, color: color.accent } : hairline}
            cursor="pointer"
            onPointerDown={() => {
              setQuery("");
              setChapterId("shortcuts");
              setDojoActive(true);
            }}
          >
            <Icon src={iconSrc("devices/input-keyboard")} size={16} x={10} y={10} tint={color.accent} interactive={false} />
            <Text x={32} y={9} width={sidebarW - 68} maxLines={1} {...type.caption} weight={600} color={color.text} interactive={false}>
              Keystroke Dojo
            </Text>
            <Text x={10} y={30} width={sidebarW - 44} maxLines={1} {...type.micro} font={type.mono} color={color.textSecondary} interactive={false}>
              {`${progress.completedChallenges.length}/${KEY_CHALLENGES.length} cleared · Best ${progress.bestStreak}`}
            </Text>
          </Rect>
        )}

        {/* Header Bar */}
        <Text
          x={bodyX}
          y={20}
          width={Math.max(120, bodyW - 270)}
          maxLines={1}
          {...type.header}
          color={color.text}
          interactive={false}
        >
          {isSearching ? "Search Guide" : chapter.title}
        </Text>

        {/* Native Search TextField */}
        <Group x={width - 266} y={16} width={206} height={32}>
          <TextField
            ref={searchRef}
            width={206}
            value={query}
            onChangeText={setQuery}
            onFocusChange={setSearchFocused}
            onKey={(e) => {
              if (e.pressed && e.key === "Escape") {
                if (query) setQuery("");
                else searchRef.current?.blur();
                return true;
              }
              return false;
            }}
            placeholder="Search guide… (/)"
            style={({ focused, hovered }) => ({
              height: 32,
              paddingX: space.sm,
              paddingY: 6,
              radius: radius.control,
              fill: hovered ? color.surfaceHover : color.surface,
              border: { width: 1, color: focused ? color.accent : color.borderSubtle },
            })}
            placeholderStyle={{ ...type.caption, color: color.textMuted }}
            textStyle={{ ...type.label, color: color.text }}
          />
        </Group>

        <StudioButton
          x={width - 48}
          y={16}
          width={32}
          height={32}
          icon="ui/window-close"
          tokens={tokens}
          form={form}
          reduceMotion={reduceMotion}
          press={close}
        />

        {/* Scrollable Content Body */}
        <Group x={bodyX} y={headerH} width={bodyW} height={bodyH}>
          <ScrollView key={scrollKey} width={bodyW} height={bodyH} bounces={false} contentStyle={{ height: cy + 16 }}>
            <Group width={innerW} height={cy}>
              {nodes}
            </Group>
          </ScrollView>
        </Group>

        {/* Footer Bar */}
        <Rect x={sidebarW} y={height - footerH} width={width - sidebarW} height={1} fill={color.borderSubtle} interactive={false} />
        <Text
          x={bodyX}
          y={height - 33}
          width={Math.max(160, bodyW - 220)}
          maxLines={1}
          {...type.micro}
          font={type.mono}
          color={dojoActive ? color.accent : color.textMuted}
          interactive={false}
        >
          {dojoActive
            ? "Dojo Practice Active · Press target chord · Esc Exit Practice"
            : "1–6 Chapters · / Search · Esc Close"}
        </Text>

        {confirmReset ? (
          <>
            <StudioButton
              x={width - 208}
              y={height - 42}
              width={78}
              height={30}
              label="Cancel"
              tokens={tokens}
              form={form}
              reduceMotion={reduceMotion}
              press={() => setConfirmReset(false)}
            />
            <StudioButton
              x={width - 122}
              y={height - 42}
              width={106}
              height={30}
              label="Reset XP"
              danger
              tokens={tokens}
              form={form}
              reduceMotion={reduceMotion}
              press={() => {
                setProgress(defaultProgress());
                setStreak(0);
                setConfirmReset(false);
              }}
            />
          </>
        ) : (
          <>
            {showQuests && (
              <Text
                x={width - 226}
                y={height - 33}
                width={104}
                align="end"
                maxLines={1}
                {...type.micro}
                font={type.mono}
                color={color.textSecondary}
                interactive={false}
              >
                {`Quests ${progress.completedQuests.length}/${QUESTS.length}`}
              </Text>
            )}
            <StudioButton
              x={width - 114}
              y={height - 42}
              width={98}
              height={30}
              label="Reset…"
              tokens={tokens}
              form={form}
              reduceMotion={reduceMotion}
              press={() => setConfirmReset(true)}
            />
          </>
        )}
      </Rect>
    </Screen>
  );
}

const plugin: DesktopPlugin = {
  api: 1,
  face: { render: HelpFace },
  sheet: { render: HelpSheet, height: 396 },
  help: { render: HelpStudio },
  actions: {
    tip() {
      const tip = TIPS[Math.floor(Math.random() * TIPS.length)]!;
      const keys = tip.keys ? ` (${tip.keys.join("+")})` : "";
      shellNotify({ title: `Smoothium Tip · ${tip.title}`, body: `${tip.body}${keys}` }, { always: true });
    },
  },
};

export default plugin;
