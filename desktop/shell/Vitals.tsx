import { readFile } from "node:fs/promises";
import { useEffect, useState } from "react";
import { Text } from "proscenium";
import { bar, panel } from "../settings.js";
import * as tokens from "../ui/tokens.js";

export function Vitals({width}:{width:number}) {
  const [label,setLabel] = useState("");
  useEffect(()=>{
    let previous: {idle:number; total:number} | undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function sample() {
      const parts = [];
      if (panel.memory) {
        const info = await readFile("/proc/meminfo","utf8").catch(()=>"");
        const total = Number(info.match(/^MemTotal:\s+(\d+)/m)?.[1]);
        const available = Number(info.match(/^MemAvailable:\s+(\d+)/m)?.[1]);
        if (total && available>=0) parts.push(`RAM ${Math.round(100*(1-available/total))}%`);
      }
      if (panel.cpu) {
        const info = await readFile("/proc/stat","utf8").catch(()=>"");
        const times = info.split("\n",1)[0].split(/\s+/).slice(1,9).map(Number);
        if (times.length===8) {
          const total = times.reduce((a,b)=>a+b,0);
          const idle = times[3]+times[4];
          if (previous && total>previous.total) {
            parts.push(`CPU ${Math.round(100*(1-(idle-previous.idle)/(total-previous.total)))}%`);
          }
          previous = {idle,total};
        }
      }
      if (stopped) return;
      setLabel(parts.join("  "));
      timer = setTimeout(sample,panel.refreshSeconds*1000);
    }
    void sample();
    return ()=>{stopped=true;clearTimeout(timer);};
  },[]);
  return <Text x={width-410} width={170} align="end" y={Math.round((bar-13)/2)}
    {...tokens.type.micro} font={tokens.type.mono} color={tokens.color.textSecondary}
    maxLines={1} interactive={false}>{label}</Text>;
}
