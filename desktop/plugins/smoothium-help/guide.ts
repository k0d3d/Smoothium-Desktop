/**
 * Pure domain model, accurate Smoothium reference data, interactive sandbox
 * geometry, Explorer Quests & XP progression, Keystroke Dojo chord matcher,
 * and fuzzy search for the Smoothium Help Studio plugin.
 *
 * Intentionally zero React / compositor runtime dependencies so every rule is
 * deterministic and directly unit-testable with Node's test runner.
 */

export type ChapterId = "welcome" | "layouts" | "docks" | "overview" | "shortcuts" | "plugins";

export interface ChapterHighlight {
  readonly title: string;
  readonly detail: string;
  readonly badge?: string;
  readonly keys?: readonly string[];
}

export interface Chapter {
  readonly id: ChapterId;
  readonly number: number;
  readonly title: string;
  readonly shortTitle: string;
  readonly tagline: string;
  readonly summary: string;
  /** Verified Adwaita symbolic path relative to /usr/share/icons/Adwaita/symbolic/ without -symbolic.svg. */
  readonly icon: string;
  readonly questId: QuestId;
  readonly highlights: readonly ChapterHighlight[];
}

export type ShortcutCategory =
  | "Layouts & Tiling"
  | "Stacked Docks & Windows"
  | "Overview & Launcher"
  | "Workspaces"
  | "Capture & System";

export interface ShortcutEntry {
  readonly id: string;
  readonly category: ShortcutCategory;
  readonly label: string;
  readonly detail: string;
  readonly keys: readonly string[];
  readonly chapter: ChapterId;
  /** Optional Keystroke Dojo challenge ID so users can click "Practice". */
  readonly challengeId?: string;
  readonly essential?: boolean;
}

export interface TipEntry {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly keys?: readonly string[];
  readonly chapter: ChapterId;
}

export interface PluginFeature {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly summary: string;
  readonly highlights: readonly string[];
  readonly shortcut?: readonly string[];
}

export type LayoutDemoMode = "floating" | "columns" | "sliding";

export interface MiniWindowBox {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly focused?: boolean;
  readonly stacked?: boolean;
}

