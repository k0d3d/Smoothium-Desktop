import test from "node:test";
import assert from "node:assert/strict";
import * as picker from "./shareSources.ts";

test("remembered sources survive window id changes and unknown memories fall back", () => {
  const outputs = [{name:"left",enabled:true},{name:"right",enabled:true}];
  const windows = [{id:8,title:"Report",appId:"editor"},{id:9,title:"Shell",appId:"term"}];
  const choices = picker.sources(["screen","window"],outputs,windows);
  assert.equal(picker.memoryValue("output:right",windows),"output:right");
  assert.equal(picker.rememberedChoice(choices,windows,"output:right"),"output:right");
  assert.equal(picker.memoryValue("window:9",windows),"window-app:term");
  assert.equal(picker.rememberedChoice(choices,windows,"window-app:term"),"window:9");
  assert.equal(picker.rememberedChoice(choices,windows,"output:gone"),"");
  assert.equal(picker.rememberedChoice(choices,windows,""),"");
});

test("the picker only offers requested source types and enabled displays", () => {
  const outputs = [{name:"left",enabled:true},{name:"right",enabled:false}];
  const windows = [{id:8,title:"Report",appId:"editor"}];
  assert.deepEqual(picker.sources(["screen"],outputs,windows).map(o=>o.source),[{output:"left"}]);
  assert.deepEqual(picker.sources(["window"],outputs,windows).map(o=>o.source),[{window:8}]);
  assert.deepEqual(picker.sources([],outputs,windows),[]);
});
