import test from "node:test";
import assert from "node:assert/strict";
import * as session from "./sessionPolicy.ts";

test("idle timeout respects disabled GNOME idle, delay and an explicit override", () => {
  assert.equal(session.idleSeconds(undefined,0,0,true),0);
  assert.equal(session.idleSeconds(undefined,300,15,true),315);
  assert.equal(session.idleSeconds(undefined,300,15,false),0);
  assert.equal(session.idleSeconds("0",300,15,true),0);
  assert.equal(session.idleSeconds("60",0,0,false),60);
  assert.equal(session.idleSeconds("-1",300,15,true),315);
});

test("unlock requires successful PAM completion from the current lock attempt", () => {
  assert.equal(session.canUnlock(0,3,3),true);
  for (const result of [1,2,null,undefined]) assert.equal(session.canUnlock(result,3,3),false);
  assert.equal(session.canUnlock(0,2,3),false);
});

test("input filtering rejects control characters, modifier shortcuts and repeated submit", () => {
  const key = {pressed:true,text:"é",modifiers:[],key:"e",repeat:false};
  assert.equal(session.stroke(key),"é");
  assert.equal(session.stroke({...key,modifiers:["logo"]}),null);
  assert.equal(session.stroke({...key,text:"\0"}),null);
  assert.equal(session.stroke({...key,key:"Return",repeat:true}),null);
  assert.equal(session.stroke({...key,key:"Escape"}),"clear");
});
