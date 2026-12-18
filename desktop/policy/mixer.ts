interface Node {
  id:number;
  type:string;
  info?:{
    props?:Record<string,string>;
    params?:{Props?:{channelVolumes?:number[];mute?:boolean}[]};
  };
}

export function audioNodes(graph:Node[],sink:string,source:string) {
  return graph.flatMap(node=>{
    const props=node.info?.props;
    const level=node.info?.params?.Props?.[0];
    if (node.type!=="PipeWire:Interface:Node" || !props) return [];
    const media=props["media.class"];
    const kind=media==="Audio/Sink" ? "Output" : media==="Audio/Source" ? "Input" :
      media==="Stream/Output/Audio" ? "Applications" : null;
    if (!kind) return [];
    const name=props["node.description"] || props["application.name"] || props["node.name"] || kind;
    const nodeName=props["node.name"] || name;
    const active=(kind==="Output" ? sink : kind==="Input" ? source : "").startsWith(`id ${node.id},`);
    // PipeWire reports linear channel gains; wpctl's slider uses the cube root.
    const volume=level?.channelVolumes?.length ? Math.cbrt(Math.max(...level.channelVolumes)) : undefined;
    return [{id:String(node.id),nodeName,name,kind,active,volume,muted:!!level?.mute,icon:props["application.icon-name"]}];
  });
}
