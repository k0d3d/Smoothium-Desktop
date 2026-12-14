import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { userInfo } from "node:os";
import { createInterface } from "node:readline";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  cancelShare, hasFeature, Rect, Screen, setSessionLocked, Shortcut, Text,
  useFeature, useIdle, useKeyboardGrab, useOutputs, useSessionLock, useSessionLocked, useShares,
} from "proscenium";
import { useTime } from "../system/clock.js";
import { attachServer, notify, setFullscreen } from "../system/notifications.js";
import pamHelper from "../system/helpers/pamcheck.py?url";
import loginHelper from "../system/helpers/login.py?url";
import { canUnlock, idleSeconds, stroke } from "../policy/sessionPolicy.js";
import { Authorization } from "./Authorization.js";
import { session } from "../settings.js";

const user = userInfo().username;
const python = "/usr/bin/python3";
const pam = ["proscenium-lock", "common-auth", "system-auth"].find(name =>
  existsSync(`/etc/pam.d/${name}`) || existsSync(`/usr/lib/pam.d/${name}`));
const timeout = idleSeconds(process.env.DESKTOP_IDLE_SECONDS ?? session.idleSeconds?.toString(), Number(process.env.DESKTOP_GNOME_IDLE),
  Number(process.env.DESKTOP_GNOME_DELAY ?? 0), process.env.DESKTOP_GNOME_LOCK !== "false");
export const standalone = process.env.DESKTOP_LOGIN_SESSION === "1" && process.env.WLR_BACKENDS === "drm,libinput";
const preview = process.env.PROSCENIUM_TEST_SCRATCH && process.env.OMARCHY_POLKIT_PREVIEW === "1";

function Idle({lock}: {lock:()=>void}) {
  const idle = useIdle(timeout);
  useEffect(() => { if (idle) lock(); }, [idle,lock]);
  return null;
}

function LockScreen({generation}: {generation:{current:number}}) {
  const outputs = useOutputs();
  const shares = useShares();
  const now = useTime();
  const secret = useRef("");
  const checking = useRef(false);
  const [length,setLength] = useState(0);
  const [message,setMessage] = useState("Enter password");
  useLayoutEffect(() => {
    for (const share of shares) cancelShare(share.id);
  }, [shares]);
  useLayoutEffect(() => () => {
    generation.current++;
    secret.current = "";
  }, [generation]);

  function submit() {
    if (!secret.current || checking.current || !pam) return;
    const attempt = generation.current;
    checking.current = true;
    const bytes = Buffer.from(secret.current + "\0");
    secret.current = "";
    setLength(0);
    setMessage("Checking…");
    const child = spawn(python, ["-I",pamHelper,pam,user], {
      stdio:["pipe","ignore","ignore"], timeout:30000,
    });
    child.stdin.on("error",()=>bytes.fill(0));
    child.stdin.end(bytes,()=>bytes.fill(0));
    child.on("error",()=>bytes.fill(0));
    child.once("close", code => {
      bytes.fill(0);
      checking.current = false;
      if (canUnlock(code,attempt,generation.current)) {
        setSessionLocked(false);
      } else {
        setMessage(code === 1 ? "Incorrect password. Try again." : "Could not unlock. Try again.");
      }
    });
  }
  useKeyboardGrab(event => {
    if (checking.current) return;
    const key = stroke(event);
    if (!key) return;
    if (key === "submit") return submit();
    if (key === "clear") secret.current = "";
    else if (key === "erase") secret.current = Array.from(secret.current).slice(0,-1).join("");
    else if (secret.current.length + key.length <= 512) secret.current += key;
    setLength(Array.from(secret.current).length);
    setMessage("Enter password");
  });
  return outputs.filter(o=>o.enabled).map(o=>{
    const w = Math.min(o.width-32,384);
    const mid = Math.round(o.height/2);
    return <Screen key={o.name} output={o.name}>
      <Rect width={o.width} height={o.height} fill="#151823" />
      <Rect width={o.width} height={o.height} fill={{from:"#243049",to:"#352843",angle:130}}>
        <Text y={mid-160} width={o.width} align="center" size={72} weight={700} color="white">
          {now.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}
        </Text>
        <Text y={mid-66} width={o.width} align="center" size={18} color="#e6e7ee">
          {now.toLocaleDateString([], {weekday:"long",month:"long",day:"numeric"})}
        </Text>
        <Text y={mid+16} width={o.width} align="center" size={21} weight={600} color="white">{user}</Text>
        <Rect x={(o.width-w)/2} y={mid+60} width={w} height={52} radius={15} fill="#171a28"
          border={{width:2,color:"#97bafd"}}>
          <Text x={12} y={15} width={w-68} maxLines={1} align="center" size={16} color="#eeeeff">
            {length ? "•".repeat(Math.min(length,20)) : message}
          </Text>
          <Rect x={w-46} y={6} width={40} height={40} radius={12} fill="#386bb0" onPointerDown={submit}>
            <Text width={40} y={6} size={22} align="center" color="white" interactive={false}>→</Text>
          </Rect>
        </Rect>
      </Rect>
    </Screen>;
  });
}