export interface DockSandboxZone {
  readonly id: string;
  readonly label: string;
  readonly layer: "desktop" | "ontop";
  readonly sampleApp: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type QuestId =
  | "visit-welcome"
  | "visit-layouts"
  | "visit-docks"
  | "visit-overview"
  | "visit-shortcuts"
  | "visit-plugins"
  | "try-layout-demo"
  | "try-dock-sandbox"
  | "shuffle-tip"
  | "run-search"
  | "dojo-first-clear"
  | "dojo-streak-3";

export interface Quest {
  readonly id: QuestId;
  readonly title: string;
  readonly detail: string;
  readonly xp: number;
  readonly chapter: ChapterId;
}

export interface ExplorerRankInfo {
  readonly title: string;
  readonly level: number;
  readonly xp: number;
  readonly currentFloor: number;
  readonly nextThreshold: number | null;
  readonly progress: number;
}

export interface KeyChallenge {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly keys: readonly string[];
  /** Required normalized modifiers (subset of "logo" | "shift" | "control" | "alt"). */
  readonly modifiers: readonly ("logo" | "shift" | "control" | "alt")[];
  /** Accepted keysym names (matched case-insensitively where appropriate). */
  readonly acceptedKeys: readonly string[];
  readonly xp: number;
  readonly chapter: ChapterId;
}

export interface KeyInputLike {
  readonly key: string;
  readonly modifiers: readonly string[];
  readonly pressed: boolean;
  readonly repeat?: boolean;
}

export interface HelpProgress {
  readonly completedQuests: readonly QuestId[];
  readonly completedChallenges: readonly string[];
  readonly bonusXp: number;
  readonly bestStreak: number;
}

export type SearchResultKind = "chapter" | "shortcut" | "plugin" | "tip" | "challenge";

export interface SearchResult {
  readonly id: string;
  readonly kind: SearchResultKind;
  readonly title: string;
  readonly subtitle: string;
  readonly chapter: ChapterId;
  readonly keys?: readonly string[];
  readonly challengeId?: string;
  readonly score: number;
}

export const CHAPTERS: readonly Chapter[] = [
  {
    id: "welcome",
    number: 1,
    title: "Welcome & Live Tour",
    shortTitle: "Welcome",
    tagline: "Smoked Glass & Precision Steel — Wayland built for flow.",
    summary:
      "Smoothium composes your desktop from four crisp depth layers, per-workspace layout modes, and hot-swappable native plugins. Explore each chapter, test interactive sandboxes, and earn Explorer XP.",
    icon: "actions/go-home",
    questId: "visit-welcome",
    highlights: [
      {
        title: "Layer 0 · Wallpaper Ground",
        detail: "Per-monitor ground plane beneath everything, with independent work areas and DPI scaling.",
        badge: "Layer 0",
      },
      {
        title: "Layer 1 · Desktop Dock",
        detail: "Pinned widgets & dashboards living directly over your wallpaper. Reveal per monitor anytime with Super+D.",
        badge: "Layer 1",
        keys: ["Super", "D"],
      },
      {
        title: "Layer 2 · Workspaces & Layouts",
        detail: "Dynamic horizontal workspaces where each monitor & workspace can be Floating, Columns, or Sliding Tiles.",
        badge: "Layer 2",
        keys: ["Super", "Shift", "L"],
      },
      {
        title: "Layer 3 · On-Top Docks",
        detail: "Live companion apps & scratchpads floating above every workspace. Hide or show per monitor with Super+`.",
        badge: "Layer 3",
        keys: ["Super", "`"],
      },
    ],
  },
  {
    id: "layouts",
    number: 2,
    title: "Layouts & Tiling",
    shortTitle: "Layouts",
    tagline: "Floating, Columns, or infinite Sliding Tiles — per workspace and monitor.",
    summary:
      "Switch layout engines on the fly with Super+Shift+L. Smoothium remembers floating geometry when you tile and restores it cleanly when you float back.",
    icon: "actions/view-grid",
    questId: "visit-layouts",
    highlights: [
      {
        title: "Floating Mode",
        detail: "Classic free-form windows with snap edges (drag to top to maximize, left/right to half-snap, or hold 1.5s at an edge to move workspaces).",
        badge: "Floating",
      },
      {
        title: "Columns Mode",
        detail: "Automatic side-by-side master/stack tiling with draggable column dividers and Super+Shift+T layout presets.",
        badge: "Columns",
        keys: ["Super", "Shift", "T"],
      },
      {
        title: "Sliding Tiles Mode",
        detail: "A scrollable horizontal ribbon of columns. Cycle widths with Super+R, stack windows with Super+[ / ], pan with Super+Shift+Wheel, and auto-scroll to off-screen windows when selected from Overview.",
        badge: "Sliding",
        keys: ["Super", "R"],
      },
    ],
  },
  {
    id: "docks",
    number: 3,
    title: "Stacked Dock Areas",
    shortTitle: "Docks",
    tagline: "Two dedicated window layers across six non-overlapping monitor zones.",
    summary:
      "Dock any live application into a persistent zone on Layer 1 (Desktop) or Layer 3 (On-Top). Multiple windows in one zone stack into crisp tabs, support adjustable opacity, and tear off smoothly by dragging their header.",
    icon: "actions/view-pin",
    questId: "visit-docks",
    highlights: [
      {
        title: "Per-Monitor Show Desktop",
        detail: "Press Super+D to slide away Workspace Layer 2 on the monitor under your pointer and interact directly with your Layer 1 Desktop Dock widgets.",
        badge: "Per Monitor",
        keys: ["Super", "D"],
      },
      {
        title: "Per-Monitor On-Top Scratchpads",
        detail: "Press Super+P to pin a window On-Top across all workspaces, and tap Super+` to hide or summon your Layer 3 docks per monitor.",
        badge: "Scratchpad",
        keys: ["Super", "`"],
      },
      {
        title: "Window Action Menu & Drag-to-Dock",
        detail: "Super+Right-Click any window to dock, float, move workspaces, or drag its handle straight onto the glowing 6-zone Dock Drop Overlay.",
        badge: "Menu",
        keys: ["Super", "R-Click"],
      },
    ],
  },
  {
    id: "overview",
    number: 4,
    title: "Overview & Launcher",
    shortTitle: "Overview",
    tagline: "AltScape's 12 live layouts paired with Keystroke's instant command palette.",
    summary:
      "Both the Overview and the App Launcher are composable slots. Out of the box, AltScape powers live-mirrored window overview & switching while Keystroke gives you Spotlight-speed search, math, files, and shell tools.",
    icon: "ui/focus-windows",
    questId: "visit-overview",
    highlights: [
      {
        title: "AltScape · 12 Live Layouts",
        detail: "Grid, Strip, Carousel, Ring, List, Overview, Stack, Dock, Compact, Spread, Columns, and Fan — with dock layer badges and live Mirror thumbnails.",
        badge: "12 Layouts",
        keys: ["Super"],
      },
      {
        title: "AltScape Scroll & Switcher",
        detail: "Choose edge-switch or ctrl-windows wheel behavior in Overview, or summon the quick switcher anytime with Super+Alt+Tab.",
        badge: "Switcher",
        keys: ["Super", "Alt", "Tab"],
      },
      {
        title: "Keystroke Command Prefixes",
        detail: "Open with Super+Space. Type math/units/HEX directly, or prefix with ':' emoji, 'cb' clipboard, 'f ' files, 'sn' snippets, '>' shell, 'g '/'gh '/'?' web search.",
        badge: "Prefixes",
        keys: ["Super", "Space"],
      },
    ],
  },
  {
    id: "shortcuts",
    number: 5,
    title: "Shortcuts & Key Lab",
    shortTitle: "Shortcuts",
    tagline: "Build muscle memory in the live Keystroke Dojo, then browse every binding.",
    summary:
      "Enter Practice Mode in the Keystroke Dojo to test real Smoothium key chords safely inside this window without disturbing your desktop behind it.",
    icon: "devices/input-keyboard",
    questId: "visit-shortcuts",
    highlights: [
      {
        title: "Safe Chord Capture",
        detail: "While Help Studio is open, desktop bindings pause automatically so you can press Super+D, Super+Shift+L, or Super+R right here.",
        badge: "Dojo",
      },
    ],
  },
  {
    id: "plugins",
    number: 6,
    title: "Plugins & Tools",
    shortTitle: "Plugins",
    tagline: "Everything in Smoothium is a composable slot — inspect live status below.",
    summary:
      "Built-in and user plugins compose into Panel, Quick Settings, Overview, Launcher, Overlay, Service, and Help slots. Toggle or configure any plugin anytime in Desktop Settings → Plugins.",
    icon: "mimetypes/application-x-addon",
    questId: "visit-plugins",
    highlights: [
      {
        title: "Hot-Swappable Slots",
        detail: "Disabling a plugin falls back cleanly to Smoothium's built-in surface with zero shell restarts.",
        badge: "API v1",
      },
    ],
  },
];

export const SHORTCUT_CATEGORIES: readonly ShortcutCategory[] = [
  "Layouts & Tiling",
  "Stacked Docks & Windows",
  "Overview & Launcher",
  "Workspaces",
  "Capture & System",
];

export const SHORTCUTS: readonly ShortcutEntry[] = [
  // Layouts & Tiling
  {
    id: "sc-layout-cycle",
    category: "Layouts & Tiling",
    label: "Cycle Workspace Layout",
    detail: "Switch between Floating, Columns, and Sliding Tiles on this workspace",
    keys: ["Super", "Shift", "L"],
    chapter: "layouts",
    challengeId: "dojo-layout-cycle",
    essential: true,
  },
  {
    id: "sc-sliding-width",
    category: "Layouts & Tiling",
    label: "Cycle Sliding Column Width",
    detail: "Resize focused column through 33%, 50%, 66%, 80%, and 100%",
    keys: ["Super", "R"],
    chapter: "layouts",
    challengeId: "dojo-column-width",
  },
  {
    id: "sc-stack-in",
    category: "Layouts & Tiling",
    label: "Stack Window into Column",
    detail: "Consume focused window vertically into the adjacent Sliding column",
    keys: ["Super", "["],
    chapter: "layouts",
    challengeId: "dojo-stack",
  },
  {
    id: "sc-stack-out",
    category: "Layouts & Tiling",
    label: "Unstack Window",
    detail: "Expel focused window out into its own Sliding Tiles column",
    keys: ["Super", "]"],
    chapter: "layouts",
    challengeId: "dojo-unstack",
  },
  {
    id: "sc-pan-strip",
    category: "Layouts & Tiling",
    label: "Pan Sliding Strip",
    detail: "Scroll horizontally across Sliding Tiles columns",
    keys: ["Super", "Shift", "Wheel"],
    chapter: "layouts",
  },
  {
    id: "sc-toggle-tile",
    category: "Layouts & Tiling",
    label: "Toggle Float / Tile",
    detail: "Float a tiled window or snap it back into the workspace layout",
    keys: ["Super", "T"],
    chapter: "layouts",
  },
  {
    id: "sc-column-preset",
    category: "Layouts & Tiling",
    label: "Cycle Column Preset",
    detail: "Switch tiling column splits (or width in Sliding Tiles)",
    keys: ["Super", "Shift", "T"],
    chapter: "layouts",
  },
  {
    id: "sc-focus-lr",
    category: "Layouts & Tiling",
    label: "Focus / Snap Left or Right",
    detail: "Move column focus in Sliding mode or snap half-screen",
    keys: ["Super", "← / →"],
    chapter: "layouts",
  },
  {
    id: "sc-move-col",
    category: "Layouts & Tiling",
    label: "Reorder Sliding Column",
    detail: "Shift the focused Sliding Tiles column left or right",
    keys: ["Super", "Ctrl", "← / →"],
    chapter: "layouts",
  },
  {
    id: "sc-fullscreen",
    category: "Layouts & Tiling",
    label: "Toggle Fullscreen",
    detail: "Expand focused window to cover the entire output",
    keys: ["Super", "F"],
    chapter: "layouts",
  },
  {
    id: "sc-maximize",
    category: "Layouts & Tiling",
    label: "Toggle Maximize",
    detail: "Fill the monitor work area while keeping bar and dock visible",
    keys: ["Alt", "F10"],
    chapter: "layouts",
  },

  // Stacked Docks & Windows
  {
    id: "sc-show-desktop",
    category: "Stacked Docks & Windows",
    label: "Show Desktop (Per Monitor)",
    detail: "Slide away Workspace Layer 2 to reveal Layer 1 Desktop Docks",
    keys: ["Super", "D"],
    chapter: "docks",
    challengeId: "dojo-show-desktop",
    essential: true,
  },
  {
    id: "sc-toggle-ontop",
    category: "Stacked Docks & Windows",
    label: "Toggle On-Top Docks (Per Monitor)",
    detail: "Hide or summon Layer 3 floating scratchpad docks",
    keys: ["Super", "`"],
    chapter: "docks",
    challengeId: "dojo-ontop-toggle",
  },
  {
    id: "sc-dock-ontop",
    category: "Stacked Docks & Windows",
    label: "Dock / Undock On-Top",
    detail: "Pin focused window to a Layer 3 On-Top dock zone",
    keys: ["Super", "P"],
    chapter: "docks",
    challengeId: "dojo-dock-ontop",
  },
  {
    id: "sc-dock-desktop",
    category: "Stacked Docks & Windows",
    label: "Dock / Undock to Desktop",
    detail: "Pin focused window to a Layer 1 Desktop Dock zone",
    keys: ["Super", "Shift", "P"],
    chapter: "docks",
    challengeId: "dojo-dock-desktop",
  },
  {
    id: "sc-window-menu",
    category: "Stacked Docks & Windows",
    label: "Window Action Menu",
    detail: "Open context menu to dock, tile, move workspace, or capture window",
    keys: ["Super", "Right-Click"],
    chapter: "docks",
  },
  {
    id: "sc-send-monitor",
    category: "Stacked Docks & Windows",
    label: "Send Window to Adjacent Monitor",
    detail: "Move focused window to the left or right display",
    keys: ["Super", "Shift", "← / →"],
    chapter: "docks",
  },
  {
    id: "sc-close-win",
    category: "Stacked Docks & Windows",
    label: "Close Focused Window",
    detail: "Gracefully close the active application window",
    keys: ["Alt", "F4"],
    chapter: "docks",
  },

  // Overview & Launcher
  {
    id: "sc-overview",
    category: "Overview & Launcher",
    label: "AltScape Overview",
    detail: "Tap Super to browse live mirrored windows across 12 layouts",
    keys: ["Super"],
    chapter: "overview",
    essential: true,
  },
  {
    id: "sc-altscape-switcher",
    category: "Overview & Launcher",
    label: "AltScape Window Switcher",
    detail: "Open the quick AltScape switcher (add Shift to cycle backward)",
    keys: ["Super", "Alt", "Tab"],
    chapter: "overview",
  },
  {
    id: "sc-keystroke",
    category: "Overview & Launcher",
    label: "Keystroke Launcher",
    detail: "Instant search for apps, windows, math, files, emojis & commands",
    keys: ["Super", "Space"],
    chapter: "overview",
    challengeId: "dojo-keystroke",
    essential: true,
  },

  // Workspaces
  {
    id: "sc-ws-switch",
    category: "Workspaces",
    label: "Switch Workspace",
    detail: "Slide to previous or next workspace (or Super+Wheel)",
    keys: ["Super", "PgUp / PgDn"],
    chapter: "welcome",
    challengeId: "dojo-workspace-next",
  },
  {
    id: "sc-ws-move",
    category: "Workspaces",
    label: "Move Window to Workspace",
    detail: "Carry the focused window to the previous or next workspace",
    keys: ["Super", "Shift", "PgUp / PgDn"],
    chapter: "welcome",
  },
  {
    id: "sc-ws-reorder",
    category: "Workspaces",
    label: "Reorder Workspace",
    detail: "Shift the entire active workspace left or right in the strip",
    keys: ["Super", "Ctrl", "PgUp / PgDn"],
    chapter: "welcome",
  },

  // Capture & System
  {
    id: "sc-clipboard",
    category: "Capture & System",
    label: "Clipboard History",
    detail: "Browse copied text & images and paste directly into the last window",
    keys: ["Super", "Shift", "V"],
    chapter: "plugins",
    challengeId: "dojo-clipboard",
  },
  {
    id: "sc-screenshot-region",
    category: "Capture & System",
    label: "Screenshot Region + OCR",
    detail: "Drag a region to copy, save, or extract text via OCR",
    keys: ["Super", "Shift", "R"],
    chapter: "plugins",
  },
  {
    id: "sc-screenshot-screen",
    category: "Capture & System",
    label: "Capture Screen (Plugin)",
    detail: "Quick-copy the current screen via the Screenshot plugin",
    keys: ["Super", "Shift", "S"],
    chapter: "plugins",
  },
  {
    id: "sc-print",
    category: "Capture & System",
    label: "Full Screen Screenshot",
    detail: "Save PNG to Pictures/Screenshots and copy to clipboard",
    keys: ["Print"],
    chapter: "plugins",
  },
  {
    id: "sc-quick-settings",
    category: "Capture & System",
    label: "Quick Settings",
    detail: "Open remembered per-device Sound mixer, multi-NIC Wi-Fi, Bluetooth, and Power controls",
    keys: ["Super", "S"],
    chapter: "plugins",
    challengeId: "dojo-quick-settings",
  },
  {
    id: "sc-notifications",
    category: "Capture & System",
    label: "Notifications & Calendar",
    detail: "Open grouped notification center and monthly calendar (also Super+M)",
    keys: ["Super", "V"],
    chapter: "plugins",
  },
  {
    id: "sc-lock",
    category: "Capture & System",
    label: "Lock Screen",
    detail: "Lock your Smoothium Wayland session immediately",
    keys: ["Super", "L"],
    chapter: "welcome",
  },
  {
    id: "sc-terminal",
    category: "Capture & System",
    label: "Launch Terminal",
    detail: "Open your configured default terminal session",
    keys: ["Super", "Enter"],
    chapter: "welcome",
  },
  {
    id: "sc-help",
    category: "Capture & System",
    label: "Smoothium Help Studio",
    detail: "Toggle this interactive guide & Keystroke Dojo (also Super+/)",
    keys: ["Super", "F1"],
    chapter: "welcome",
  },
];

export const TIPS: readonly TipEntry[] = [
  {
    id: "tip-edge-hold",
    title: "Drag-and-Hold Edge Workspace Jump",
    body: "Drag any window to the left or right screen edge and hold for 1.5 seconds — an accent progress rail charges up and carries it straight into the adjacent workspace.",
    keys: ["Super", "Drag"],
    chapter: "layouts",
  },
  {
    id: "tip-per-monitor-desktop",
    title: "Show Desktop Is Per Monitor",
    body: "Pressing Super+D only hides Workspace Layer 2 on the display under your pointer, so your reference windows on secondary monitors stay right where they are.",
    keys: ["Super", "D"],
    chapter: "docks",
  },
  {
    id: "tip-sliding-stack",
    title: "Stack Companion Windows Vertically",
    body: "In Sliding Tiles mode, press Super+[ to tuck a terminal or docs window right below the column next to it, and Super+] to pop it back out.",
    keys: ["Super", "["],
    chapter: "layouts",
  },
  {
    id: "tip-dock-opacity",
    title: "Translucent Reference Scratchpads",
    body: "Every Stacked Dock header includes an opacity toggle so you can keep a live terminal, chat, or notes window gently translucent on top of your editor.",
    keys: ["Super", "P"],
    chapter: "docks",
  },
  {
    id: "tip-keystroke-math",
    title: "Instant Math, Units & HEX in Keystroke",
    body: "Press Super+Space and type '15% of 240', '100 km to mi', or '#E5A50A' — press Enter to copy or Ctrl+Enter to paste straight into your focused app.",
    keys: ["Super", "Space"],
    chapter: "overview",
  },
  {
    id: "tip-window-menu-dock",
    title: "Drag Out of Super+Right-Click to Dock",
    body: "Super+Right-Click any window to open the Window Action Menu, then grab the top drag handle to smoothly reveal the 6-zone Dock Drop Overlay.",
    keys: ["Super", "R-Click"],
    chapter: "docks",
  },
  {
    id: "tip-clipboard-images",
    title: "Visual Clipboard History with Auto-Paste",
    body: "Super+Shift+V captures both text snippets and copied screenshots. Click any entry to paste directly back into the app you were just using.",
    keys: ["Super", "Shift", "V"],
    chapter: "plugins",
  },
  {
    id: "tip-altscape-12",
    title: "Switch AltScape's 12 Layouts Anytime",
    body: "Click the AltScape panel face or open Desktop Settings → Plugins → Altscape to switch between Grid, Carousel, Ring, Fan, Spread, and more.",
    keys: ["Super"],
    chapter: "overview",
  },
];

export const PLUGIN_FEATURES: readonly PluginFeature[] = [
  {
    id: "altscape",
    name: "AltScape",
    icon: "ui/focus-windows",
    summary: "Live-mirrored Overview & Switcher with 12 layouts, dock badges, and configurable wheel navigation.",
    highlights: ["12 layouts (Grid, Carousel, Ring, Fan…)", "Edge-switch & Ctrl+Wheel scroll modes", "Dock layer indicators on previews"],
    shortcut: ["Super"],
  },
  {
    id: "keystroke",
    name: "Keystroke",
    icon: "actions/system-search",
    summary: "Raycast-class command palette for apps, windows, calculator, units, colors, files, snippets & shell.",
    highlights: ["Prefixes: : emoji, cb clipboard, f files, > shell", "Inline calculator, unit & HEX inspector", "Ctrl+K context actions & Ctrl+Enter paste"],
    shortcut: ["Super", "Space"],
  },
  {
    id: "screenshot",
    name: "Screenshot + OCR",
    icon: "devices/camera-photo",
    summary: "Capture-layer overlay that reads the live scene cleanly without dismissing popups underneath.",
    highlights: ["Region select & OCR text extraction", "Instant clipboard + Pictures save", "Works over Overview and Settings"],
    shortcut: ["Super", "Shift", "R"],
  },
  {
    id: "clipboard",
    name: "Clipboard History",
    icon: "actions/edit-paste",
    summary: "Persistent text and image clipboard manager with one-click paste back into your focused window.",
    highlights: ["Captures both text and PNG images", "Live thumbnails & search filtering", "Auto-paste into last focused client"],
    shortcut: ["Super", "Shift", "V"],
  },
  {
    id: "window-session",
    name: "Window Session",
    icon: "actions/document-save",
    summary: "Remembers window geometry, monitor placement, dock zones, and optional login session relaunch.",
    highlights: ["Saves floating, tiled & docked positions", "Per-monitor placement restoration", "Auto-save & manual snapshot controls"],
  },
  {
    id: "kdeconnect",
    name: "KDE Connect",
    icon: "devices/phone",
    summary: "Native GSConnect bridge for phone battery, notifications, ping, file sharing, and remote input.",
    highlights: ["Remote touchpad & keyboard input", "Battery, ring phone & quick actions", "Native panel sheet with live status"],
  },
  {
    id: "workspaces",
    name: "Workspace Indicator",
    icon: "actions/view-grid",
    summary: "Optional panel face displaying dots or numeric workspace counters for fast visual orientation.",
    highlights: ["Dots or number badge modes", "Click to cycle or jump workspaces", "Toggle anytime in Desktop Settings"],
  },
  {
    id: "smoothium-help",
    name: "Smoothium Help",
    icon: "legacy/help-browser",
    summary: "This composable interactive guide studio with live layout/dock sandboxes, Explorer Quests, and Keystroke Dojo.",
    highlights: ["Interactive Layout & 4-Layer Dock previews", "Live Keystroke Dojo shortcut trainer", "Instant fuzzy guide search (/)"],
    shortcut: ["Super", "F1"],
  },
];

export const DOCK_SANDBOX_ZONES: readonly DockSandboxZone[] = [
  { id: "desktop-top-left", label: "Top-Left", layer: "desktop", sampleApp: "System Monitor", x: 0.02, y: 0.03, width: 0.3, height: 0.44 },
  { id: "desktop-bottom-left", label: "Bottom-Left", layer: "desktop", sampleApp: "Calendar", x: 0.02, y: 0.51, width: 0.3, height: 0.46 },
  { id: "desktop-center", label: "Center Widget", layer: "desktop", sampleApp: "Music Deck", x: 0.34, y: 0.52, width: 0.32, height: 0.45 },
  { id: "ontop-top-center", label: "Top Scratchpad", layer: "ontop", sampleApp: "Quick Notes", x: 0.34, y: 0.03, width: 0.32, height: 0.45 },
  { id: "ontop-top-right", label: "Top-Right", layer: "ontop", sampleApp: "Terminal", x: 0.68, y: 0.03, width: 0.3, height: 0.44 },
  { id: "ontop-bottom-right", label: "Bottom-Right", layer: "ontop", sampleApp: "Chat", x: 0.68, y: 0.51, width: 0.3, height: 0.46 },
];

export const SLIDING_WIDTH_PRESETS: readonly number[] = [0.34, 0.5, 0.66, 0.8];

/**
 * Compute miniature glass window rectangles for the interactive Layout Preview
 * widget. Every returned box stays cleanly inside the preview monitor frame.
 */
export function computeLayoutDemoBoxes(
  mode: LayoutDemoMode,
  widthPresetIndex: number,
  containerW: number,
  containerH: number,
): readonly MiniWindowBox[] {
  const pad = 10;
  const gap = 8;
  const innerW = Math.max(120, containerW - pad * 2);
  const innerH = Math.max(80, containerH - pad * 2);

  if (mode === "floating") {
    return [
      { id: "w1", label: "Editor", x: pad + 8, y: pad + 8, width: Math.round(innerW * 0.52), height: Math.round(innerH * 0.68), focused: true },
      { id: "w2", label: "Browser", x: pad + Math.round(innerW * 0.36), y: pad + 18, width: Math.round(innerW * 0.54), height: Math.round(innerH * 0.66) },
      { id: "w3", label: "Terminal", x: pad + Math.round(innerW * 0.16), y: pad + Math.round(innerH * 0.36), width: Math.round(innerW * 0.44), height: Math.round(innerH * 0.56) },
      { id: "w4", label: "Notes", x: pad + Math.round(innerW * 0.56), y: pad + Math.round(innerH * 0.44), width: Math.round(innerW * 0.38), height: Math.round(innerH * 0.5) },
    ];
  }

  if (mode === "columns") {
    const leftW = Math.round((innerW - gap) * 0.52);
    const rightW = innerW - gap - leftW;
    const stackH = Math.round((innerH - gap * 2) / 3);
    const rx = pad + leftW + gap;
    return [
      { id: "w1", label: "Editor", x: pad, y: pad, width: leftW, height: innerH, focused: true },
      { id: "w2", label: "Browser", x: rx, y: pad, width: rightW, height: stackH },
      { id: "w3", label: "Terminal", x: rx, y: pad + stackH + gap, width: rightW, height: stackH },
      { id: "w4", label: "Notes", x: rx, y: pad + (stackH + gap) * 2, width: rightW, height: innerH - (stackH + gap) * 2 },
    ];
  }

  // Sliding Tiles: Column 1 (adjustable width, focused), Column 2 (two stacked windows), Column 3 (peeking at right edge)
  const preset = SLIDING_WIDTH_PRESETS[Math.abs(widthPresetIndex) % SLIDING_WIDTH_PRESETS.length]!;
  const col1W = Math.round(innerW * preset);
  const col2W = Math.round(innerW * 0.34);
  const col3W = Math.round(innerW * 0.32);
  const halfH = Math.round((innerH - gap) / 2);
  const col2X = pad + col1W + gap;
  const col3X = col2X + col2W + gap;

  return [
    { id: "w1", label: `Editor · ${Math.round(preset * 100)}%`, x: pad, y: pad, width: col1W, height: innerH, focused: true },
    { id: "w2", label: "Browser", x: col2X, y: pad, width: col2W, height: halfH, stacked: true },
    { id: "w3", label: "Terminal", x: col2X, y: pad + halfH + gap, width: col2W, height: innerH - halfH - gap, stacked: true },
    { id: "w4", label: "Notes", x: col3X, y: pad, width: col3W, height: innerH },
  ];
}

export const QUESTS: readonly Quest[] = [
  { id: "visit-welcome", title: "Tour Smoothium Layers", detail: "Open the Welcome & Live Tour chapter", xp: 20, chapter: "welcome" },
  { id: "visit-layouts", title: "Study Layout Engines", detail: "Explore Floating, Columns & Sliding Tiles", xp: 25, chapter: "layouts" },
  { id: "try-layout-demo", title: "Morph the Mini-Desktop", detail: "Switch modes or cycle widths in the interactive Layout preview", xp: 40, chapter: "layouts" },
  { id: "visit-docks", title: "Inspect Stacked Docks", detail: "Explore the 4-layer Stacked Dock architecture", xp: 25, chapter: "docks" },
  { id: "try-dock-sandbox", title: "Command the 4-Layer Sandbox", detail: "Toggle Show Desktop, On-Top Docks, or Opacity in the Dock sandbox", xp: 40, chapter: "docks" },
  { id: "visit-overview", title: "Meet AltScape & Keystroke", detail: "Explore Overview layouts & Keystroke prefixes", xp: 25, chapter: "overview" },
  { id: "visit-shortcuts", title: "Enter the Keystroke Dojo", detail: "Open Shortcuts & Key Lab", xp: 25, chapter: "shortcuts" },
  { id: "visit-plugins", title: "Inspect Composable Plugins", detail: "View live Smoothium plugin slots & status", xp: 25, chapter: "plugins" },
  { id: "shuffle-tip", title: "Discover a Pro Tip", detail: "Shuffle the Tip of the Moment", xp: 20, chapter: "welcome" },
  { id: "run-search", title: "Speed Search the Guide", detail: "Search Smoothium Help for any feature or key", xp: 30, chapter: "shortcuts" },
  { id: "dojo-first-clear", title: "First Dojo Chord", detail: "Complete a live shortcut challenge in Keystroke Dojo", xp: 50, chapter: "shortcuts" },
  { id: "dojo-streak-3", title: "Flow State Streak", detail: "Reach a 3-chord streak in Keystroke Dojo", xp: 75, chapter: "shortcuts" },
];

const RANKS: readonly { title: string; level: number; floor: number }[] = [
  { title: "Curious Wanderer", level: 1, floor: 0 },
  { title: "Glass Navigator", level: 2, floor: 75 },
  { title: "Tile Architect", level: 3, floor: 175 },
  { title: "Dock Captain", level: 4, floor: 300 },
  { title: "Smoothium Master", level: 5, floor: 450 },
];

export function explorerRank(xp: number): ExplorerRankInfo {
  const safeXp = Math.max(0, Math.floor(xp));
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) {
    if (safeXp >= RANKS[i]!.floor) idx = i;
  }
  const current = RANKS[idx]!;
  const next = RANKS[idx + 1] ?? null;
  const progress = next
    ? Math.max(0, Math.min(1, (safeXp - current.floor) / (next.floor - current.floor)))
    : 1;
  return {
    title: current.title,
    level: current.level,
    xp: safeXp,
    currentFloor: current.floor,
    nextThreshold: next ? next.floor : null,
    progress,
  };
}

