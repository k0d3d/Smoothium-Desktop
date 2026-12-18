interface Node {
  id:number;
  type:string;
  info?:{
    props?:Record<string,unknown>;
    params?:{Props?:{channelVolumes?:number[];mute?:boolean}[]};
  };
}

function isLoopback(props: Record<string,unknown>): boolean {
  return props["filter.smart"] === true || props["filter.smart"] === "true" ||
    props["bluez5.loopback"] === true || props["bluez5.loopback"] === "true" ||
    String(props["node.group"] ?? "").startsWith("loopback-");
}

function defaultId(inspect: string): number | null {
  const match = inspect.match(/^id\s+(\d+),/);
  return match ? Number(match[1]) : null;
}

/**
 * Parse PipeWire nodes for the Sound sheet and preference reconciliation.
 * Bluetooth endpoints are `Audio/Sink/Internal` / `Audio/Source/Internal`;
 * their plain Audio/Sink/Source counterparts are loopback filters used by
 * WirePlumber, not separate user-facing devices. A default on a loopback node
 * therefore marks the endpoint it drives as active.
 */
export function audioNodes(graph:Node[],sink:string,source:string) {
  const sinkDefault = defaultId(sink);
  const sourceDefault = defaultId(source);
  const loopbackTargets = new Map<number,number>();
  for (const node of graph) {
    const props = node.info?.props;
    if (!props || node.type!=="PipeWire:Interface:Node" || !isLoopback(props)) continue;
    const target = Number(props["node.driver-id"]);
    if (Number.isFinite(target) && target > 0) loopbackTargets.set(node.id, target);
  }
  const isActive = (kind: "Output"|"Input", id: number) => {
    const current = kind === "Output" ? sinkDefault : sourceDefault;
    return current !== null && (current === id || loopbackTargets.get(current) === id);
  };

  return graph.flatMap(node=>{
    const props=node.info?.props;
    const level=node.info?.params?.Props?.[0];
    if (node.type!=="PipeWire:Interface:Node" || !props) return [];
    const media=props["media.class"];
    const kind=media==="Audio/Sink" || media==="Audio/Sink/Internal" ? "Output" :
      media==="Audio/Source" || media==="Audio/Source/Internal" ? "Input" :
      media==="Stream/Output/Audio" ? "Applications" : null;
    if (!kind || (kind !== "Applications" && isLoopback(props))) return [];
    const name=String(props["node.description"] || props["media.name"] ||
      props["application.name"] || props["node.name"] || kind);
    const nodeName=String(props["node.name"] || name);
    const active=kind === "Applications" ? false : isActive(kind, node.id);
    // PipeWire reports linear channel gains; wpctl's slider uses the cube root.
    const volume=level?.channelVolumes?.length ? Math.cbrt(Math.max(...level.channelVolumes)) : undefined;
    return [{id:String(node.id),nodeName,name,kind,active,volume,muted:!!level?.mute,
      icon:props["application.icon-name"] ? String(props["application.icon-name"]) : undefined}];
  });
}
