# Keystroke

Built-in **Raycast / Vicinae-inspired** composable command palette and application launcher for Smoothium. Replaces the built-in app grid through the composable `launcher` plugin slot — disabling Keystroke restores the built-in app grid with zero shell edits.

## Opening Keystroke

- **`Super+Space`** or **`Super+A`** toggles Keystroke on the active monitor.
- Clicking **Show Apps** on the dock or inside Altscape also opens Keystroke.

## Capabilities

- **Smart Fuzzy Search & Frecency:** Searches installed `.desktop` apps, running windows across workspaces, and built-in commands with acronym matching (`ds` → *Desktop Settings*), natural verb stripping (`launch brave`, `close slack`), and frecency ranking persisted to `~/.local/state/smoothium/keystroke-usage.json`.
- **Inline Calculator, Unit & Base Converter:** Safe recursive-descent evaluator (no `eval`) for math (`2^10`, `sqrt(144)`, `15% of 240`, `200 + 15%`), units (`100 km to mi`, `72 f to c`, `2.5 gb in mb`), and number bases (`255 to hex`, `0xff`, `42 to bin`).
- **Color Inspector:** Type `#E5A50A`, `rgb(229, 165, 10)`, or `hsl(42, 92%, 47%)` for a live colour swatch with one-key copying in HEX, RGB, or HSL.
- **Built-in Modes & Prefixes:**
  - `:query` — **Emoji & Symbol Picker** (120+ searchable emojis and keyboard symbols)
  - `f query`, `~/path`, `/path` — **Fast File Search & Directory Browser** (`Tab` drills into folders)
  - `cb query` — **Clipboard History** filter
  - `sn query` — **Snippets & Dynamic Templates** (`{date}`, `{time}`, `{iso}`, `{uuid}`, plus custom entries in `~/.config/smoothium/keystroke-snippets.json`)
  - `> command` — **Run Shell Command** (`Enter` runs and notifies output; `Ctrl+Enter` runs in terminal)
  - `gh `, `yt `, `g `, `ddg `, `wiki `, `npm `, `mdn `, `r `, `? ` — **Web Quicklinks**
  - `learn` or `guide` — **Interactive In-Palette Guide** (press `Enter` on any example to try it live)
- **System, Media, Layout, Dock & Help Commands:** Control MPRIS playback, volume/mic mute, power profiles, per-monitor layout modes (`Floating`, `Columns`, `Sliding Tiles`), column widths & stacking, **Show Desktop**, **On-Top / Desktop Docking**, single-window & screen screenshots, **Smoothium Help** (`openHelp` / `Super+F1` / `Super+/`), settings, displays, lock screen, and confirmation-guarded power actions.
- **Context Action Panel (`Ctrl+K` / `Alt+Enter`):** Inspect item-specific secondary actions (focus vs. launch, close window, `.desktop` app actions like New Window / Private Window, copy desktop ID, open containing folder, alternate color/base formats).
- **Direct Paste (`Ctrl+Enter`):** Copies answers, emojis, snippets, or clipboard entries and pastes them straight into the previously focused window via `ydotool` (`Ctrl+V` for GUI apps, `Ctrl+Shift+V` for terminals).

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Super+Space` / `Super+A` | Toggle Keystroke |
| `↑` / `↓` or `Ctrl+P` / `Ctrl+N` | Move selection |
| `PageUp` / `PageDown` / `Home` / `End` | Jump through results |
| `Enter` | Execute primary action (launch, focus, copy, open) |
| `Ctrl+Enter` | Secondary action (copy & paste, copy path, run in terminal) |
| `Ctrl+K` / `Alt+Enter` | Toggle Context Action Panel |
| `Tab` | Drill into folder / open extension / open Action Panel |
| `Ctrl+U` / `Ctrl+W` | Clear query / delete word |
| `BackSpace` | Delete character (or exit sub-mode when query is empty) |
| `Esc` | Cancel confirmation → close Action Panel → clear query → exit sub-mode → close |

## Settings (`Desktop Settings → Plugins → Keystroke`)

| Setting | Default | Description |
| --- | --- | --- |
| `show-windows` | `true` | Include running windows in root search |
| `show-calculator` | `true` | Inline calculator, unit & color converter |
| `show-files` | `true` | Enable file search (`f ` / `~/` / `/`) |
| `show-system-commands` | `true` | Include system, media & workspace actions |
| `show-web-fallback` | `true` | Show web quicklinks and fallback web search |
| `search-engine` | `"google"` | Default web search engine (`google`, `duckduckgo`, `kagi`, `perplexity`, `brave`) |
| `paste-on-ctrl-enter` | `true` | Paste into previous window on `Ctrl+Enter` |
| `backdrop-scrim` | `true` | Dim background behind the launcher |
| `max-results` | `40` | Maximum search results (`12`–`100`) |

## Architecture

- Pure search, parser, calculator, converter, color, emoji, and frecency logic: [`desktop/policy/keystroke.ts`](../../policy/keystroke.ts)
- Unit tests: [`desktop/policy/keystroke.test.mjs`](../../policy/keystroke.test.mjs)
- Plugin manifest & UI: [`plugin.json`](plugin.json), [`index.tsx`](index.tsx), [`backend.ts`](backend.ts)