export const KEY_CHALLENGES: readonly KeyChallenge[] = [
  {
    id: "dojo-layout-cycle",
    title: "Cycle Workspace Layout",
    prompt: "Switch between Floating, Columns, and Sliding Tiles",
    keys: ["Super", "Shift", "L"],
    modifiers: ["logo", "shift"],
    acceptedKeys: ["l", "L"],
    xp: 25,
    chapter: "layouts",
  },
  {
    id: "dojo-column-width",
    title: "Cycle Sliding Width",
    prompt: "Cycle the active Sliding Tiles column width preset",
    keys: ["Super", "R"],
    modifiers: ["logo"],
    acceptedKeys: ["r", "R"],
    xp: 25,
    chapter: "layouts",
  },
  {
    id: "dojo-stack",
    title: "Stack Into Column",
    prompt: "Consume the focused window into the adjacent column",
    keys: ["Super", "["],
    modifiers: ["logo"],
    acceptedKeys: ["bracketleft", "["],
    xp: 25,
    chapter: "layouts",
  },
  {
    id: "dojo-unstack",
    title: "Unstack Window",
    prompt: "Expel a stacked window into its own Sliding column",
    keys: ["Super", "]"],
    modifiers: ["logo"],
    acceptedKeys: ["bracketright", "]"],
    xp: 25,
    chapter: "layouts",
  },
  {
    id: "dojo-show-desktop",
    title: "Show Desktop (Per Monitor)",
    prompt: "Slide Workspace Layer 2 away to reveal Desktop Docks",
    keys: ["Super", "D"],
    modifiers: ["logo"],
    acceptedKeys: ["d", "D"],
    xp: 25,
    chapter: "docks",
  },
  {
    id: "dojo-ontop-toggle",
    title: "Toggle On-Top Docks",
    prompt: "Hide or summon Layer 3 floating scratchpads",
    keys: ["Super", "`"],
    modifiers: ["logo"],
    acceptedKeys: ["grave", "`", "asciitilde", "~"],
    xp: 25,
    chapter: "docks",
  },
  {
    id: "dojo-dock-ontop",
    title: "Dock Window On-Top",
    prompt: "Pin the focused window to Layer 3 On-Top Dock",
    keys: ["Super", "P"],
    modifiers: ["logo"],
    acceptedKeys: ["p", "P"],
    xp: 25,
    chapter: "docks",
  },
  {
    id: "dojo-dock-desktop",
    title: "Dock Window to Desktop",
    prompt: "Pin the focused window to Layer 1 Desktop Dock",
    keys: ["Super", "Shift", "P"],
    modifiers: ["logo", "shift"],
    acceptedKeys: ["p", "P"],
    xp: 25,
    chapter: "docks",
  },
  {
    id: "dojo-keystroke",
    title: "Launch Keystroke",
    prompt: "Summon the Keystroke command palette and app launcher",
    keys: ["Super", "Space"],
    modifiers: ["logo"],
    acceptedKeys: ["space", "Space", " "],
    xp: 25,
    chapter: "overview",
  },
  {
    id: "dojo-clipboard",
    title: "Open Clipboard History",
    prompt: "Open visual text & image clipboard history",
    keys: ["Super", "Shift", "V"],
    modifiers: ["logo", "shift"],
    acceptedKeys: ["v", "V"],
    xp: 25,
    chapter: "plugins",
  },
  {
    id: "dojo-quick-settings",
    title: "Toggle Quick Settings",
    prompt: "Open multi-NIC Wi-Fi, Bluetooth, Sound, and Power controls",
    keys: ["Super", "S"],
    modifiers: ["logo"],
    acceptedKeys: ["s", "S"],
    xp: 25,
    chapter: "plugins",
  },
  {
    id: "dojo-workspace-next",
    title: "Next Workspace",
    prompt: "Slide right to the next dynamic workspace",
    keys: ["Super", "PageDown"],
    modifiers: ["logo"],
    acceptedKeys: ["Page_Down", "PageDown", "Next"],
    xp: 25,
    chapter: "welcome",
  },
];

