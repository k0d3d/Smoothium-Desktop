import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { copyToClipboard, launch } from "smoothium";
import {
  DEFAULT_SNIPPETS,
  recordUsage,
  type SnippetEntry,
  type UsageMap,
} from "../../policy/keystroke.js";
import { session } from "../../settings.js";

const exec = promisify(execFile);

const stateDir = join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "smoothium");
const configDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "smoothium");
const usageFile = join(stateDir, "keystroke-usage.json");
const snippetsFile = join(configDir, "keystroke-snippets.json");

export interface FileHit {
  path: string;
  name: string;
  dir: string;
  isDir: boolean;
}

let cachedUsage: UsageMap | null = null;

export function loadUsage(): UsageMap {
  if (cachedUsage) return cachedUsage;
  try {
    const raw = JSON.parse(readFileSync(usageFile, "utf8"));
    if (raw && typeof raw === "object") {
      cachedUsage = raw as UsageMap;
      return cachedUsage;
    }
  } catch {
    // First launch or missing state file.
  }
  cachedUsage = {};
  return cachedUsage;
}

export function saveUsageHit(id: string): UsageMap {
  const next = recordUsage(loadUsage(), id);
  cachedUsage = next;
  try {
    mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    const tmp = `${usageFile}.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
    renameSync(tmp, usageFile);
  } catch {
    // Non-fatal persistence failure.
  }
  return next;
}

export function loadSnippets(): SnippetEntry[] {
  const custom: SnippetEntry[] = [];
  try {
    if (existsSync(snippetsFile)) {
      const parsed = JSON.parse(readFileSync(snippetsFile, "utf8"));
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item.name === "string" && typeof item.content === "string") {
            custom.push({
              id: typeof item.id === "string" ? item.id : `user:${item.name}`,
              name: item.name,
              keyword: typeof item.keyword === "string" ? item.keyword : "",
              content: item.content,
              description: typeof item.description === "string" ? item.description : undefined,
            });
          }
        }
      }
    }
  } catch {
    // Ignore malformed user snippets JSON.
  }
  return [...custom, ...DEFAULT_SNIPPETS];
}

function findWtypeBinary(): string | null {
  const candidates = [
    join(homedir(), ".local/bin/wtype"),
    "/usr/bin/wtype",
    "/usr/local/bin/wtype",
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

/**
 * Copy TEXT to the clipboard, close the launcher, and optionally paste directly
 * into the previously focused Wayland window via `wtype` (Ctrl+V).
 */
export function copyAndMaybePaste(text: string, paste: boolean, close: () => void): void {
  copyToClipboard(text);
  close();
  if (!paste) return;
  const wtype = findWtypeBinary();
  if (!wtype) return;
  setTimeout(() => {
    try {
      const child = spawn(wtype, ["-M", "ctrl", "-k", "v", "-m", "ctrl"], {
        stdio: "ignore",
        detached: true,
      });
      child.on("error", () => {});
      child.unref();
    } catch {
      // Ignore missing virtual-keyboard support.
    }
  }, 95);
}

/** Open a file, directory, or URL using xdg-open. */
export function openExternal(target: string): void {
  launch(["xdg-open", target]);
}

/** Open the parent directory of a file path in the default file manager. */
export function openParentFolder(filePath: string): void {
  openExternal(dirname(filePath));
}

/** Run a shell command in the background and return stdout/stderr summary. */
export async function runShellCommand(command: string): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await exec("/bin/sh", ["-lc", command], {
      cwd: homedir(),
      timeout: 8000,
      maxBuffer: 256 * 1024,
    });
    const combined = (stdout || stderr || "").trim();
    return { ok: true, output: combined || "Command finished with no output." };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const msg = (e.stderr || e.stdout || e.message || String(err)).trim();
    return { ok: false, output: msg.slice(0, 240) };
  }
}

/** Run a shell command interactively inside the user's configured terminal. */
export function runShellInTerminal(command: string): void {
  const term = (process.env.DESKTOP_TERMINAL || session.terminal || "foot").trim().split(/\s+/).filter(Boolean);
  const bin = term[0] || "foot";
  if (bin.includes("zellij")) {
    launch(["foot", "sh", "-lc", `${command}; echo; read -r -p "Press Enter to close…"`]);
  } else {
    launch([bin, "-e", "sh", "-lc", `${command}; echo; read -r -p "Press Enter to close…"`]);
  }
}

const IGNORED_DIRS = new Set([
  ".git",
  ".cache",
  ".npm",
  ".cargo",
  ".rustup",
  ".local",
  ".mozilla",
  ".config",
  "node_modules",
  "target",
  ".venv",
  "__pycache__",
  "dist",
  "build",
]);

function abbreviateHome(p: string): string {
  const home = homedir();
  return p === home ? "~" : p.startsWith(home + "/") ? "~" + p.slice(home.length) : p;
}

/**
 * Fast, cancellable file search.
 * - Direct path listing when query starts with `~/` or `/`
 * - Pruned `find` search under `$HOME` otherwise
 */
export function searchFilesAsync(
  rawQuery: string,
  onResult: (hits: FileHit[], searching: boolean) => void,
  limit = 35,
): () => void {
  let cancelled = false;
  const q = rawQuery.trim();
  const home = homedir();

  // Direct directory path browsing: `~/Projects/...` or `/etc/...`
  if (q.startsWith("~/") || q.startsWith("/")) {
    const expanded = q.startsWith("~/") ? join(home, q.slice(2)) : q;
    const isDirQuery = expanded.endsWith("/");
    const dir = isDirQuery ? expanded : dirname(expanded);
    const prefix = isDirQuery ? "" : basename(expanded).toLowerCase();
    try {
      const entries = readdirSync(dir, { withFileTypes: true });
      const hits: FileHit[] = [];
      for (const entry of entries) {
        if (!prefix.startsWith(".") && entry.name.startsWith(".")) continue;
        if (prefix && !entry.name.toLowerCase().includes(prefix)) continue;
        const full = join(dir, entry.name);
        hits.push({
          path: full,
          name: entry.name,
          dir: abbreviateHome(dir),
          isDir: entry.isDirectory(),
        });
        if (hits.length >= limit) break;
      }
      hits.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
      onResult(hits, false);
    } catch {
      onResult([], false);
    }
    return () => {};
  }

  // Empty query in file mode: show top-level user directories & recent home entries
  if (!q) {
    try {
      const entries = readdirSync(home, { withFileTypes: true })
        .filter((e) => !e.name.startsWith("."))
        .map((e) => {
          const full = join(home, e.name);
          let mtime = 0;
          try {
            mtime = statSync(full).mtimeMs;
          } catch {
            // ignore
          }
          return { path: full, name: e.name, dir: "~", isDir: e.isDirectory(), mtime };
        })
        .sort((a, b) => Number(b.isDir) - Number(a.isDir) || b.mtime - a.mtime)
        .slice(0, limit)
        .map(({ path, name, dir, isDir }) => ({ path, name, dir, isDir }));
      onResult(entries, false);
    } catch {
      onResult([], false);
    }
    return () => {};
  }

  // Fuzzy filename search across $HOME with aggressive pruning so it stays instant.
  onResult([], true);
  const pruneArgs: string[] = [];
  for (const name of IGNORED_DIRS) {
    if (pruneArgs.length) pruneArgs.push("-o");
    pruneArgs.push("-name", name);
  }
  const args = [
    home,
    "-maxdepth",
    "5",
    "(",
    ...pruneArgs,
    ")",
    "-prune",
    "-o",
    "-iname",
    `*${q.replace(/[*?[\]]/g, "")}*`,
    "-print",
  ];

  const child = spawn("/usr/bin/find", args, { stdio: ["ignore", "pipe", "ignore"] });
  let buffer = "";
  const hits: FileHit[] = [];

  function flush(done: boolean) {
    if (cancelled) return;
    onResult([...hits], !done);
  }

  child.stdout.on("data", (chunk: Buffer) => {
    if (cancelled) return;
    buffer += chunk.toString("utf8");
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    let added = false;
    for (const line of lines) {
      if (!line || line === home) continue;
      let isDir = false;
      try {
        isDir = statSync(line).isDirectory();
      } catch {
        continue;
      }
      hits.push({
        path: line,
        name: basename(line),
        dir: abbreviateHome(dirname(line)),
        isDir,
      });
      added = true;
      if (hits.length >= limit) {
        child.kill();
        break;
      }
    }
    if (added) flush(false);
  });

  child.on("close", () => {
    if (!cancelled) flush(true);
  });
  child.on("error", () => {
    if (!cancelled) flush(true);
  });

  return () => {
    cancelled = true;
    child.kill();
  };
}
