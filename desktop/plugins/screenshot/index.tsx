import { execFile } from "node:child_process";
import { unlinkSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { useEffect, useRef, useState } from "react";
import {
  copyData, copyToClipboard, encodePng, Image, Rect, Screen, screenshot, Text, useKeyboardGrab,
  type OutputInfo, type Rectangle, type Screenshot, type StageDragEvent,
} from "smoothium";
import { Icon } from "smoothium/ui";
import type { OverlayProps } from "../../shell/Plugins.js";

function crop(frame:Screenshot, output:OutputInfo, box:Rectangle): Screenshot {
  const px = (x:number) => Math.round(x * frame.width / output.width);
  const py = (y:number) => Math.round(y * frame.height / output.height);
  const left = px(box.x), top = py(box.y);
  const width = px(box.x + box.width) - left, height = py(box.y + box.height) - top;
  const pixels = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((top + row) * frame.width + left) * 4;
    pixels.set(frame.pixels.subarray(start, start + width * 4), row * width * 4);
  }
  return {width, height, pixels};
}

function recognize(png:Buffer, signal:AbortSignal, language:string) {
  return new Promise<string>((resolve,reject) => {
    const child = execFile("tesseract", ["stdin","stdout","-l",language,"--psm","6"],
      {timeout:20000, signal}, (error, text) => {
        if (error) reject(new Error("OCR failed. Check Tesseract and its language packs."));
        else if (!text.trim()) reject(new Error("No text found. Try a different region."));
        else resolve(text.trim());
      });
    child.stdin?.on("error", () => {}); // execFile reports early exits above.
    child.stdin?.end(png);
  });
}

async function copyImage(png:Buffer) {
  if (png.length > 64*1024*1024) throw new Error("Image exceeds the 64 MiB clipboard limit.");
  await copyData("image/png", png);
}