function normalizeModifier(mod: string): "logo" | "shift" | "control" | "alt" | null {
  const low = mod.toLowerCase();
  if (low === "logo" || low === "super" || low === "meta" || low === "mod4") return "logo";
  if (low === "shift") return "shift";
  if (low === "control" || low === "ctrl") return "control";
  if (low === "alt" || low === "mod1") return "alt";
  return null;
}

/**
 * Safely matches a Smoothium StageKeyEvent against a Keystroke Dojo challenge.
 * Requires a non-repeat key press with the exact expected modifier set and keysym.
 */
export function matchKeyChallenge(event: KeyInputLike, challenge: KeyChallenge): boolean {
  if (!event.pressed || event.repeat) return false;
  const pressedMods = new Set<string>();
  for (const raw of event.modifiers) {
    const norm = normalizeModifier(raw);
    if (norm) pressedMods.add(norm);
  }
  const requiredMods = new Set<string>(challenge.modifiers);
  if (pressedMods.size !== requiredMods.size) return false;
  for (const mod of requiredMods) {
    if (!pressedMods.has(mod)) return false;
  }
  const keyLow = event.key.toLowerCase();
  return challenge.acceptedKeys.some((candidate) => candidate.toLowerCase() === keyLow);
}

export function defaultProgress(): HelpProgress {
  return {
    completedQuests: [],
    completedChallenges: [],
    bonusXp: 0,
    bestStreak: 0,
  };
}

