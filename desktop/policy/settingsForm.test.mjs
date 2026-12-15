import test from "node:test";
import assert from "node:assert/strict";
import {fitPanel, nest, parseField} from "./settingsForm.ts";

test("flat form values nest into a profile",()=>{
  assert.deepEqual(nest({"tiling.auto":false,"panel.size":48}),
    {tiling:{auto:false},panel:{size:48}});
});

test("editing inner spacing grows the panel when it no longer fits",()=>{
  assert.deepEqual(fitPanel("paddingStart",32,24,4,4),[32,24,4,4]);
  assert.deepEqual(fitPanel("paddingStart",32,24,8,4),[36,24,8,4]);
  assert.deepEqual(fitPanel("paddingEnd",48,32,4,6),[48,32,4,6]);
});

test("editing icon size grows the panel but never past its limit",()=>{
  assert.deepEqual(fitPanel("iconSize",48,32,4,4),[48,32,4,4]);
  assert.deepEqual(fitPanel("iconSize",48,48,24,24),[96,48,24,24]);
});

test("shrinking the panel takes space from the icon before the spacings",()=>{
  assert.deepEqual(fitPanel("size",32,24,8,4),[32,20,8,4]);
  assert.deepEqual(fitPanel("size",24,32,24,12),[24,12,8,4]);
  assert.deepEqual(fitPanel("size",25,12,24,24),[25,12,6,7]);
});

test("text fields parse back into their declared types",()=>{
  assert.equal(parseField({type:"integer"},"42"),42);
  assert.equal(parseField({type:"boolean"},"true"),true);
  assert.equal(parseField({type:"boolean"},"false"),false);
  assert.equal(parseField({type:"string"},"Inter"),"Inter");
  assert.deepEqual(parseField({type:"list"},"[0.3,0.7]"),[0.3,0.7]);
  assert.throws(()=>parseField({type:"integer"},"1.5"));
});
