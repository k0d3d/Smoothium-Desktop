import { execFile, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { useEffect, useRef, useState } from "react";
import {
  copyData, copyToClipboard, encodePng, Rect, Screen, screenshot, Text, useKeyboardGrab,
  type OutputInfo, type Rectangle, type Screenshot, type StageDragEvent,
} from "smoothium";
import { form } from "../../settings.js";
import { Action } from "../../shell/PanelParts.js";
import { notify } from "../../system/notifications.js";
import { blur, border, color, elevation, glassFill, type } from "../../ui/tokens.js";
import portal from "./portal.py?url";

function usePortal(activate: (key:string) => void) {
  const latest = useRef(activate);
  latest.current = activate;
  useEffect(() => {
    if (process.env.XDG_CURRENT_DESKTOP !== "smoothium" || !process.env.DBUS_SESSION_BUS_ADDRESS) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;
    function start() {
      const child = spawn("/usr/bin/python3", ["-I", portal], {stdio:["pipe","pipe","inherit"]});
      child.on("error", error => console.warn("[screenshot]", error));
      const lines = createInterface({input:child.stdout});
      lines.on("line", key => { if (!stopped) latest.current(key); });
      child.on("close", () => {
        if (!stopped) retry = setTimeout(() => { childProcess = start(); }, 1500);
      });
      return child;
    }
    let childProcess = start();
    return () => { stopped = true; clearTimeout(retry); childProcess.kill(); };
  }, []);
}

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

function recognize(png:Buffer, signal:AbortSignal) {
  return new Promise<string>((resolve,reject) => {
    const child = execFile("tesseract", ["stdin","stdout","-l",process.env.SMOOTHIUM_OCR_LANG || "eng","--psm","6"],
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
type Props = {outputs:OutputInfo[]; target:OutputInfo; blocked:boolean; dismiss:()=>void};

function Capture({outputs,target,blocked,dismiss}:Props) {
  const [frames,setFrames] = useState<Map<string,Screenshot>>();
  const [box,select] = useState<Selection>();
  const [revision,resetDrag] = useState(0);
  const [status,setStatus] = useState("");
  const [pending,setPending] = useState(false);
  const job = useRef<AbortController | null>(null);
  function close() {
    job.current?.abort();
    job.current = null;
    setFrames(undefined);
    select(undefined);
    setStatus("");
    setPending(false);
  }
  const topology = outputs.map(o => `${o.name}:${o.width}:${o.height}`).join(",");
  useEffect(() => {
    close();
    return () => { job.current?.abort(); job.current = null; };
  }, [blocked,topology]);

  usePortal(async key => {
    if (blocked || job.current || !target) return;
    dismiss();
    const {signal} = job.current = new AbortController();
    try {
      if (key === "screen") {
        const png = await encodePng(await screenshot({output:target.name}));
        if (signal.aborted) return;
        await copyImage(png);
        close();
        notify({title:"Screen copied",body:target.name},{always:true});
      } else {
        // Read pixels before drawing any selection chrome, including on secondary displays.
        const shots = await Promise.all(outputs.map(async o =>
          [o.name, await screenshot({output:o.name})] as const));
        if (!signal.aborted) setFrames(new Map(shots));
      }
    } catch (error) {
      if (signal.aborted) return;
      close();
      notify({title:"Screenshot failed",body:String(error)},{always:true});
    }
  });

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
        const text = await recognize(png,signal);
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
      notify({title,body},{always:true});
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
    const shade = {fill:"#00000075",interactive:false} as const;
    const barWidth = Math.min(width-8,328);
    const x = Math.max(4,Math.min(width-barWidth-4,(b ? b.x+b.width/2 : width/2)-barWidth/2));
    const y = !b ? 32 : bottom+68<=height ? bottom+10 : b.y>=68 ? b.y-64 : height-58;
    const labelWidth = Math.min(width,status ? 480 : 128);
    const labelY = y+94<=height && y>=bottom ? y+60 : Math.max(0,y-38);
    return <Screen key={name} output={name}>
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
      {(!box || b?.ready) && <Rect x={x} y={y} width={barWidth} height={54} radius={form?16:27}
        fill={glassFill} blur={blur || undefined} shadow={elevation.rail} border={border} interactive={false}>
        {!box || pending ? <Text {...type.label} y={17} width={barWidth} align="center" color={color.text} interactive={false}>
          {pending ? status : "Drag to select   ·   Esc to cancel"}
        </Text> : ["Copy","Save","OCR","×"].map((label,i) => {
          const cell = (barWidth-64)/3, w = i===3 ? 44 : cell-4;
          return <Action key={label} x={6+i*cell} y={5} width={w} height={44}
            press={()=>label==="×" ? close() : void run(label)}>
            <Text {...type.label} y={12} width={w} align="center" color={color.text} interactive={false}>{label}</Text>
          </Action>;
        })}
      </Rect>}
      {b && !pending && <Rect x={Math.max(0,Math.min(width-labelWidth,x+(barWidth-labelWidth)/2))} y={labelY}
        width={labelWidth} height={32} radius={12} fill={color.matte} interactive={false}>
        <Text {...type.caption} y={8} width={labelWidth} maxLines={1} align="center"
          color={status?color.warning:color.text} interactive={false}>{status || `${b.width} × ${b.height}`}</Text>
      </Rect>}
    </Screen>;
  })}</>;
}

export default {api:1, render:Capture};
