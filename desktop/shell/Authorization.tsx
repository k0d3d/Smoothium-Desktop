import { useRef, useState, type ReactNode } from "react";
import { Rect, Screen, Text, useKeyboardGrab, useOutputs } from "proscenium";
import {
  cancelPolkitRequest, submitPolkitResponse, usePolkit, type PolkitPrompt,
} from "../system/polkit.js";
import { stroke } from "../policy/sessionPolicy.js";

function Dialog({prompt}: {prompt:PolkitPrompt}) {
  const outputs = useOutputs().filter(o=>o.enabled);
  const answer = useRef("");
  const [length,setLength] = useState(0);
  function submit() {
    if (!prompt.responseRequired || prompt.submitted) return;
    submitPolkitResponse(answer.current);
    answer.current = "";
    setLength(0);
  }
  useKeyboardGrab(event=>{
    const key = stroke(event);
    if (!key) return;
    if (key==="clear") return cancelPolkitRequest();
    if (prompt.submitted || !prompt.responseRequired) return;
    if (key==="submit") return submit();
    if (key==="erase") answer.current = Array.from(answer.current).slice(0,-1).join("");
    else if (answer.current.length<512) answer.current += key;
    setLength(Array.from(answer.current).length);
  });
  return outputs.map((o,i)=>{
    const w = Math.min(520,o.width-32);
    return <Screen key={o.name} output={o.name}>
      <Rect width={o.width} height={o.height} fill="#000000aa" onPointerDown={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()} />
      {i===0 && <Rect x={(o.width-w)/2} y={(o.height-330)/2} width={w} height={330} radius={22} fill="#272730">
        <Text x={22} y={18} width={w-44} maxLines={1} size={18} weight={700} color="white">Authenticate as {prompt.user}</Text>
        <Text x={22} y={54} width={w-44} maxLines={4} size={15} color="white">{prompt.message}</Text>
        <Text x={22} y={138} width={w-44} maxLines={1} size={13} color="#adcaff">{prompt.actionId}</Text>
        <Text x={22} y={167} width={w-44} maxLines={1} size={14} color="#f6c7bf">
          {prompt.error || prompt.info || (prompt.failedCount ? "Authentication failed" : "")}
        </Text>
        <Rect x={20} y={198} width={w-40} height={46} radius={12} fill="#181822">
          <Text x={14} y={12} width={w-68} maxLines={1} size={15} color="white">
            {length ? "•".repeat(Math.min(30,length)) : prompt.submitted ? "Checking…" : prompt.prompt}
          </Text>
        </Rect>
        <Rect x={20} y={266} width={110} height={40} radius={20} fill="#484853" onPointerDown={cancelPolkitRequest}>
          <Text width={110} y={10} size={14} align="center" color="white" interactive={false}>Cancel</Text>
        </Rect>
        <Rect x={w-160} y={266} width={140} height={40} radius={20} fill="#386bb0" onPointerDown={submit}>
          <Text width={140} y={10} size={14} align="center" color="white" interactive={false}>Authenticate</Text>
        </Rect>
      </Rect>}
    </Screen>;
  });
}

export function Authorization({children}:{children:(busy:boolean)=>ReactNode}) {
  const prompt = usePolkit();
  return <>{children(!!prompt)}{prompt && <Dialog key={prompt.cookie} prompt={prompt} />}</>;
}
