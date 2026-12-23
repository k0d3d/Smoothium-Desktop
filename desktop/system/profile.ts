// Bridges the native settings sheet to the profile tool. The schema, defaults
// and validation stay in scripts/desktop-config so the CLI and the sheet cannot
// disagree about what a valid profile is.
import { execFile, spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { Schema } from "../policy/settingsForm.js";

const exec = promisify(execFile);
const root = resolve(process.env.SMOOTHIUM_ROOT || process.cwd());
export const editor = resolve(process.env.DESKTOP_EDITOR || join(root, "scripts/desktop-config"));
export const pluginCli = join(root, "sdk/bin/smoothium.mjs");

export async function readSchema(): Promise<Schema> {
  const {stdout} = await exec("/usr/bin/python3", [editor, "schema"], {maxBuffer: 4 * 1024 * 1024});
  return JSON.parse(stdout) as Schema;
}

export async function applyProfile(profile: unknown): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn("/usr/bin/python3", [editor, "apply"], {stdio: ["pipe", "ignore", "pipe"]});
    let error = "";
    child.stderr.on("data", chunk => { error += String(chunk); });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(Error(error || `exit ${code}`)));
    child.stdin.end(JSON.stringify(profile));
  });
}

export async function resetProfile(): Promise<void> {
  await exec("/usr/bin/python3", [editor, "reset"]);
}

export interface PluginRow {
  id: string; name: string; version: string; api: number; enabled: boolean; active: boolean;
  system: boolean; reason: string; error?: string; native: boolean; showInPanel?: boolean;
  description?: string; docPath?: string;
  contributes: string[]; permissions: string[]; requires?: string[];
  bound?: string[]; unbound?: string[];
  values: Record<string, string | number | boolean>;
  settings: Record<string, {label: string; type: string; default: string | number | boolean;
                            min?: number; max?: number; choices?: string[]}>;
  shortcuts: Record<string, [string, string]>;
}

export async function pluginList(): Promise<PluginRow[]> {
  const {stdout} = await exec(process.execPath, [pluginCli, "plugin", "list", "--json"],
    {maxBuffer: 8 * 1024 * 1024});
  return JSON.parse(stdout) as PluginRow[];
}

export async function pluginCommand(...args: string[]): Promise<string> {
  const {stdout, stderr} = await exec(process.execPath, [pluginCli, "plugin", ...args],
    {maxBuffer: 4 * 1024 * 1024});
  return stdout || stderr;
}