export function calculateTotalXp(progress: HelpProgress): number {
  const questXp = progress.completedQuests.reduce((sum, id) => {
    const q = QUESTS.find((item) => item.id === id);
    return sum + (q ? q.xp : 0);
  }, 0);
  return questXp + Math.max(0, Math.floor(progress.bonusXp));
}

export function completeQuest(progress: HelpProgress, questId: QuestId): HelpProgress {
  if (progress.completedQuests.includes(questId)) return progress;
  if (!QUESTS.some((q) => q.id === questId)) return progress;
  return {
    ...progress,
    completedQuests: [...progress.completedQuests, questId],
  };
}

export function recordDojoSuccess(
  progress: HelpProgress,
  challengeId: string,
  newStreak: number,
): HelpProgress {
  const challenge = KEY_CHALLENGES.find((c) => c.id === challengeId);
  if (!challenge) return progress;
  const alreadyDone = progress.completedChallenges.includes(challengeId);
  let next: HelpProgress = {
    completedQuests: progress.completedQuests,
    completedChallenges: alreadyDone
      ? progress.completedChallenges
      : [...progress.completedChallenges, challengeId],
    bonusXp: progress.bonusXp + (alreadyDone ? 10 : challenge.xp),
    bestStreak: Math.max(progress.bestStreak, newStreak),
  };
  next = completeQuest(next, "dojo-first-clear");
  if (newStreak >= 3) {
    next = completeQuest(next, "dojo-streak-3");
  }
  return next;
}

