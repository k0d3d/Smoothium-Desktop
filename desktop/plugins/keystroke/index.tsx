import { useEffect, useMemo, useRef, useState } from "react";
import {
  close as closeWindow,
  copyToClipboard,
  Group,
  Image,
  instant,
  launch,
  Rect,
  Screen,
  Text,
  tween,
  useClipboard,
  useFocusedWindow,
  useKeyboardGrab,
} from "smoothium";
import { Icon, ScrollView, type ScrollViewHandle } from "smoothium/ui";
import {
  buildWebSearchUrl,
  evaluateAnswer,
  expandSnippet,
  frecencyBoost,
  fuzzyScore,
  GUIDE_ITEMS,
  parseQuery,
  searchEmojis,
  type AnswerCard,
  type KeystrokeMode,
  type UsageMap,
} from "../../policy/keystroke.js";
import { buildAppLookup } from "../../policy/dockModel.js";
import { iconFile, launchApplication, launchApplicationAction, useApplications, type ApplicationInfo } from "../../system/applications.js";
import { mediaCommand, useMedia } from "../../system/media.js";
import { choosePowerProfile, usePowerProfile } from "../../system/power.js";
import { changeVolume, toggleMicrophoneMute, toggleMute, useVolume } from "../../system/sound.js";
import { popupReveal } from "../../ui/motion.js";
import type { DesktopPlugin, LauncherProps } from "../../shell/Plugins.js";
import {
  copyAndMaybePaste,
  loadSnippets,
  loadUsage,
  openExternal,
  openParentFolder,
  runShellCommand,
  runShellInTerminal,
  saveUsageHit,
  searchFilesAsync,
  type FileHit,
} from "./backend.js";

const SYM = "/usr/share/icons/Adwaita/symbolic";
const ICONS = {
  search: `${SYM}/actions/system-search-symbolic.svg`,
  close: `${SYM}/ui/window-close-symbolic.svg`,
  clipboard: `${SYM}/actions/edit-paste-symbolic.svg`,
  copy: `${SYM}/actions/edit-copy-symbolic.svg`,
  shell: `${SYM}/actions/system-run-symbolic.svg`,
  terminal: `${SYM}/legacy/utilities-terminal-symbolic.svg`,
  calc: `${SYM}/legacy/accessories-calculator-symbolic.svg`,
  color: `${SYM}/actions/color-select-symbolic.svg`,
  emoji: `${SYM}/categories/emoji-people-symbolic.svg`,
  settings: `${SYM}/categories/preferences-system-symbolic.svg`,
  displays: `${SYM}/devices/video-display-symbolic.svg`,
  controls: `${SYM}/categories/preferences-other-symbolic.svg`,
  calendar: `${SYM}/mimetypes/x-office-calendar-symbolic.svg`,
  screenshot: `${SYM}/devices/camera-photo-symbolic.svg`,
  lock: `${SYM}/status/system-lock-screen-symbolic.svg`,
  shutdown: `${SYM}/actions/system-shutdown-symbolic.svg`,
  reboot: `${SYM}/actions/system-reboot-symbolic.svg`,
  logout: `${SYM}/actions/system-log-out-symbolic.svg`,
  sleep: `${SYM}/status/weather-clear-night-symbolic.svg`,
  play: `${SYM}/actions/media-playback-start-symbolic.svg`,
  pause: `${SYM}/actions/media-playback-pause-symbolic.svg`,
  next: `${SYM}/actions/media-skip-forward-symbolic.svg`,
  prev: `${SYM}/actions/media-skip-backward-symbolic.svg`,
  volume: `${SYM}/status/audio-volume-high-symbolic.svg`,
  mute: `${SYM}/status/audio-volume-muted-symbolic.svg`,
  mic: `${SYM}/devices/audio-input-microphone-symbolic.svg`,
  perf: `${SYM}/status/power-profile-performance-symbolic.svg`,
  balanced: `${SYM}/status/power-profile-balanced-symbolic.svg`,
  saver: `${SYM}/status/power-profile-power-saver-symbolic.svg`,
  windows: `${SYM}/ui/focus-windows-symbolic.svg`,
  grid: `${SYM}/actions/view-grid-symbolic.svg`,
  fullscreen: `${SYM}/actions/view-fullscreen-symbolic.svg`,
  folder: `${SYM}/places/folder-symbolic.svg`,
  file: `${SYM}/mimetypes/text-x-generic-symbolic.svg`,
  snippet: `${SYM}/actions/document-edit-symbolic.svg`,
  web: `${SYM}/legacy/web-browser-symbolic.svg`,
  guide: `${SYM}/actions/help-about-symbolic.svg`,
  help: `${SYM}/legacy/help-browser-symbolic.svg`,
} as const;

interface ContextAction {
  id: string;
  label: string;
  shortcut?: string;
  danger?: boolean;
  run: () => void;
}

interface PaletteItem {
  id: string;
  section: string;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeDanger?: boolean;
  /** Full-colour app icon file path (rendered unmasked via Image). */
  appIcon?: string | null;
  /** Adwaita symbolic SVG path (rendered via tinted Icon). */
  symbolicIcon?: string;
  /** Large emoji or symbol glyph. */
  glyph?: string;
  /** Inline rich answer banner card. */
  answer?: AnswerCard;
  /** Label for the primary Enter action in the footer. */
  primaryLabel: string;
  /** Optional confirmation text before executing destructive commands. */
  confirmText?: string;
  /** Optional Tab completion action (e.g. drill into directory or enter sub-mode). */
  onTab?: () => void;
  /** Primary Enter action. */
  onPrimary: () => void;
  /** Secondary Ctrl+Enter action (e.g. copy & paste, copy path, new window). */
  onSecondary?: () => void;
  /** Full context actions for the Ctrl+K Action Panel. */
  actions: ContextAction[];
}

const MODE_META: Record<KeystrokeMode, { label: string; icon: string; placeholder: string }> = {
  root: {
    label: "Keystroke",
    icon: ICONS.search,
    placeholder: "Search apps, windows, commands, math, :emoji, f files, > shell…",
  },
  emoji: {
    label: "Emoji",
    icon: ICONS.emoji,
    placeholder: "Search emojis & symbols… (Enter copy · Ctrl+Enter paste)",
  },
  clipboard: {
    label: "Clipboard",
    icon: ICONS.clipboard,
    placeholder: "Filter clipboard history… (Enter copy · Ctrl+Enter paste)",
  },
  files: {
    label: "Files",
    icon: ICONS.folder,
    placeholder: "Search files in ~ or type ~/path… (Tab browse · Ctrl+Enter copy path)",
  },
  snippets: {
    label: "Snippets",
    icon: ICONS.snippet,
    placeholder: "Search text snippets… (Enter copy · Ctrl+Enter paste)",
  },
  shell: {
    label: "Shell",
    icon: ICONS.shell,
    placeholder: "Run shell command… (Enter run · Ctrl+Enter run in terminal)",
  },
  guide: {
    label: "Guide",
    icon: ICONS.guide,
    placeholder: "Keystroke guide — press Enter on any example to try it live",
  },
};

const ROW_H = 44;
const ANSWER_H = 78;
const SECTION_H = 24;
const ROW_GAP = 4;

interface PlacedRow {
  kind: "section" | "item";
  key: string;
  y: number;
  height: number;
  label?: string;
  item?: PaletteItem;
  itemIndex?: number;
}