type Selection = Rectangle & {output:string; ready:boolean};
function Capture({outputs,target,blocked,Action,notify,tokens,settings,subscribe}:OverlayProps) {
  const {blur,border,color,elevation,glassFill,radius,space,type} = tokens;
  const [frames,setFrames] = useState<Map<string,Screenshot>>();
  const [frozenPaths,setFrozenPaths] = useState<Map<string,string>>();
  const frozenFilesRef = useRef<string[]>([]);
  const [box,select] = useState<Selection>();
  const [revision,resetDrag] = useState(0);
  const [status,setStatus] = useState("");
  const [pending,setPending] = useState(false);
  const job = useRef<AbortController | null>(null);
  function cleanupFrozen() {
    for (const file of frozenFilesRef.current) {
      try { unlinkSync(file); } catch {}
    }
    frozenFilesRef.current = [];
  }
  function close() {
    job.current?.abort();
    job.current = null;
    cleanupFrozen();
    setFrames(undefined);
    setFrozenPaths(undefined);
    select(undefined);
    setStatus("");
    setPending(false);
  }
  const topology = outputs.map(o => `${o.name}:${o.width}:${o.height}`).join(",");
  useEffect(() => {
    close();
    return () => { job.current?.abort(); job.current = null; };
  }, [blocked,topology]);

  useEffect(()=>subscribe(async key => {
    if (blocked || job.current || !target) return;
    // Capture the scene as presented, including open sheets and unsaved edits.
    const {signal} = job.current = new AbortController();
    try {
      if (key === "screen") {
        const png = await encodePng(await screenshot({output:target.name}));
        if (signal.aborted) return;
        await copyImage(png);
        close();
        notify({title:"Screen copied",body:target.name,transient:true},{always:true});
      } else {
        // Read pixels before drawing any selection chrome, including on secondary displays,
        // and write frozen stills so every output visually freezes at the exact moment of trigger.
        const stamp = Date.now();
        const shots = await Promise.all(outputs.map(async (o, idx) => {
          const frame = await screenshot({output:o.name});
          const png = await encodePng(frame);
          const file = join(tmpdir(), `smoothium-shot-${process.pid}-${stamp}-${idx}.png`);
          await writeFile(file, png, {mode:0o600});
          return {name: o.name, frame, file};
        }));
        if (signal.aborted) {
          for (const s of shots) { try { unlinkSync(s.file); } catch {} }
          return;
        }
        cleanupFrozen();
        frozenFilesRef.current = shots.map(s => s.file);
        setFrozenPaths(new Map(shots.map(s => [s.name, s.file])));
        setFrames(new Map(shots.map(s => [s.name, s.frame])));
      }
    } catch (error) {
      if (signal.aborted) return;
      close();
      notify({title:"Screenshot failed",body:String(error)},{always:true});
    }
  }));

  async function run(action:string) {
    const signal = job.current?.signal;
    if (!box?.ready || !frames || !signal || pending) return;
    const output = outputs.find(o=>o.name===box.output);
    if (!output) return;
    setPending(true);
    setStatus(action==="OCR" ? "Recognizing text…" : "Processing…");
    try {
      const png = await encodePng(crop(frames.get(output.name)!,output,box));
      if (signal.aborted) return;
      let title = "Image copied", body = `${box.width} × ${box.height}`;
      if (action==="OCR") {
        const text = await recognize(png,signal,process.env.SMOOTHIUM_OCR_LANG || String(settings.language || "eng"));
        if (signal.aborted) return;
        copyToClipboard(text);
        title = "Text copied";
      } else if (action==="Save") {
        const dir = join(process.env.XDG_PICTURES_DIR || join(homedir(),"Pictures"),"Screenshots");
        await mkdir(dir,{recursive:true});
        if (signal.aborted) return;
        body = join(dir,`Smoothium-${new Date().toISOString().replace(/[:.]/g,"-")}.png`);
        await writeFile(body,png,{mode:0o600,flag:"wx"});
        title = "Screenshot saved";
      } else await copyImage(png);
      if (signal.aborted) return;
      close();
      notify({title,body,transient:action!=="Save"},{always:true});
    } catch (error) {
      if (signal.aborted) return;
      setPending(false);
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }

  useKeyboardGrab(!frames || blocked ? null : ({key,pressed,repeat}) => {
    if (!pressed || repeat) return;
    if (key==="Escape") close();
    const action = new Map([["return","Copy"],["c","Copy"],["s","Save"],["o","OCR"]]).get(key.toLowerCase());
    if (action) void run(action);
  });
  if (!frames || blocked) return null;
  return <>{outputs.map(({name,width,height}) => {
    function drag(e:StageDragEvent, done=false) {
      // Native drags move the hit surface itself. Restore full coverage for a retry.
      if (done) resetDrag(v=>v+1);
      if (pending) return;
      const x = Math.round(e.grabX ?? 0), y = Math.round(e.grabY ?? 0);
      const endX = Math.min(width,Math.max(0,Math.round(e.x+x)));
      const endY = Math.min(height,Math.max(0,Math.round(e.y+y)));
      const w = Math.abs(endX-x), h = Math.abs(endY-y);
      setStatus("");
      select(w && h ? {output:name,x:Math.min(x,endX),y:Math.min(y,endY),width:w,height:h,ready:done} : undefined);
    }
    const b = box?.output===name ? box : undefined;
    const right = b ? b.x+b.width : 0, bottom = b ? b.y+b.height : 0;
    const shade = {fill:color.base,opacity:0.46,interactive:false} as const;
    const barWidth = Math.min(width-8,324);
    const x = Math.max(4,Math.min(width-barWidth-4,(b ? b.x+b.width/2 : width/2)-barWidth/2));
    const y = !b ? 32 : bottom+64<=height ? bottom+10 : b.y>=64 ? b.y-58 : height-56;
    const labelWidth = Math.min(width,status ? 480 : 124);
    const labelY = y+90<=height && y>=bottom ? y+56 : Math.max(0,y-36);
    const frozenSrc = frozenPaths?.get(name);
    return <Screen key={name} output={name}>
      {frozenSrc && <Image src={frozenSrc} width={width} height={height} fit="fill" interactive={false}/>}
      <Rect key={revision} width={width} height={height} fill="transparent" cursor="crosshair" draggable
        onDragStart={e=>drag(e)} onDrag={e=>drag(e)} onDragEnd={e=>drag(e,true)}/>
      {b ? <>
        <Rect {...shade} width={width} height={b.y}/>
        <Rect {...shade} y={bottom} width={width} height={height-bottom}/>
        <Rect {...shade} y={b.y} width={b.x} height={b.height}/>
        <Rect {...shade} x={right} y={b.y} width={width-right} height={b.height}/>
        <Rect x={b.x} y={b.y} width={b.width} height={b.height} fill="transparent"
          border={{width:2,color:color.accent}} interactive={false}/>
      </> : <Rect {...shade} width={width} height={height}/>}
      {(!box || b?.ready) && <Rect x={x} y={y} width={barWidth} height={48} radius={radius.container}
        fill={glassFill} blur={blur || undefined} shadow={elevation.popup} border={border} interactive={false}>
        {!box || pending ? <Text {...type.label} y={14} width={barWidth} align="center" color={color.text} interactive={false}>
          {pending ? status : "Drag to select   ·   Esc to cancel"}
        </Text> : <>
          {(["Copy","Save","OCR"] as const).map((label,i) => {
            const w = Math.floor((barWidth - 56) / 3) - space.xs;
            const step = w + space.xs + 2;
            return <Action key={label} x={space.sm + i * step} y={space.sm} width={w} height={32}
              active={i===0} press={()=>void run(label)}>
              <Text {...type.label} y={7} width={w} align="center" color={color.text} interactive={false}>{label}</Text>
            </Action>;
          })}
          <Action x={barWidth - 40} y={space.sm} width={32} height={32} press={close}>
            <Icon src="/usr/share/icons/Adwaita/symbolic/ui/window-close-symbolic.svg"
              size={16} x={8} y={8} tint={color.textSecondary} interactive={false}/>
          </Action>
        </>}
      </Rect>}
      {b && !pending && <Rect x={Math.max(0,Math.min(width-labelWidth,x+(barWidth-labelWidth)/2))} y={labelY}
        width={labelWidth} height={28} radius={radius.control} fill={color.matte} border={border} interactive={false}>
        <Text {...type.caption} font={status ? type.ui : type.mono} y={6} width={labelWidth} maxLines={1} align="center"
          color={status?color.warning:color.text} interactive={false}>{status || `${b.width} × ${b.height}`}</Text>
      </Rect>}
    </Screen>;
  })}</>;
}

export default {api:1, render:Capture};