export function chapterById(id: string | undefined): Chapter {
  return CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0]!;
}

export function nextTipIndex(current: number, total: number = TIPS.length): number {
  if (total <= 1) return 0;
  return (Math.max(0, current) + 1) % total;
}

function scoreText(query: string, primary: string, secondary: string, extra: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return -1;
  const p = primary.toLowerCase();
  const s = secondary.toLowerCase();
  const e = extra.toLowerCase();
  const haystack = `${p} ${s} ${e}`;

  let score = 0;
  if (p === q) score += 220;
  else if (p.startsWith(q)) score += 160;
  else if (p.includes(q)) score += 120;
  else if (s.includes(q)) score += 80;
  else if (e.includes(q)) score += 60;

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    let matched = 0;
    for (const tok of tokens) {
      if (p.includes(tok)) {
        matched++;
        score += 45;
      } else if (s.includes(tok)) {
        matched++;
        score += 25;
      } else if (e.includes(tok)) {
        matched++;
        score += 18;
      }
    }
    if (matched < tokens.length) {
      if (score === 0) return -1;
      score = Math.round(score * (matched / tokens.length));
    } else {
      score += 40;
    }
  }

  if (score > 0) return score;

  // Lightweight subsequence fuzzy fallback on primary + extra
  let qi = 0;
  let consecutive = 0;
  for (let i = 0; i < haystack.length && qi < q.length; i++) {
    if (haystack[i] === q[qi]) {
      qi++;
      consecutive++;
      score += 4 + consecutive * 2;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : -1;
}

export interface ParsedPluginDoc {
  summary: string;
  highlights: string[];
  shortcuts: Array<{ key: string; action: string }>;
  settings: Array<{ key: string; defaultVal: string; description: string }>;
}

function cleanMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse a plugin's README.md into structured documentation sections so Smoothium Help
 * pulls plugin documentation dynamically from one centralized source of truth.
 */
export function parsePluginReadme(markdown: string): ParsedPluginDoc {
  const lines = markdown.split(/\r?\n/);
  let section = "intro";
  const introPara: string[] = [];
  let introDone = false;
  const highlights: string[] = [];
  const shortcuts: Array<{ key: string; action: string }> = [];
  const settings: Array<{ key: string; defaultVal: string; description: string }> = [];

  for (const raw of lines) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      if (heading[1] === "#") {
        section = "intro";
        continue;
      }
      if (introPara.length) introDone = true;
      const h = heading[2]!.toLowerCase();
      if (h.includes("shortcut") || h.includes("control")) section = "shortcuts";
      else if (h.includes("setting")) section = "settings";
      else if (h.includes("feature") || h.includes("what it") || h.includes("overview")) section = "features";
      else section = "other";
      continue;
    }

    if (section === "intro" && !introDone) {
      if (!line) {
        if (introPara.length) introDone = true;
      } else if (!line.startsWith("|") && !line.startsWith("```") && !line.startsWith("-")) {
        introPara.push(line);
      }
      continue;
    }

    if (section === "features" && (line.startsWith("- ") || line.startsWith("* "))) {
      const cleaned = cleanMarkdown(line.slice(2));
      if (cleaned && highlights.length < 8) highlights.push(cleaned);
      continue;
    }

    if ((section === "shortcuts" || section === "settings") && line.startsWith("|") && line.endsWith("|")) {
      const cells = line.slice(1, -1).split("|").map((c) => cleanMarkdown(c));
      if (!cells.length || cells.every((c) => /^[-:\s]+$/.test(c))) continue;
      const firstLow = (cells[0] ?? "").toLowerCase();
      if (firstLow === "key" || firstLow === "where" || firstLow === "shortcut") continue;
      if (section === "shortcuts" && cells.length >= 2) {
        shortcuts.push({ key: cells[0]!, action: cells[1]! });
      } else if (section === "settings" && cells.length >= 4) {
        // Supports both `Key | Type | Default | Description` and `Key | Type | Default | Range | Description`
        const defaultVal = cells[2] ?? "";
        const description = cells[cells.length - 1] ?? "";
        settings.push({ key: cells[0]!, defaultVal, description });
      }
    }
  }

  return {
    summary: cleanMarkdown(introPara.join(" ")),
    highlights,
    shortcuts,
    settings,
  };
}

