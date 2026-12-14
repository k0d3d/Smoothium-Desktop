/** Audio input sources as the shell shows them, parsed from `wpctl status`. */
export interface MicrophoneInfo {
  id: string;
  name: string;
  muted: boolean;
  default: boolean;
}

/** The Audio section's sources, the default one first. */
export function parseMicrophones(status: string): MicrophoneInfo[] {
  const found: MicrophoneInfo[] = [];
  let audio = false, sources = false;
  for (const line of status.split("\n")) {
    if (/^\s*Audio\s*$/.test(line)) {
      audio = true;
      continue;
    }
    if (audio && /Sources:\s*$/.test(line)) {
      sources = true;
      continue;
    }
    if (sources && /(Sinks|Filters|Streams):\s*$/.test(line)) break;
    if (!sources) continue;
    const match = line.match(/^[\s│├└─]*(\*)?\s*(\d+)\.\s+(.+?)(?:\s+\[vol:.*)?$/);
    if (!match) continue;
    found.push({
      id: match[2],
      name: match[3].replace(/\s+\[vol:.*$/, "").trim(),
      muted: /MUTED/.test(line),
      default: !!match[1],
    });
  }
  return found.sort((a, b) => Number(b.default) - Number(a.default));
}
