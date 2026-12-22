interface Node {
  id: number;
  type: string;
  info?: {
    props?: Record<string, unknown>;
    params?: { Props?: { channelVolumes?: number[]; mute?: boolean }[] };
  };
}

function defaultId(inspect: string): number | null {
  const match = inspect.match(/^id\s+(\d+),/);
  return match ? Number(match[1]) : null;
}

function readLevel(node: Node): { volume?: number; muted: boolean } {
  const level = node.info?.params?.Props?.[0];
  // PipeWire reports linear channel gains; wpctl's slider uses the cube root.
  const volume = level?.channelVolumes?.length ? Math.cbrt(Math.max(...level.channelVolumes)) : undefined;
  return { volume, muted: !!level?.mute };
}

/**
 * Parse PipeWire nodes for the Sound sheet and preference reconciliation.
 *
 * WirePlumber 0.5+ wraps Bluetooth hardware endpoints (`Audio/Sink/Internal`,
 * `Audio/Source/Internal`) behind smart loopback device nodes (`Audio/Sink`,
 * `Audio/Source`) that carry `node.driver-id` pointing at the internal node.
 * `wpctl set-default` only accepts the `Audio/Sink` / `Audio/Source` device node
 * (and rejects `Audio/*\/Internal`), while the real hardware volume/mute in
 * `pw-dump` live on the referenced internal driver node. We therefore list the
 * selectable device nodes and pull their volume/mute from their internal driver
 * when present.
 */
export function audioNodes(graph: Node[], sink: string, source: string) {
  const sinkDefault = defaultId(sink);
  const sourceDefault = defaultId(source);

  const internalLevels = new Map<number, { volume?: number; muted: boolean }>();
  for (const node of graph) {
    const props = node.info?.props;
    if (!props || node.type !== "PipeWire:Interface:Node") continue;
    const media = props["media.class"];
    if (media === "Audio/Sink/Internal" || media === "Audio/Source/Internal") {
      internalLevels.set(node.id, readLevel(node));
    }
  }

  return graph.flatMap((node) => {
    const props = node.info?.props;
    if (node.type !== "PipeWire:Interface:Node" || !props) return [];
    const media = props["media.class"];
    const kind =
      media === "Audio/Sink"
        ? ("Output" as const)
        : media === "Audio/Source"
          ? ("Input" as const)
          : media === "Stream/Output/Audio"
            ? ("Applications" as const)
            : null;
    if (!kind) return [];
    const name = String(
      props["node.description"] || props["media.name"] || props["application.name"] || props["node.name"] || kind,
    );
    const nodeName = String(props["node.name"] || name);
    const active =
      kind === "Output" ? sinkDefault === node.id : kind === "Input" ? sourceDefault === node.id : false;
    const driverId = Number(props["node.driver-id"]);
    const internal = Number.isFinite(driverId) && driverId > 0 ? internalLevels.get(driverId) : undefined;
    const own = readLevel(node);
    const volume = internal?.volume ?? own.volume;
    const muted = internal ? internal.muted || own.muted : own.muted;
    return [
      {
        id: String(node.id),
        nodeName,
        name,
        kind,
        active,
        volume,
        muted,
        icon: props["application.icon-name"] ? String(props["application.icon-name"]) : undefined,
      },
    ];
  });
}
