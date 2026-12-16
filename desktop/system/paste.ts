import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { focus } from "smoothium";
import { pasteKeyArgs } from "../policy/clipboardHistory.js";

function findYdotoolBinary(): string | null {
  const candidates = [
    join(homedir(), ".local/bin/ydotool"),
    "/usr/bin/ydotool",
    "/usr/local/bin/ydotool",
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

/**
 * Re-focus TARGET (if provided) and inject Ctrl+V (or Ctrl+Shift+V for
 * terminal emulators) through Smoothium's trusted `ydotool` / `smoothium-input`
 * virtual keyboard helper once the shell surface has closed.
 */
export function triggerPaste(
  target?: { id?: number | null; appId?: string } | null,
  delayMs = 95,
): void {
  if (target?.id != null) {
    try {
      focus(target.id);
    } catch {
      // Ignore stale window IDs.
    }
  }
  const ydotool = findYdotoolBinary();
  if (!ydotool) return;
  const args = pasteKeyArgs(target?.appId);
  setTimeout(() => {
    try {
      const child = spawn(ydotool, args, {
        stdio: "ignore",
        detached: true,
      });
      child.on("error", () => {});
      child.unref();
    } catch {
      // Ignore virtual keyboard unavailability.
    }
  }, delayMs);
}