/** The compositor owns the lock bit. Only a successful PAM result may clear it. */
export function Session({children}: {children:(lock:()=>void,busy:boolean)=>ReactNode}) {
  const locked = useSessionLocked();
  const supported = useFeature("session-lock");
  const generation = useRef(0);
  const bridge = useRef<ReturnType<typeof spawn> | null>(null);
  // The bridge effect outlives renders, so it reads the lock state through a ref.
  const lockedRef = useRef(false);
  useEffect(() => { lockedRef.current = locked; }, [locked]);
  useSessionLock(locked ? true : undefined);
  useEffect(attachServer,[]);
  const lock = useCallback(()=>{
    if (!hasFeature("session-lock") || !pam || !existsSync(python) || !existsSync(pamHelper)) {
      notify({title:"Lock unavailable",body:"Check compositor support and PAM configuration."},{always:true});
      return false;
    }
    generation.current++;
    setSessionLocked(true);
    return true;
  },[]);

  useEffect(()=>{
    if (!standalone || !supported) return;
    const child = spawn(python,["-I",loginHelper],{stdio:["pipe","pipe","inherit"]});
    bridge.current = child;
    child.on("error",()=>console.error("desktop: login manager unavailable"));
    child.stdin.on("error",()=>{});
    const lines = createInterface({input:child.stdout});
    lines.on("line",line=>{
      if (line==="lock") lock();
      if (line==="sleep") {
        const wantsLock = session.lockOnSleep ?? (process.env.DESKTOP_LOCK_ON_SLEEP !== "false");
        // The helper waits for a "locked" acknowledgement per sleep request, so
        // acknowledge an already-visible lock immediately. An unavailable lock
        // must not leave the delay inhibitor held forever.
        if (!wantsLock) child.stdin.write("release\n");
        else if (lockedRef.current) child.stdin.write("locked\n");
        else if (!lock()) child.stdin.write("release\n");
      }
    });
    return ()=>{ bridge.current=null; lines.close(); child.stdin.end(); child.kill(); };
  },[supported,lock]);
  useEffect(()=>{
    if (!supported) return;
    bridge.current?.stdin?.write(locked ? "locked\n" : "unlocked\n");
    // The cards are unmounted under the lock screen. Suppress them while locked and
    // restore the normal policy on unlock; this flag is not a fullscreen-window state.
    setFullscreen(locked);
    if (locked) console.info("desktop: session locked");
  },[locked,supported]);
  if (locked) return <LockScreen generation={generation} />;
  return <>
    {standalone || preview
      ? <Authorization>{busy=>children(lock,busy)}</Authorization>
      : children(lock,false)}
    <Shortcut keys="Super+l" onPress={lock} />
    {timeout>0 && supported && <Idle lock={lock} />}
  </>;
}