/**
 * Smart fuzzy search across chapters, shortcuts, plugins (including dynamically loaded ones),
 * tips, and Keystroke Dojo challenges.
 */
export function searchGuide(
  query: string,
  extraPlugins?: readonly { id: string; name: string; description?: string; highlights?: readonly string[] }[],
): SearchResult[] {
  const q = query.trim();
  if (!q) return [];
  const results: SearchResult[] = [];

  for (const ch of CHAPTERS) {
    const extra = ch.highlights.map((h) => `${h.title} ${h.detail} ${(h.keys ?? []).join("+")}`).join(" ");
    const score = scoreText(q, ch.title, `${ch.tagline} ${ch.summary}`, `${ch.id} ${ch.shortTitle} ${extra}`);
    if (score > 0) {
      results.push({
        id: `chapter:${ch.id}`,
        kind: "chapter",
        title: ch.title,
        subtitle: ch.tagline,
        chapter: ch.id,
        score: score + 18,
      });
    }
  }

  const qLow = q.toLowerCase();
  for (const sc of SHORTCUTS) {
    const chord = sc.keys.join("+");
    const exactChord = chord.toLowerCase() === qLow || sc.keys.join(" ").toLowerCase() === qLow;
    const score = scoreText(q, sc.label, sc.detail, `${sc.category} ${chord} ${sc.keys.join(" ")}`);
    if (score > 0) {
      results.push({
        id: `shortcut:${sc.id}`,
        kind: "shortcut",
        title: sc.label,
        subtitle: `${sc.category} · ${sc.detail}`,
        chapter: sc.chapter,
        keys: sc.keys,
        challengeId: sc.challengeId,
        score: score + (exactChord ? 180 : 0) + (sc.essential ? 14 : 6),
      });
    }
  }

  for (const ch of KEY_CHALLENGES) {
    const chord = ch.keys.join("+");
    const score = scoreText(q, `Dojo: ${ch.title}`, ch.prompt, `dojo key lab practice ${chord}`);
    if (score > 0) {
      results.push({
        id: `challenge:${ch.id}`,
        kind: "challenge",
        title: `Practice · ${ch.title}`,
        subtitle: ch.prompt,
        chapter: "shortcuts",
        keys: ch.keys,
        challengeId: ch.id,
        score: score + 4,
      });
    }
  }

  const seenPluginIds = new Set<string>();
  if (extraPlugins && extraPlugins.length > 0) {
    for (const pl of extraPlugins) {
      seenPluginIds.add(pl.id);
      const fallback = PLUGIN_FEATURES.find((f) => f.id === pl.id);
      const summary = pl.description || fallback?.summary || "Smoothium plugin";
      const extra = `${pl.id} ${(pl.highlights ?? fallback?.highlights ?? []).join(" ")} ${(fallback?.shortcut ?? []).join("+")}`;
      const score = scoreText(q, pl.name, summary, extra);
      if (score > 0) {
        results.push({
          id: `plugin:${pl.id}`,
          kind: "plugin",
          title: pl.name,
          subtitle: summary,
          chapter: "plugins",
          keys: fallback?.shortcut,
          score: score + 8,
        });
      }
    }
  }

  for (const pl of PLUGIN_FEATURES) {
    if (seenPluginIds.has(pl.id)) continue;
    const extra = `${pl.id} ${pl.highlights.join(" ")} ${(pl.shortcut ?? []).join("+")}`;
    const score = scoreText(q, pl.name, pl.summary, extra);
    if (score > 0) {
      results.push({
        id: `plugin:${pl.id}`,
        kind: "plugin",
        title: pl.name,
        subtitle: pl.summary,
        chapter: "plugins",
        keys: pl.shortcut,
        score: score + 8,
      });
    }
  }

  for (const tip of TIPS) {
    const score = scoreText(q, tip.title, tip.body, (tip.keys ?? []).join("+"));
    if (score > 0) {
      results.push({
        id: `tip:${tip.id}`,
        kind: "tip",
        title: tip.title,
        subtitle: tip.body,
        chapter: tip.chapter,
        keys: tip.keys,
        score,
      });
    }
  }

  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return results.slice(0, 18);
}
