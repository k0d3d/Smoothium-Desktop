import test from "node:test";
import assert from "node:assert/strict";
import * as picker from "./shareSources.ts";

test("the picker only offers requested source types and enabled displays", () => {
  const outputs = [{name:"left",enabled:true},{name:"right",enabled:false}];
  const windows = [{id:8,title:"Report",appId:"editor"}];
  assert.deepEqual(picker.sources(["screen"],outputs,windows).map(o=>o.source),[{output:"left"}]);
  assert.deepEqual(picker.sources(["window"],outputs,windows).map(o=>o.source),[{window:8}]);
  assert.deepEqual(picker.sources([],outputs,windows),[]);
});