function KeystrokeLauncher(props: LauncherProps) {
  const {
    output,
    keyboard,
    workspaces: ws,
    settings,
    tokens,
    form,
    reduceMotion,
    close,
    toggleOverview,
    shell,
    notify,
  } = props;

  const { blur, border, color, easing, elevation, glassFill, hairline, radius, type } = tokens;

  const apps = useApplications();
  const clipboard = useClipboard();
  const focusedId = useFocusedWindow();
  const media = useMedia();
  const volume = useVolume();
  const powerProfile = usePowerProfile(true);

  const [query, setQuery] = useState("");
  const [lockedMode, setLockedMode] = useState<KeystrokeMode>("root");
  const [index, setIndex] = useState(0);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [actionIndex, setActionIndex] = useState(0);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageMap>(() => loadUsage());
  const [fileHits, setFileHits] = useState<FileHit[]>([]);
  const [filesSearching, setFilesSearching] = useState(false);
  const [caretOn, setCaretOn] = useState(true);

  const scrollRef = useRef<ScrollViewHandle>(null);
  const scrollOffsetRef = useRef(0);

  const showWindows = settings["show-windows"] !== false;
  const showCalculator = settings["show-calculator"] !== false;
  const showFiles = settings["show-files"] !== false;
  const showSystemCommands = settings["show-system-commands"] !== false;
  const showWebFallback = settings["show-web-fallback"] !== false;
  const searchEngine = String(settings["search-engine"] || "google");
  const pasteEnabled = settings["paste-on-ctrl-enter"] !== false;
  const backdropScrim = settings["backdrop-scrim"] !== false;
  const maxResults = Math.max(12, Math.min(100, Number(settings["max-results"] ?? 40)));

  const parsed = useMemo(
    () => parseQuery(query, lockedMode, searchEngine),
    [query, lockedMode, searchEngine],
  );
  const activeMode = parsed.mode;
  const snippets = useMemo(() => loadSnippets(), []);
  const appLookup = useMemo(() => buildAppLookup(apps), [apps]);
  const { clients: openWindows } = ws.windows();
  const pasteTarget = useMemo(() => {
    if (focusedId === null) return null;
    const w = openWindows.find((c) => c.id === focusedId);
    return w ? { id: w.id, appId: w.appId } : { id: focusedId };
  }, [focusedId, openWindows]);

  // Gentle blinking caret in the search input.
  useEffect(() => {
    if (reduceMotion) {
      setCaretOn(true);
      return;
    }
    const timer = setInterval(() => setCaretOn((v) => !v), 540);
    return () => clearInterval(timer);
  }, [reduceMotion]);

  // Reset transient overlays whenever query or mode changes.
  useEffect(() => {
    setIndex(0);
    setActionsOpen(false);
    setActionIndex(0);
    setConfirmId(null);
  }, [query, lockedMode]);

  // Trigger cancellable async file search whenever in files mode.
  useEffect(() => {
    if (activeMode !== "files" || !showFiles) {
      setFileHits([]);
      setFilesSearching(false);
      return;
    }
    let cancelSearch: (() => void) | undefined;
    const delay = parsed.arg.startsWith("~/") || parsed.arg.startsWith("/") ? 20 : 120;
    const timer = setTimeout(() => {
      cancelSearch = searchFilesAsync(
        parsed.arg,
        (hits, searching) => {
          setFileHits(hits);
          setFilesSearching(searching);
        },
        Math.min(40, maxResults),
      );
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelSearch?.();
    };
  }, [activeMode, parsed.arg, showFiles, maxResults]);

  function bumpUsage(id: string) {
    setUsage(saveUsageHit(id));
  }

  function enterMode(mode: KeystrokeMode, initialQuery = "") {
    setLockedMode(mode);
    setQuery(initialQuery);
    setIndex(0);
    setActionsOpen(false);
    setConfirmId(null);
  }

  function resolveAppForWindow(appId: string): ApplicationInfo | undefined {
    return appId ? appLookup.get(appId.toLowerCase()) : undefined;
  }

  function executeCommandWithOptionalConfirm(item: PaletteItem, run: () => void) {
    if (item.confirmText && confirmId !== item.id) {
      setConfirmId(item.id);
      return;
    }
    setConfirmId(null);
    run();
  }

  // Build the active list of PaletteItems for the current mode & query.
  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];

    /* ------------------------ GUIDE MODE ("Learn Keystroke") ------------------------ */
    if (activeMode === "guide") {
      const q = parsed.term;
      for (const g of GUIDE_ITEMS) {
        if (q && fuzzyScore(q, { id: g.id, title: g.title, subtitle: g.detail, category: g.section }) < 0) continue;
        const tryNow = () => {
          if (!g.tryQuery) return;
          setLockedMode("root");
          setQuery(g.tryQuery);
        };
        out.push({
          id: g.id,
          section: g.section,
          title: g.title,
          subtitle: g.detail,
          badge: g.shortcut,
          symbolicIcon: ICONS.guide,
          primaryLabel: g.tryQuery ? "Try Example" : "Back",
          onPrimary: g.tryQuery ? tryNow : () => enterMode("root", ""),
          actions: g.tryQuery
            ? [{ id: "try", label: `Try "${g.tryQuery}"`, shortcut: "↵", run: tryNow }]
            : [{ id: "back", label: "Return to Launcher", shortcut: "Esc", run: () => enterMode("root", "") }],
        });
      }
      return out;
    }

    /* ------------------------------- EMOJI MODE ------------------------------------- */
    if (activeMode === "emoji") {
      const hits = searchEmojis(parsed.term, maxResults);
      for (const e of hits) {
        const copyOnly = () => {
          bumpUsage(`emoji:${e.char}`);
          copyAndMaybePaste(e.char, false, close);
          notify({ title: "Copied Emoji", body: `${e.char}  ${e.name}` });
        };
        const copyPaste = () => {
          bumpUsage(`emoji:${e.char}`);
          copyAndMaybePaste(e.char, pasteEnabled, close, pasteTarget);
        };
        out.push({
          id: `emoji:${e.char}`,
          section: parsed.term ? "Matching Emojis" : e.category,
          title: e.name,
          subtitle: e.keywords.slice(0, 4).join(", "),
          badge: e.category,
          glyph: e.char,
          primaryLabel: "Copy",
          onPrimary: copyOnly,
          onSecondary: copyPaste,
          actions: [
            { id: "copy", label: "Copy Emoji", shortcut: "↵", run: copyOnly },
            { id: "paste", label: "Copy & Paste into App", shortcut: "^↵", run: copyPaste },
            {
              id: "copy-name",
              label: "Copy Emoji Name",
              run: () => {
                copyToClipboard(e.name);
                close();
              },
            },
          ],
        });
      }
      return out;
    }

    /* ----------------------------- CLIPBOARD MODE ----------------------------------- */
    if (activeMode === "clipboard") {
      const q = parsed.term.toLowerCase();
      const entries = clipboard.history.filter((entry) => !q || entry.toLowerCase().includes(q));
      for (let i = 0; i < Math.min(entries.length, maxResults); i++) {
        const text = entries[i]!;
        const singleLine = text.replace(/\s+/g, " ").trim();
        const copyOnly = () => {
          copyAndMaybePaste(text, false, close);
        };
        const copyPaste = () => {
          copyAndMaybePaste(text, pasteEnabled, close, pasteTarget);
        };
        out.push({
          id: `clip:${i}:${singleLine.slice(0, 24)}`,
          section: "Clipboard History",
          title: singleLine.slice(0, 90) || "(whitespace)",
          subtitle: `${text.length} chars${text.includes("\n") ? ` · ${text.split("\n").length} lines` : ""}`,
          badge: i === 0 ? "Latest" : `#${i + 1}`,
          symbolicIcon: ICONS.clipboard,
          primaryLabel: "Copy",
          onPrimary: copyOnly,
          onSecondary: copyPaste,
          actions: [
            { id: "copy", label: "Copy to Clipboard", shortcut: "↵", run: copyOnly },
            { id: "paste", label: "Copy & Paste into App", shortcut: "^↵", run: copyPaste },
            {
              id: "clear",
              label: "Clear Clipboard History",
              danger: true,
              run: () => {
                clipboard.clear();
                notify({ title: "Clipboard", body: "History cleared" });
              },
            },
          ],
        });
      }
      return out;
    }

    /* ------------------------------- FILES MODE ------------------------------------- */
    if (activeMode === "files") {
      for (const hit of fileHits) {
        const openIt = () => {
          bumpUsage(`file:${hit.path}`);
          close();
          openExternal(hit.path);
        };
        const copyPath = () => {
          copyAndMaybePaste(hit.path, false, close);
          notify({ title: "Path copied", body: hit.path });
        };
        const openFolder = () => {
          close();
          openParentFolder(hit.path);
        };
        const browseInto = hit.isDir
          ? () => {
              setLockedMode("files");
              setQuery(hit.path.endsWith("/") ? hit.path : `${hit.path}/`);
            }
          : undefined;
        out.push({
          id: `file:${hit.path}`,
          section: parsed.arg ? "Files & Folders" : "Home Directory",
          title: hit.name,
          subtitle: hit.dir,
          badge: hit.isDir ? "Folder" : "File",
          symbolicIcon: hit.isDir ? ICONS.folder : ICONS.file,
          primaryLabel: "Open",
          onTab: browseInto,
          onPrimary: openIt,
          onSecondary: copyPath,
          actions: [
            { id: "open", label: hit.isDir ? "Open Folder" : "Open File", shortcut: "↵", run: openIt },
            ...(browseInto ? [{ id: "browse", label: "Browse Inside Folder", shortcut: "Tab", run: browseInto }] : []),
            { id: "copy-path", label: "Copy Full Path", shortcut: "^↵", run: copyPath },
            { id: "parent", label: "Open Containing Folder", run: openFolder },
          ],
        });
      }
      return out;
    }

    /* ------------------------------ SNIPPETS MODE ----------------------------------- */
    if (activeMode === "snippets") {
      const q = parsed.term;
      for (const sn of snippets) {
        if (
          q &&
          fuzzyScore(q, {
            id: sn.id,
            title: sn.name,
            subtitle: sn.description,
            keywords: [sn.keyword, sn.content],
          }) < 0
        ) {
          continue;
        }
        const preview = expandSnippet(sn.content);
        const copyOnly = () => {
          const expanded = expandSnippet(sn.content);
          bumpUsage(`snippet:${sn.id}`);
          copyAndMaybePaste(expanded, false, close);
          notify({ title: `Copied ${sn.name}`, body: expanded });
        };
        const copyPaste = () => {
          const expanded = expandSnippet(sn.content);
          bumpUsage(`snippet:${sn.id}`);
          copyAndMaybePaste(expanded, pasteEnabled, close, pasteTarget);
        };
        out.push({
          id: `snippet:${sn.id}`,
          section: "Snippets",
          title: sn.name,
          subtitle: preview,
          badge: sn.keyword || "Snippet",
          symbolicIcon: ICONS.snippet,
          primaryLabel: "Copy",
          onPrimary: copyOnly,
          onSecondary: copyPaste,
          actions: [
            { id: "copy", label: "Copy Expanded Snippet", shortcut: "↵", run: copyOnly },
            { id: "paste", label: "Copy & Paste into App", shortcut: "^↵", run: copyPaste },
          ],
        });
      }
      return out;
    }

    /* -------------------------------- SHELL MODE ------------------------------------ */
    if (activeMode === "shell") {
      const cmd = parsed.arg;
      if (cmd) {
        const runBg = () => {
          close();
          void runShellCommand(cmd).then(({ ok, output: text }) => {
            notify({ title: ok ? `$ ${cmd}` : `Failed: ${cmd}`, body: text.slice(0, 200) });
          });
        };
        const runTerm = () => {
          close();
          runShellInTerminal(cmd);
        };
        const runAndCopy = () => {
          close();
          void runShellCommand(cmd).then(({ ok, output: text }) => {
            if (ok) copyToClipboard(text);
            notify({ title: ok ? "Output copied" : `Failed: ${cmd}`, body: text.slice(0, 180) });
          });
        };
        out.push({
          id: `shell:run:${cmd}`,
          section: "Shell Command",
          title: cmd,
          subtitle: "Run via /bin/sh and show output notification",
          badge: "Shell",
          symbolicIcon: ICONS.shell,
          primaryLabel: "Run",
          onPrimary: runBg,
          onSecondary: runTerm,
          actions: [
            { id: "run", label: "Run Command", shortcut: "↵", run: runBg },
            { id: "term", label: "Run in Terminal", shortcut: "^↵", run: runTerm },
            { id: "copy-out", label: "Run & Copy Output", run: runAndCopy },
          ],
        });
        out.push({
          id: `shell:term:${cmd}`,
          section: "Shell Command",
          title: `Run in Terminal: ${cmd}`,
          subtitle: "Opens interactive terminal and keeps output visible",
          badge: "Terminal",
          symbolicIcon: ICONS.terminal,
          primaryLabel: "Run in Terminal",
          onPrimary: runTerm,
          actions: [{ id: "term", label: "Run in Terminal", shortcut: "↵", run: runTerm }],
        });
      }
      return out;
    }

    /* --------------------------------- ROOT MODE ------------------------------------ */
    const rawTrimmed = query.trim();
    const term = parsed.term;

    // 1. Inline Calculator / Unit Converter / Base Converter / Color Inspector
    if (showCalculator && rawTrimmed) {
      const answer = evaluateAnswer(rawTrimmed);
      if (answer) {
        const copyVal = (val: string, paste: boolean) => {
          copyAndMaybePaste(val, paste, close, pasteTarget);
          if (!paste) notify({ title: answer.detail, body: `Copied ${val}` });
        };
        const actions: ContextAction[] = [
          { id: "copy", label: `Copy ${answer.result}`, shortcut: "↵", run: () => copyVal(answer.copyValue, false) },
          {
            id: "paste",
            label: "Copy & Paste into App",
            shortcut: "^↵",
            run: () => copyVal(answer.copyValue, pasteEnabled),
          },
          ...(answer.alternates ?? []).map((alt) => ({
            id: `alt:${alt.label}`,
            label: `${alt.label} (${alt.value})`,
            run: () => copyVal(alt.value, false),
          })),
        ];
        out.push({
          id: `answer:${answer.kind}:${answer.copyValue}`,
          section: answer.detail,
          title: answer.result,
          subtitle: answer.expression,
          answer,
          primaryLabel: "Copy",
          onPrimary: () => copyVal(answer.copyValue, false),
          onSecondary: () => copyVal(answer.copyValue, pasteEnabled),
          actions,
        });
      }
    }

    // 2. Explicit Web Quicklink (`gh `, `yt `, `g `, `? `)
    if (showWebFallback && parsed.webShortcut) {
      const wsLink = parsed.webShortcut;
      const openLink = () => {
        close();
        openExternal(wsLink.url);
      };
      out.push({
        id: `web:shortcut:${wsLink.id}:${wsLink.query}`,
        section: "Web Quicklink",
        title: `Search ${wsLink.label} for "${wsLink.query}"`,
        subtitle: wsLink.url,
        badge: wsLink.label,
        symbolicIcon: ICONS.web,
        primaryLabel: "Search Web",
        onPrimary: openLink,
        onSecondary: () => {
          copyToClipboard(wsLink.url);
          close();
        },
        actions: [
          { id: "open", label: `Open in Browser`, shortcut: "↵", run: openLink },
          {
            id: "copy-url",
            label: "Copy Search URL",
            shortcut: "^↵",
            run: () => {
              copyToClipboard(wsLink.url);
              close();
            },
          },
        ],
      });
    }

    // 3. Running Windows
    if (showWindows && openWindows.length > 0) {
      const winCandidates: { item: PaletteItem; score: number }[] = [];
      for (const w of openWindows) {
        const matchedApp = resolveAppForWindow(w.appId);
        const title = w.title || matchedApp?.name || w.appId;
        const appName = matchedApp?.name || w.appId;
        const score = term
          ? fuzzyScore(term, {
              id: `win:${w.id}`,
              title,
              subtitle: appName,
              category: "Window",
              keywords: [w.appId, `ws ${w.workspaceIndex + 1}`, `workspace ${w.workspaceIndex + 1}`],
            })
          : 100 + (ws.stack.indexOf(w.id) >= 0 ? ws.stack.indexOf(w.id) : 0);
        if (score < 0) continue;

        const isCloseIntent = parsed.intent === "close";
        const focusWin = () => {
          bumpUsage(`app:${matchedApp?.id ?? w.appId}`);
          ws.activate(w.id);
        };
        const closeWin = () => {
          closeWindow(w.id);
          if (isCloseIntent) close();
        };
        const moveHere = () => {
          ws.move?.(w.id, ws.active, output.name);
          ws.activate(w.id);
        };

        winCandidates.push({
          score: score + (isCloseIntent ? 300 : 40),
          item: {
            id: `win:${w.id}`,
            section: isCloseIntent ? "Close Window" : "Running Windows",
            title: isCloseIntent ? `Close ${title}` : title,
            subtitle: appName !== title ? `${appName} · Workspace ${w.workspaceIndex + 1}` : `Workspace ${w.workspaceIndex + 1}`,
            badge: isCloseIntent ? "Close" : `WS ${w.workspaceIndex + 1}`,
            badgeDanger: isCloseIntent,
            appIcon: matchedApp?.icon ? iconFile(matchedApp.icon) : null,
            symbolicIcon: matchedApp?.icon ? undefined : ICONS.windows,
            primaryLabel: isCloseIntent ? "Close Window" : "Switch To",
            onPrimary: isCloseIntent ? closeWin : focusWin,
            onSecondary: isCloseIntent ? focusWin : closeWin,
            actions: [
              { id: "focus", label: "Focus Window", shortcut: isCloseIntent ? "^↵" : "↵", run: focusWin },
              ...(w.workspace !== ws.active && ws.move
                ? [{ id: "move", label: "Move to Current Workspace", run: moveHere }]
                : []),
              {
                id: "close",
                label: "Close Window",
                shortcut: isCloseIntent ? "↵" : "^↵",
                danger: true,
                run: closeWin,
              },
            ],
          },
        });
      }
      winCandidates.sort((a, b) => b.score - a.score);
      const winLimit = term ? 6 : 4;
      for (const hit of winCandidates.slice(0, winLimit)) out.push(hit.item);
    }

    // 4. Installed Applications (ranked by fuzzy score + frecency)
    const appCandidates: { item: PaletteItem; score: number }[] = [];
    for (const app of apps) {
      const fScore = term
        ? fuzzyScore(term, {
            id: `app:${app.id}`,
            title: app.name,
            subtitle: app.detail,
            category: app.categories?.[0],
            keywords: [app.id, app.genericName ?? "", ...(app.keywords ?? [])],
          })
        : 0;
      if (fScore < 0) continue;
      const boost = frecencyBoost(usage, `app:${app.id}`);
      const runningWin = openWindows.find((w) => resolveAppForWindow(w.appId)?.id === app.id);
      const launchApp = () => {
        bumpUsage(`app:${app.id}`);
        close();
        launchApplication(app.id);
      };
      const focusRunning = runningWin
        ? () => {
            bumpUsage(`app:${app.id}`);
            ws.activate(runningWin.id);
          }
        : undefined;

      appCandidates.push({
        score: fScore + boost + (runningWin && !term ? 30 : 0),
        item: {
          id: `app:${app.id}`,
          section: term ? "Applications" : boost > 0 ? "Suggested" : "Applications",
          title: app.name,
          subtitle: app.detail || app.categories?.[0] || "",
          badge: runningWin ? "Running" : "App",
          appIcon: iconFile(app.icon),
          primaryLabel: "Launch",
          onPrimary: launchApp,
          onSecondary: focusRunning ?? launchApp,
          actions: [
            { id: "launch", label: "Launch Application", shortcut: "↵", run: launchApp },
            ...(focusRunning ? [{ id: "focus", label: "Focus Running Window", shortcut: "^↵", run: focusRunning }] : []),
            ...(app.actions ?? []).map((act) => ({
              id: `desktop-action:${act.id}`,
              label: act.name,
              run: () => {
                bumpUsage(`app:${app.id}`);
                close();
                launchApplicationAction(app.id, act.id);
              },
            })),
            {
              id: "copy-id",
              label: "Copy Desktop ID",
              run: () => {
                copyToClipboard(app.id);
                close();
              },
            },
            ...(app.exec
              ? [
                  {
                    id: "copy-exec",
                    label: "Copy Exec Command",
                    run: () => {
                      copyToClipboard(app.exec!);
                      close();
                    },
                  },
                ]
              : []),
          ],
        },
      });
    }
    appCandidates.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));

    // 5. Built-in Extensions & System / Media / Workspace Commands
    interface CommandDef {
      id: string;
      section: string;
      title: string;
      subtitle: string;
      badge: string;
      icon: string;
      keywords: string[];
      breadcrumb?: string;
      danger?: boolean;
      confirmText?: string;
      featured?: boolean;
      run: () => void;
    }

    const commandDefs: CommandDef[] = [
      // Built-in Extensions (always available)
      {
        id: "ext:emoji",
        section: "Extensions",
        title: "Emoji & Symbol Picker",
        subtitle: "Search emojis and keyboard symbols (: prefix)",
        badge: ":",
        icon: ICONS.emoji,
        keywords: ["emoji", "emoticon", "icon", "symbol", "smiley", "picker"],
        featured: true,
        run: () => enterMode("emoji", ""),
      },
      {
        id: "ext:clipboard",
        section: "Extensions",
        title: "Clipboard History",
        subtitle: `${clipboard.history.length} recent items (cb prefix)`,
        badge: "cb",
        icon: ICONS.clipboard,
        keywords: ["clipboard", "paste", "copy", "history", "cb"],
        featured: true,
        run: () => enterMode("clipboard", ""),
      },
      ...(showFiles
        ? [
            {
              id: "ext:files",
              section: "Extensions",
              title: "Search Files & Folders",
              subtitle: "Browse ~/ or find files across home (f prefix)",
              badge: "f ",
              icon: ICONS.folder,
              keywords: ["files", "folder", "find", "directory", "browse", "path"],
              featured: true,
              run: () => enterMode("files", ""),
            },
          ]
        : []),
      {
        id: "ext:snippets",
        section: "Extensions",
        title: "Snippets & Text Templates",
        subtitle: `${snippets.length} templates with {date}, {time}, {uuid} (sn prefix)`,
        badge: "sn",
        icon: ICONS.snippet,
        keywords: ["snippets", "templates", "expand", "date", "uuid", "text"],
        featured: true,
        run: () => enterMode("snippets", ""),
      },
      {
        id: "ext:shell",
        section: "Extensions",
        title: "Run Shell Command",
        subtitle: "Execute any command with > prefix",
        badge: ">",
        icon: ICONS.shell,
        keywords: ["shell", "bash", "sh", "exec", "command", "run", "cli"],
        run: () => enterMode("shell", ""),
      },
      {
        id: "cmd:smoothium-help",
        section: "System",
        title: "Smoothium Help",
        subtitle: "Interactive guide, live layout & dock sandboxes, quests & Keystroke Dojo",
        badge: "Super+F1",
        icon: ICONS.help,
        breadcrumb: "Smoothium > Help",
        keywords: ["help", "guide", "shortcuts", "cheat sheet", "tutorial", "quests", "key lab", "dojo", "smoothium"],
        featured: true,
        run: () => {
          bumpUsage("cmd:smoothium-help");
          shell.openHelp();
        },
      },
      {
        id: "ext:guide",
        section: "Extensions",
        title: "Learn Keystroke",
        subtitle: "Interactive cheatsheet for prefixes, math, units & shortcuts",
        badge: "guide",
        icon: ICONS.guide,
        keywords: ["learn", "guide", "help", "shortcuts", "manual", "docs"],
        run: () => enterMode("guide", ""),
      },
    ];

    if (showSystemCommands) {
      commandDefs.push(
        // Shell & Settings
        {
          id: "cmd:settings",
          section: "System",
          title: "Desktop Settings",
          subtitle: "Appearance, panel, dock, tiling, plugins",
          badge: "Shell",
          icon: ICONS.settings,
          breadcrumb: "Settings",
          keywords: ["settings", "preferences", "config", "plugins", "theme", "appearance"],
          run: () => {
            bumpUsage("cmd:settings");
            shell.openSettings();
          },
        },
        {
          id: "cmd:displays",
          section: "System",
          title: "Display Settings",
          subtitle: "Monitor layout, scale, resolution & refresh rate",
          badge: "Shell",
          icon: ICONS.displays,
          breadcrumb: "Settings > Displays",
          keywords: ["displays", "monitors", "screen", "resolution", "scale", "hidpi"],
          run: () => {
            bumpUsage("cmd:displays");
            shell.openDisplays();
          },
        },
        {
          id: "cmd:quick-controls",
          section: "System",
          title: "Quick Controls",
          subtitle: "Wi-Fi adapters, Bluetooth, sound & power",
          badge: "Super+S",
          icon: ICONS.controls,
          breadcrumb: "Settings > Quick Controls",
          keywords: ["quick", "controls", "wifi", "network", "bluetooth", "sound"],
          run: () => {
            bumpUsage("cmd:quick-controls");
            shell.openQuickControls();
          },
        },
        {
          id: "cmd:calendar",
          section: "System",
          title: "Notifications & Calendar",
          subtitle: "Open notification center and monthly calendar",
          badge: "Super+V",
          icon: ICONS.calendar,
          keywords: ["calendar", "notifications", "date", "alerts", "dnd"],
          run: () => {
            bumpUsage("cmd:calendar");
            shell.openCalendar();
          },
        },
        {
          id: "cmd:screenshot",
          section: "System",
          title: "Take Screenshot",
          subtitle: "Capture current monitor and copy to clipboard",
          badge: "Print",
          icon: ICONS.screenshot,
          keywords: ["screenshot", "capture", "screen", "snap", "picture"],
          run: () => {
            bumpUsage("cmd:screenshot");
            shell.captureScreen();
          },
        },
        {
          id: "cmd:terminal",
          section: "System",
          title: "Open Terminal",
          subtitle: "Launch default terminal session",
          badge: "Super+↵",
          icon: ICONS.terminal,
          keywords: ["terminal", "console", "zellij", "foot", "shell"],
          run: () => {
            bumpUsage("cmd:terminal");
            shell.openTerminal();
          },
        },
        // Window & Workspace Management
        {
          id: "cmd:overview",
          section: "Windows",
          title: "Window Overview",
          subtitle: "Open Altscape / workspace overview",
          badge: "Super",
          icon: ICONS.windows,
          keywords: ["overview", "altscape", "windows", "workspaces", "expose"],
          run: () => toggleOverview(),
        },
        {
          id: "cmd:maximize",
          section: "Windows",
          title: "Toggle Maximize Window",
          subtitle: "Maximize or restore the active window",
          badge: "Super+↑",
          icon: ICONS.grid,
          keywords: ["maximize", "restore", "window", "resize"],
          run: () => shell.toggleMaximize(),
        },
        {
          id: "cmd:fullscreen",
          section: "Windows",
          title: "Toggle Fullscreen",
          subtitle: "Toggle fullscreen mode on the active window",
          badge: "Super+F",
          icon: ICONS.fullscreen,
          keywords: ["fullscreen", "window", "expand"],
          run: () => shell.toggleFullscreen(),
        },
        {
          id: "cmd:tile",
          section: "Windows",
          title: "Toggle Window Tiling",
          subtitle: "Snap or float the active window",
          badge: "Super+T",
          icon: ICONS.grid,
          keywords: ["tile", "float", "snap", "window", "layout"],
          run: () => shell.toggleTile(),
        },
        {
          id: "cmd:layout",
          section: "Windows",
          title: "Cycle Tiling Split / Column Width",
          subtitle: "Switch workspace column split ratio or Sliding Tiles column width",
          badge: "Super+⇧+T",
          icon: ICONS.grid,
          keywords: ["layout", "tiling", "columns", "split", "width"],
          run: () => shell.cycleTilingLayout(),
        },
        {
          id: "cmd:workspace-layout-cycle",
          section: "Windows",
          title: "Cycle Workspace Layout Mode",
          subtitle: "Switch between Floating, Columns, and Sliding Tiles",
          badge: "Super+⇧+L",
          icon: ICONS.grid,
          keywords: ["layout", "sliding", "tiles", "columns", "floating", "omarchy", "niri", "mode"],
          run: () => shell.cycleWorkspaceLayout(),
        },
        {
          id: "cmd:workspace-layout-sliding",
          section: "Windows",
          title: "Layout: Sliding Tiles",
          subtitle: "Switch active workspace to Omarchy-style scrollable columns",
          badge: "Sliding",
          icon: ICONS.grid,
          keywords: ["sliding", "tiles", "niri", "omarchy", "scroll", "strip", "layout"],
          run: () => shell.setWorkspaceLayout("sliding"),
        },
        {
          id: "cmd:workspace-layout-columns",
          section: "Windows",
          title: "Layout: Two-Column Tiling",
          subtitle: "Switch active workspace to two-column auto-tiling",
          badge: "Columns",
          icon: ICONS.grid,
          keywords: ["columns", "tiling", "split", "layout"],
          run: () => shell.setWorkspaceLayout("columns"),
        },
        {
          id: "cmd:workspace-layout-floating",
          section: "Windows",
          title: "Layout: Floating",
          subtitle: "Switch active workspace to floating mode (with manual edge-snapping)",
          badge: "Floating",
          icon: ICONS.grid,
          keywords: ["floating", "free", "gnome", "layout"],
          run: () => shell.setWorkspaceLayout("floating"),
        },
        {
          id: "cmd:sliding-width",
          section: "Windows",
          title: "Sliding Tiles: Cycle Column Width",
          subtitle: "Cycle focused column through 33%, 50%, 67%, and 100%",
          badge: "Super+R",
          icon: ICONS.grid,
          keywords: ["sliding", "width", "column", "resize", "proportion"],
          run: () => shell.cycleColumnWidth(),
        },
        {
          id: "cmd:sliding-stack",
          section: "Windows",
          title: "Sliding Tiles: Stack into Left Column",
          subtitle: "Consume focused window vertically into the adjacent column",
          badge: "Super+[",
          icon: ICONS.grid,
          keywords: ["sliding", "stack", "consume", "merge", "column"],
          run: () => shell.stackWindow(),
        },
        {
          id: "cmd:sliding-unstack",
          section: "Windows",
          title: "Sliding Tiles: Unstack to New Column",
          subtitle: "Expel focused window out of a stacked column",
          badge: "Super+]",
          icon: ICONS.grid,
          keywords: ["sliding", "unstack", "expel", "separate", "column"],
          run: () => shell.unstackWindow(),
        },
        {
          id: "cmd:show-desktop",
          section: "Windows",
          title: "Show / Peek Desktop",
          subtitle: "Hide or restore workspace windows to access Desktop Docks",
          badge: "Super+D",
          icon: ICONS.displays,
          keywords: ["desktop", "show", "peek", "widgets", "dock", "hide"],
          run: () => shell.toggleShowDesktop(),
        },
        {
          id: "cmd:toggle-ontop-docks",
          section: "Windows",
          title: "Toggle On-Top Docks",
          subtitle: "Hide or reveal all live windows docked above workspaces",
          badge: "Super+`",
          icon: ICONS.grid,
          keywords: ["dock", "ontop", "scratchpad", "overlay", "hide", "reveal"],
          run: () => shell.toggleOnTopDocks(),
        },
        {
          id: "cmd:dock-ontop",
          section: "Windows",
          title: "Dock Focused Window On Top",
          subtitle: "Pin focused window into an On-Top dock zone above all workspaces",
          badge: "Super+P",
          icon: ICONS.grid,
          keywords: ["dock", "pin", "ontop", "scratchpad", "float", "window"],
          run: () => shell.dockWindowOnTop(),
        },
        {
          id: "cmd:dock-desktop",
          section: "Windows",
          title: "Dock Focused Window to Desktop",
          subtitle: "Pin focused window onto the Desktop Dock layer over wallpaper",
          badge: "Super+⇧+P",
          icon: ICONS.displays,
          keywords: ["dock", "desktop", "widget", "wallpaper", "pin", "window"],
          run: () => shell.dockWindowToDesktop(),
        },
        {
          id: "cmd:undock-window",
          section: "Windows",
          title: "Undock Focused Window",
          subtitle: "Return docked window back to the active workspace",
          badge: "Undock",
          icon: ICONS.grid,
          keywords: ["undock", "unpin", "restore", "workspace", "window"],
          run: () => shell.undockWindow(),
        },
        {
          id: "cmd:screenshot-window",
          section: "System",
          title: "Take Window Screenshot",
          subtitle: "Capture focused window to ~/Pictures/Screenshots and clipboard",
          badge: "Super+RClick",
          icon: ICONS.screenshot,
          keywords: ["screenshot", "window", "capture", "snap", "image"],
          run: () => shell.captureFocusedWindow(),
        },
        // Media & Audio
        {
          id: "cmd:media-toggle",
          section: "Media",
          title: media?.playing ? "Pause Media" : "Play Media",
          subtitle: media?.title
            ? `${media.title}${media.artist ? ` — ${media.artist}` : ""}`
            : media?.identity || "Toggle MPRIS media playback",
          badge: media?.playing ? "Playing" : "Media",
          icon: media?.playing ? ICONS.pause : ICONS.play,
          keywords: ["play", "pause", "music", "media", "spotify", "mpris", "audio"],
          run: () => {
            mediaCommand("PlayPause");
            close();
          },
        },
        {
          id: "cmd:media-next",
          section: "Media",
          title: "Next Track",
          subtitle: media?.identity || "Skip to next media track",
          badge: "Media",
          icon: ICONS.next,
          keywords: ["next", "skip", "track", "song", "music", "media"],
          run: () => {
            mediaCommand("Next");
            close();
          },
        },
        {
          id: "cmd:media-prev",
          section: "Media",
          title: "Previous Track",
          subtitle: media?.identity || "Return to previous media track",
          badge: "Media",
          icon: ICONS.prev,
          keywords: ["previous", "prev", "back", "track", "song", "music", "media"],
          run: () => {
            mediaCommand("Previous");
            close();
          },
        },
        {
          id: "cmd:mute",
          section: "Audio",
          title: volume?.muted ? "Unmute Audio" : "Mute Audio",
          subtitle: volume ? `${Math.round(volume.volume * 100)}% · ${volume.device}` : "Toggle default output mute",
          badge: volume?.muted ? "Muted" : "Audio",
          icon: volume?.muted ? ICONS.mute : ICONS.volume,
          keywords: ["mute", "unmute", "volume", "sound", "audio", "speaker"],
          run: () => {
            toggleMute();
            close();
          },
        },
        {
          id: "cmd:vol-up",
          section: "Audio",
          title: "Volume Up (+10%)",
          subtitle: volume ? `Currently ${Math.round(volume.volume * 100)}%` : "Increase output volume",
          badge: "Audio",
          icon: ICONS.volume,
          keywords: ["volume", "louder", "up", "sound", "audio"],
          run: () => {
            changeVolume(0.1);
            close();
          },
        },
        {
          id: "cmd:vol-down",
          section: "Audio",
          title: "Volume Down (-10%)",
          subtitle: volume ? `Currently ${Math.round(volume.volume * 100)}%` : "Decrease output volume",
          badge: "Audio",
          icon: ICONS.volume,
          keywords: ["volume", "quieter", "down", "sound", "audio"],
          run: () => {
            changeVolume(-0.1);
            close();
          },
        },
        {
          id: "cmd:mic-mute",
          section: "Audio",
          title: "Toggle Microphone Mute",
          subtitle: "Mute or unmute default audio input",
          badge: "Mic",
          icon: ICONS.mic,
          keywords: ["mic", "microphone", "mute", "input", "voice"],
          run: () => {
            const muted = toggleMicrophoneMute();
            notify({ title: "Microphone", body: muted ? "Muted" : "Active" });
            close();
          },
        },
        // Power Profiles
        ...(powerProfile?.available ?? []).map((prof) => ({
          id: `cmd:power-profile:${prof}`,
          section: "Power",
          title: `Power Profile: ${prof.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}`,
          subtitle: powerProfile?.current === prof ? "Currently active" : "Switch system power profile",
          badge: powerProfile?.current === prof ? "Active" : "Power",
          icon: prof === "performance" ? ICONS.perf : prof === "power-saver" ? ICONS.saver : ICONS.balanced,
          keywords: ["power", "profile", prof, "battery", "cpu", "performance", "balanced", "saver"],
          run: () => {
            choosePowerProfile(prof);
            notify({ title: "Power Profile", body: `Switched to ${prof}` });
            close();
          },
        })),
        // Session & Power
        {
          id: "cmd:lock",
          section: "Power",
          title: "Lock Screen",
          subtitle: "Lock the current Smoothium session",
          badge: "Super+L",
          icon: ICONS.lock,
          keywords: ["lock", "screen", "security", "session"],
          run: () => shell.lock(),
        },
        {
          id: "cmd:sleep",
          section: "Power",
          title: "Sleep / Suspend",
          subtitle: "Suspend system to RAM",
          badge: "Power",
          icon: ICONS.sleep,
          keywords: ["sleep", "suspend", "standby", "power"],
          confirmText: "Press Enter again to suspend",
          run: () => {
            close();
            launch(["systemctl", "suspend"]);
          },
        },
        {
          id: "cmd:reboot",
          section: "Power",
          title: "Reboot System",
          subtitle: "Restart the computer",
          badge: "Power",
          icon: ICONS.reboot,
          keywords: ["reboot", "restart", "power"],
          danger: true,
          confirmText: "Press Enter again to reboot",
          run: () => {
            close();
            launch(["systemctl", "reboot"]);
          },
        },
        {
          id: "cmd:shutdown",
          section: "Power",
          title: "Shut Down System",
          subtitle: "Power off the computer",
          badge: "Power",
          icon: ICONS.shutdown,
          keywords: ["shutdown", "poweroff", "power off", "halt"],
          danger: true,
          confirmText: "Press Enter again to shut down",
          run: () => {
            close();
            launch(["systemctl", "poweroff"]);
          },
        },
      );
    }

    const cmdCandidates: { item: PaletteItem; score: number }[] = [];
    for (const c of commandDefs) {
      const fScore = term
        ? fuzzyScore(term, {
            id: c.id,
            title: c.title,
            subtitle: c.subtitle,
            category: c.section,
            breadcrumb: c.breadcrumb,
            keywords: c.keywords,
          })
        : c.featured
          ? 80
          : -1;
      if (fScore < 0) continue;
      const boost = frecencyBoost(usage, c.id);
      cmdCandidates.push({
        score: fScore + boost,
        item: {
          id: c.id,
          section: c.section,
          title: c.title,
          subtitle: c.subtitle,
          badge: c.badge,
          badgeDanger: c.danger,
          symbolicIcon: c.icon,
          primaryLabel: c.section === "Extensions" ? "Open" : "Run",
          confirmText: c.confirmText,
          onTab: c.section === "Extensions" ? c.run : undefined,
          onPrimary: c.run,
          actions: [{ id: "run", label: c.title, shortcut: "↵", danger: c.danger, run: c.run }],
        },
      });
    }
    cmdCandidates.sort((a, b) => b.score - a.score);

    // Interleave nicely:
    // - Empty query: Running Windows (top), Suggested/Applications, Extensions
    // - Typed query: Answer/Quicklink -> Running Windows -> merged top-scored Apps & Commands
    if (!term) {
      for (const hit of appCandidates.slice(0, Math.max(10, maxResults - out.length - 6))) out.push(hit.item);
      for (const hit of cmdCandidates) out.push(hit.item);
    } else {
      const merged = [...appCandidates, ...cmdCandidates].sort((a, b) => b.score - a.score);
      for (const hit of merged.slice(0, Math.max(6, maxResults - out.length))) out.push(hit.item);
    }

    // 6. Web Search Fallback (when typing a non-trivial query without explicit web prefix)
    if (showWebFallback && rawTrimmed.length >= 2 && !parsed.webShortcut) {
      const built = buildWebSearchUrl(searchEngine, rawTrimmed);
      const openFallback = () => {
        close();
        openExternal(built.url);
      };
      out.push({
        id: `web:fallback:${rawTrimmed}`,
        section: "Web Search",
        title: `Search ${built.label} for "${rawTrimmed}"`,
        subtitle: "Open in default browser",
        badge: built.label,
        symbolicIcon: ICONS.web,
        primaryLabel: "Search Web",
        onPrimary: openFallback,
        onSecondary: () => {
          copyToClipboard(built.url);
          close();
        },
        actions: [
          { id: "open", label: `Search on ${built.label}`, shortcut: "↵", run: openFallback },
          {
            id: "copy",
            label: "Copy Search URL",
            shortcut: "^↵",
            run: () => {
              copyToClipboard(built.url);
              close();
            },
          },
        ],
      });
    }

    return out.slice(0, maxResults);
  }, [
    activeMode,
    parsed,
    query,
    apps,
    openWindows,
    ws,
    output.name,
    usage,
    clipboard,
    fileHits,
    snippets,
    media,
    volume,
    powerProfile,
    showWindows,
    showCalculator,
    showFiles,
    showSystemCommands,
    showWebFallback,
    searchEngine,
    pasteEnabled,
    maxResults,
    close,
    toggleOverview,
    shell,
    notify,
  ]);

  const clampedIndex = Math.max(0, Math.min(index, Math.max(0, items.length - 1)));
  const selectedItem = items[clampedIndex];
  const selectedActions = selectedItem?.actions ?? [];
  const clampedActionIndex = Math.max(0, Math.min(actionIndex, Math.max(0, selectedActions.length - 1)));

  // Flatten items + section headers into exact vertical positions for smooth scrolling.
  const { placed, contentH, itemPositions } = useMemo(() => {
    const list: PlacedRow[] = [];
    const positions: { y: number; height: number }[] = [];
    let y = 4;
    let lastSection = "";
    items.forEach((item, i) => {
      if (item.section !== lastSection) {
        if (lastSection) y += 4;
        list.push({ kind: "section", key: `sec:${item.section}:${i}`, y, height: SECTION_H, label: item.section });
        y += SECTION_H;
        lastSection = item.section;
      }
      const h = item.answer ? ANSWER_H : ROW_H;
      list.push({ kind: "item", key: item.id, y, height: h, item, itemIndex: i });
      positions.push({ y, height: h });
      y += h + ROW_GAP;
    });
    return { placed: list, contentH: Math.max(88, y + 4), itemPositions: positions };
  }, [items]);

  // Palette dimensions
  const w = Math.min(720, Math.max(480, output.width - 48));
  const innerW = w - 24;
  const headerH = 56;
  const footerH = 38;
  const maxListH = Math.max(200, Math.min(440, output.height - headerH - footerH - 120));
  const viewportH = items.length ? Math.min(maxListH, contentH) : 116;
  const totalH = headerH + viewportH + footerH;
  const boxX = Math.round((output.width - w) / 2);
  const boxY = Math.max(28, Math.min(Math.round(output.height * 0.13), output.height - totalH - 28));

  // Keep the selected row comfortably in view inside ScrollView on keyboard navigation.
  useEffect(() => {
    const pos = itemPositions[clampedIndex];
    if (!pos || !scrollRef.current) return;
    const current = scrollOffsetRef.current;
    const pad = 12;
    if (pos.y < current + pad) {
      const target = Math.max(0, pos.y - SECTION_H - 4);
      scrollOffsetRef.current = target;
      scrollRef.current.scrollTo(target, { animated: !reduceMotion });
    } else if (pos.y + pos.height > current + viewportH - pad) {
      const target = Math.max(0, pos.y + pos.height - viewportH + pad);
      scrollOffsetRef.current = target;
      scrollRef.current.scrollTo(target, { animated: !reduceMotion });
    }
  }, [clampedIndex, itemPositions, viewportH, reduceMotion]);

  // Keyboard grab: full Raycast/Vicinae/Keystroke navigation & shortcuts.
  useKeyboardGrab(
    !keyboard
      ? null
      : (event) => {
          if (!event.pressed) return;
          const { key, text, modifiers } = event;
          const ctrl = modifiers.includes("control");
          const alt = modifiers.includes("alt");
          const superMod = modifiers.includes("logo");

          // Escape: step back one layer at a time (confirm -> action panel -> query -> submode -> close)
          if (key === "Escape") {
            if (confirmId) {
              setConfirmId(null);
              return;
            }
            if (actionsOpen) {
              setActionsOpen(false);
              return;
            }
            if (query) {
              setQuery("");
              return;
            }
            if (lockedMode !== "root") {
              setLockedMode("root");
              return;
            }
            close();
            return;
          }

          // Toggle Context Action Panel (Ctrl+K or Alt+Return)
          if ((ctrl && (key === "k" || key === "K")) || (alt && (key === "Return" || key === "KP_Enter"))) {
            if (selectedActions.length > 0) {
              setActionsOpen((prev) => !prev);
              setActionIndex(0);
              setConfirmId(null);
            }
            return;
          }

          // When Context Action Panel is open, arrows & Enter drive it exclusively.
          if (actionsOpen) {
            if (key === "Down" || (ctrl && key === "n")) {
              setActionIndex((i) => Math.min(selectedActions.length - 1, i + 1));
              return;
            }
            if (key === "Up" || (ctrl && key === "p")) {
              setActionIndex((i) => Math.max(0, i - 1));
              return;
            }
            if (key === "Return" || key === "KP_Enter") {
              const act = selectedActions[clampedActionIndex];
              setActionsOpen(false);
              act?.run();
              return;
            }
            return;
          }

          // List Navigation
          if (key === "Down" || (ctrl && (key === "n" || key === "j"))) {
            setConfirmId(null);
            setIndex((i) => (items.length ? (i + 1) % items.length : 0));
            return;
          }
          if (key === "Up" || (ctrl && (key === "p" || key === "k"))) {
            setConfirmId(null);
            setIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
            return;
          }
          if (key === "Page_Down" || key === "Next") {
            setConfirmId(null);
            setIndex((i) => Math.min(Math.max(0, items.length - 1), i + 6));
            return;
          }
          if (key === "Page_Up" || key === "Prior") {
            setConfirmId(null);
            setIndex((i) => Math.max(0, i - 6));
            return;
          }
          if (key === "Home") {
            setConfirmId(null);
            setIndex(0);
            return;
          }
          if (key === "End") {
            setConfirmId(null);
            setIndex(Math.max(0, items.length - 1));
            return;
          }

          // Tab: drill into folder / enter extension / open actions
          if (key === "Tab") {
            if (selectedItem?.onTab) {
              selectedItem.onTab();
            } else if (selectedActions.length > 1) {
              setActionsOpen(true);
              setActionIndex(0);
            }
            return;
          }

          // Enter / Ctrl+Enter: primary or secondary (paste / new window / copy path)
          if (key === "Return" || key === "KP_Enter") {
            if (!selectedItem) return;
            if (ctrl && selectedItem.onSecondary) {
              executeCommandWithOptionalConfirm(selectedItem, selectedItem.onSecondary);
            } else {
              executeCommandWithOptionalConfirm(selectedItem, selectedItem.onPrimary);
            }
            return;
          }

          // Editing shortcuts
          if (ctrl && (key === "u" || key === "U")) {
            setQuery("");
            return;
          }
          if (ctrl && (key === "w" || key === "W")) {
            setQuery((q) => q.replace(/\S+\s*$/, ""));
            return;
          }
          if (key === "BackSpace") {
            if (query.length > 0) {
              setQuery((q) => Array.from(q).slice(0, -1).join(""));
            } else if (lockedMode !== "root") {
              setLockedMode("root");
            }
            return;
          }

          // Printable character input
          if (text && text >= " " && !ctrl && !alt && !superMod) {
            setQuery((q) => q + text);
          }
        },
  );

  const modeMeta = MODE_META[activeMode];
  const activeFill = form ? color.accent + "3F" : color.surfacePressed;
  const hoverMotion = reduceMotion ? instant : tween(0.08, easing.snappy);
  const screenExit = useMemo(
    () => (reduceMotion ? undefined : { opacity: 0, transition: tween(0.12, easing.exit) }),
    [reduceMotion, easing.exit],
  );

  // Compute header text X offset when a sub-mode pill is shown.
  const showModePill = lockedMode !== "root";
  const pillW = showModePill ? Math.max(66, modeMeta.label.length * 8 + 22) : 0;
  const inputX = showModePill ? 44 + pillW + 8 : 44;
  const rightToolsW = query ? 96 : 64;
  const inputW = Math.max(120, w - inputX - rightToolsW - 12);
  const approxCaretX = Math.min(inputX + inputW - 2, inputX + Math.round(query.length * 8.4) + 2);

  // Action Panel geometry (anchored bottom-right inside the palette above footer)
  const actionPanelW = 264;
  const actionPanelH = Math.min(260, 34 + selectedActions.length * 36 + 12);
  const actionPanelX = w - actionPanelW - 12;
  const actionPanelY = totalH - footerH - actionPanelH - 8;

  return (
    <Screen output={output.name} opacity={1} exit={screenExit}>
      {/* Scrim — click anywhere outside to dismiss */}
      <Rect
        width={output.width}
        height={output.height}
        fill={color.base}
        opacity={backdropScrim ? 0.44 : 0.01}
        onPointerDown={() => close()}
      />

      {/* Main Raycast-style Smoked Glass Palette */}
      <Rect
        {...popupReveal(0.5, 0, reduceMotion)}
        x={boxX}
        y={boxY}
        width={w}
        height={totalH}
        radius={radius.panel}
        fill={glassFill}
        blur={blur || undefined}
        border={border}
        shadow={elevation.popup}
        clip
      >
        {/* -------------------------------- Header Search Bar -------------------------------- */}
        <Group width={w} height={headerH}>
          <Icon
            src={modeMeta.icon}
            size={18}
            x={16}
            y={19}
            tint={query || showModePill ? color.accent : color.textSecondary}
            interactive={false}
          />

          {showModePill && (
            <Rect
              x={44}
              y={14}
              width={pillW}
              height={28}
              radius={radius.control}
              fill={activeFill}
              border={{ width: 1, color: color.accent }}
              cursor="pointer"
              onPointerDown={() => enterMode("root", "")}
            >
              <Text
                y={6}
                width={pillW}
                align="center"
                {...type.caption}
                color={color.text}
                interactive={false}
              >
                {modeMeta.label}
              </Text>
            </Rect>
          )}

          <Text
            x={inputX}
            y={17}
            width={inputW}
            maxLines={1}
            font={type.ui}
            size={16}
            weight={query ? 500 : 400}
            lineHeight={1.2}
            color={query ? color.text : color.textMuted}
            interactive={false}
          >
            {query || modeMeta.placeholder}
          </Text>

          {/* Subtle blinking caret */}
          {!actionsOpen && (
            <Rect
              x={query ? approxCaretX : inputX}
              y={17}
              width={2}
              height={22}
              radius={1}
              fill={color.accent}
              opacity={caretOn ? 0.9 : 0}
              interactive={false}
            />
          )}

          {/* Result count pill */}
          <Rect
            x={w - (query ? 92 : 60)}
            y={17}
            width={44}
            height={22}
            radius={radius.micro}
            fill={color.surface}
            border={hairline}
            interactive={false}
          >
            <Text
              y={4}
              width={44}
              align="center"
              {...type.micro}
              font={type.mono}
              color={color.textMuted}
              interactive={false}
            >
              {filesSearching ? "…" : String(items.length)}
            </Text>
          </Rect>

          {/* Clear button */}
          {query && (
            <Rect
              x={w - 40}
              y={14}
              width={28}
              height={28}
              radius={radius.control}
              fill={color.surface}
              border={hairline}
              cursor="pointer"
              onPointerDown={() => setQuery("")}
            >
              <Icon src={ICONS.close} size={13} x={7} y={7} tint={color.textSecondary} interactive={false} />
            </Rect>
          )}

          <Rect y={headerH - 1} width={w} height={1} fill={color.borderSubtle} interactive={false} />
        </Group>

        {/* ----------------------------- Scrollable Results Area ----------------------------- */}
        <Group x={12} y={headerH} width={innerW} height={viewportH}>
          {items.length === 0 ? (
            <Rect
              y={16}
              width={innerW}
              height={84}
              radius={radius.container}
              fill={color.surface}
              border={hairline}
              interactive={false}
            >
              <Text y={22} width={innerW} align="center" {...type.label} color={color.textSecondary} interactive={false}>
                {filesSearching
                  ? "Searching files…"
                  : activeMode === "clipboard"
                    ? "Clipboard history is empty"
                    : activeMode === "shell"
                      ? "Type a command after > to run it"
                      : "No matching apps, windows, or commands"}
              </Text>
              <Text y={46} width={innerW} align="center" {...type.caption} color={color.textMuted} interactive={false}>
                {activeMode === "root"
                  ? "Try math (15% of 240), units (100 km to mi), :emoji, f files, or type 'guide'"
                  : "Press Esc or Backspace to return to Keystroke"}
              </Text>
            </Rect>
          ) : (
            <ScrollView
              ref={scrollRef}
              width={innerW}
              height={viewportH}
              bounces={false}
              onScroll={(offset) => {
                scrollOffsetRef.current = offset;
              }}
              contentStyle={{ height: contentH + 6 }}
            >
              <Group width={innerW} height={contentH}>
                {placed.map((entry) => {
                  if (entry.kind === "section") {
                    return (
                      <Text
                        key={entry.key}
                        x={8}
                        y={entry.y + 5}
                        width={innerW - 16}
                        maxLines={1}
                        {...type.micro}
                        color={color.textMuted}
                        interactive={false}
                      >
                        {entry.label!.toUpperCase()}
                      </Text>
                    );
                  }

                  const item = entry.item!;
                  const idx = entry.itemIndex!;
                  const selected = idx === clampedIndex;
                  const confirming = confirmId === item.id;

                  // Hero Inline Answer Card (Calculator / Units / Base / Color)
                  if (item.answer) {
                    const ans = item.answer;
                    return (
                      <Rect
                        key={entry.key}
                        y={entry.y}
                        width={innerW}
                        height={entry.height}
                        radius={radius.container}
                        fill={selected ? activeFill : color.surface}
                        border={selected ? { width: 1, color: color.accent } : hairline}
                        transition={hoverMotion}
                        cursor="pointer"
                        clip
                        onPointerEnter={() => setIndex(idx)}
                        onPointerDown={() => item.onPrimary()}
                      >
                        {selected && (
                          <Rect
                            x={2}
                            y={18}
                            width={3}
                            height={42}
                            radius={2}
                            fill={color.accent}
                            interactive={false}
                          />
                        )}
                        {/* Swatch for colors or calculator chip */}
                        {ans.swatch ? (
                          <Rect
                            x={16}
                            y={17}
                            width={44}
                            height={44}
                            radius={radius.control}
                            fill={ans.swatch}
                            border={hairline}
                            interactive={false}
                          />
                        ) : (
                          <Rect
                            x={16}
                            y={17}
                            width={44}
                            height={44}
                            radius={radius.control}
                            fill={color.surfaceHover}
                            border={hairline}
                            interactive={false}
                          >
                            <Icon
                              src={ICONS.calc}
                              size={20}
                              x={12}
                              y={12}
                              tint={color.accent}
                              interactive={false}
                            />
                          </Rect>
                        )}
                        <Text
                          x={74}
                          y={16}
                          width={Math.round(innerW * 0.45)}
                          maxLines={1}
                          {...type.caption}
                          color={color.textSecondary}
                          interactive={false}
                        >
                          {ans.expression}
                        </Text>
                        <Text
                          x={74}
                          y={38}
                          width={Math.round(innerW * 0.52)}
                          maxLines={1}
                          {...type.micro}
                          font={type.mono}
                          color={color.textMuted}
                          interactive={false}
                        >
                          {ans.detail}
                        </Text>
                        <Text
                          x={Math.round(innerW * 0.48)}
                          y={22}
                          width={Math.round(innerW * 0.52) - 16}
                          align="end"
                          maxLines={1}
                          font={type.mono}
                          size={22}
                          weight={600}
                          lineHeight={1.2}
                          color={color.text}
                          interactive={false}
                        >
                          {ans.result}
                        </Text>
                      </Rect>
                    );
                  }

                  // Standard Result Row
                  const badgeText = confirming ? "Confirm ↵" : item.badge || "";
                  const badgeW = badgeText ? Math.min(116, Math.max(44, badgeText.length * 7 + 16)) : 0;
                  const textMaxW = innerW - 56 - (badgeW ? badgeW + 18 : 12);

                  return (
                    <Rect
                      key={entry.key}
                      y={entry.y}
                      width={innerW}
                      height={entry.height}
                      radius={radius.control}
                      fill={selected ? activeFill : "transparent"}
                      border={
                        confirming
                          ? { width: 1, color: color.danger }
                          : selected
                            ? { width: 1, color: color.accent }
                            : undefined
                      }
                      transition={hoverMotion}
                      cursor="pointer"
                      clip
                      onPointerEnter={() => setIndex(idx)}
                      onPointerDown={() => executeCommandWithOptionalConfirm(item, item.onPrimary)}
                    >
                      {/* 3px precision active indicator bar */}
                      {selected && (
                        <Rect
                          x={2}
                          y={13}
                          width={3}
                          height={18}
                          radius={2}
                          fill={confirming || item.badgeDanger ? color.danger : color.accent}
                          interactive={false}
                        />
                      )}

                      {/* Leading icon: unmasked full-colour app icon, emoji glyph, or symbolic chip */}
                      {item.appIcon ? (
                        <Image
                          src={item.appIcon}
                          x={14}
                          y={10}
                          width={24}
                          height={24}
                          fit="contain"
                          interactive={false}
                        />
                      ) : item.glyph ? (
                        <Text
                          x={10}
                          y={8}
                          width={32}
                          align="center"
                          size={21}
                          color={color.text}
                          interactive={false}
                        >
                          {item.glyph}
                        </Text>
                      ) : (
                        <Rect
                          x={12}
                          y={8}
                          width={28}
                          height={28}
                          radius={radius.micro}
                          fill={selected ? color.surfaceHover : color.surface}
                          border={hairline}
                          interactive={false}
                        >
                          <Icon
                            src={item.symbolicIcon || ICONS.search}
                            size={16}
                            x={6}
                            y={6}
                            tint={
                              confirming || item.badgeDanger
                                ? color.danger
                                : selected
                                  ? color.accent
                                  : color.textSecondary
                            }
                            interactive={false}
                          />
                        </Rect>
                      )}

                      {/* Title & subtitle */}
                      {item.subtitle || confirming ? (
                        <>
                          <Text
                            x={50}
                            y={6}
                            width={textMaxW}
                            maxLines={1}
                            {...type.label}
                            color={confirming ? color.danger : color.text}
                            interactive={false}
                          >
                            {item.title}
                          </Text>
                          <Text
                            x={50}
                            y={24}
                            width={textMaxW}
                            maxLines={1}
                            {...type.caption}
                            color={confirming ? color.warning : color.textSecondary}
                            interactive={false}
                          >
                            {confirming ? item.confirmText : item.subtitle}
                          </Text>
                        </>
                      ) : (
                        <Text
                          x={50}
                          y={13}
                          width={textMaxW}
                          maxLines={1}
                          {...type.label}
                          color={color.text}
                          interactive={false}
                        >
                          {item.title}
                        </Text>
                      )}

                      {/* Right metadata / shortcut badge */}
                      {badgeText && (
                        <Rect
                          x={innerW - badgeW - 10}
                          y={11}
                          width={badgeW}
                          height={22}
                          radius={radius.micro}
                          fill={selected ? color.surfaceHover : color.surface}
                          border={
                            confirming || item.badgeDanger ? { width: 1, color: color.danger } : hairline
                          }
                          interactive={false}
                        >
                          <Text
                            y={4}
                            width={badgeW}
                            align="center"
                            maxLines={1}
                            {...type.micro}
                            font={type.mono}
                            color={
                              confirming || item.badgeDanger
                                ? color.danger
                                : selected
                                  ? color.text
                                  : color.textMuted
                            }
                            interactive={false}
                          >
                            {badgeText}
                          </Text>
                        </Rect>
                      )}
                    </Rect>
                  );
                })}
              </Group>
            </ScrollView>
          )}
        </Group>

        {/* ---------------------------------- Footer Bar ------------------------------------ */}
        <Group y={totalH - footerH} width={w} height={footerH}>
          <Rect width={w} height={1} fill={color.borderSubtle} interactive={false} />
          <Rect y={1} width={w} height={footerH - 1} fill={color.surface} interactive={false} />

          {/* Left status hint */}
          <Text
            x={16}
            y={12}
            width={Math.max(120, w - 340)}
            maxLines={1}
            {...type.micro}
            font={type.mono}
            color={confirmId ? color.warning : color.textMuted}
            interactive={false}
          >
            {confirmId
              ? "Press Enter to confirm · Esc to cancel"
              : lockedMode !== "root"
                ? `${modeMeta.label} · Backspace to return`
                : selectedItem?.onSecondary
                  ? "↑↓ Navigate · ↵ Open · ^↵ Secondary"
                  : "Keystroke · :emoji · f files · > shell · guide"}
          </Text>

          {/* Right action pills: Primary + Actions (^K) + Windows Overview */}
          <Rect
            x={w - 318}
            y={7}
            width={108}
            height={24}
            radius={radius.micro}
            fill={color.surfaceHover}
            border={hairline}
            opacity={selectedItem ? 1 : 0.4}
            cursor={selectedItem ? "pointer" : "default"}
            onPointerDown={() => {
              if (selectedItem) executeCommandWithOptionalConfirm(selectedItem, selectedItem.onPrimary);
            }}
          >
            <Text
              y={4}
              width={108}
              align="center"
              maxLines={1}
              {...type.micro}
              font={type.mono}
              color={color.text}
              interactive={false}
            >
              {selectedItem ? `${selectedItem.primaryLabel} ↵` : "Open ↵"}
            </Text>
          </Rect>

          <Rect
            x={w - 204}
            y={7}
            width={102}
            height={24}
            radius={radius.micro}
            fill={actionsOpen ? activeFill : color.surface}
            border={actionsOpen ? { width: 1, color: color.accent } : hairline}
            opacity={selectedActions.length ? 1 : 0.4}
            cursor={selectedActions.length ? "pointer" : "default"}
            onPointerDown={() => {
              if (!selectedActions.length) return;
              setActionsOpen((prev) => !prev);
              setActionIndex(0);
            }}
          >
            <Text
              y={4}
              width={102}
              align="center"
              {...type.micro}
              font={type.mono}
              color={actionsOpen ? color.text : color.textSecondary}
              interactive={false}
            >
              Actions ^K
            </Text>
          </Rect>

          <Rect
            x={w - 96}
            y={7}
            width={84}
            height={24}
            radius={radius.micro}
            fill={color.surface}
            border={hairline}
            cursor="pointer"
            onPointerDown={() => toggleOverview()}
          >
            <Text
              y={4}
              width={84}
              align="center"
              {...type.micro}
              font={type.mono}
              color={color.textSecondary}
              interactive={false}
            >
              Windows
            </Text>
          </Rect>
        </Group>

        {/* ------------------------- Floating Context Action Panel (^K) --------------------- */}
        {actionsOpen && selectedItem && selectedActions.length > 0 && (
          <Rect
            {...popupReveal(1, 1, reduceMotion)}
            x={actionPanelX}
            y={actionPanelY}
            width={actionPanelW}
            height={actionPanelH}
            radius={radius.container}
            fill={color.matte}
            border={border}
            shadow={elevation.popup}
            clip
          >
            <Text
              x={12}
              y={9}
              width={actionPanelW - 24}
              maxLines={1}
              {...type.micro}
              color={color.textMuted}
              interactive={false}
            >
              {selectedItem.title}
            </Text>
            <Rect y={29} width={actionPanelW} height={1} fill={color.borderSubtle} interactive={false} />
            {selectedActions.map((act, i) => {
              const active = i === clampedActionIndex;
              return (
                <Rect
                  key={act.id}
                  x={6}
                  y={35 + i * 36}
                  width={actionPanelW - 12}
                  height={32}
                  radius={radius.control}
                  fill={active ? activeFill : "transparent"}
                  border={active ? { width: 1, color: act.danger ? color.danger : color.accent } : undefined}
                  cursor="pointer"
                  onPointerEnter={() => setActionIndex(i)}
                  onPointerDown={() => {
                    setActionsOpen(false);
                    act.run();
                  }}
                >
                  <Text
                    x={10}
                    y={8}
                    width={actionPanelW - 70}
                    maxLines={1}
                    {...type.caption}
                    color={act.danger ? color.danger : color.text}
                    interactive={false}
                  >
                    {act.label}
                  </Text>
                  {act.shortcut && (
                    <Text
                      x={actionPanelW - 56}
                      y={8}
                      width={34}
                      align="end"
                      {...type.micro}
                      font={type.mono}
                      color={color.textMuted}
                      interactive={false}
                    >
                      {act.shortcut}
                    </Text>
                  )}
                </Rect>
              );
            })}
          </Rect>
        )}
      </Rect>
    </Screen>
  );
}

const plugin: DesktopPlugin = {
  api: 1,
  launcher: { render: KeystrokeLauncher },
};

export default plugin;
