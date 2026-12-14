import test from "node:test";
import assert from "node:assert/strict";
import * as a from "./activities.ts";

const apps = [
  { id:"org.gnome.Settings", name:"Settings", icon:"settings" },
  { id:"org.gnome.Nautilus", name:"Files", keywords:["folders"], icon:"files" },
];
const windows = [{ id:4, appId:"org.gnome.Nautilus", title:"Project Notes" }];

test("overview search finds windows by title, apps by alias and GNOME settings panels", () => {
  assert.equal(a.results("notes proj",apps,windows)[0].window,4);
  assert.equal(a.results("folders",apps,windows)[0].app,"org.gnome.Nautilus");
  assert.equal(a.results("wi-fi",apps,windows)[0].panel,"wifi");
  assert.equal(a.results("settings",apps,windows)[0].app,"org.gnome.Settings");
  assert.deepEqual(a.results("nonsense",apps,windows),[]);
});

test("GNOME identity override stays scoped to Settings and only known panels are exposed", () => {
  assert.deepEqual(a.settingsCommand("sound"),["env","XDG_CURRENT_DESKTOP=GNOME","gnome-control-center","sound"]);
  assert.equal(a.settingsCommand("display"),null);
  assert.equal(a.settingsCommand("--help"),null);
});

test("workspace rail hit testing excludes gaps and outside drops", () => {
  const rail = a.railBoxes(1024,3);
  assert.equal(a.dropIndex(rail,512,108),1);
  assert.equal(a.dropIndex(rail,512,300),-1);
  assert.equal(a.dropIndex(rail,rail[0].x+rail[0].width+1,108),-1);
});

test("overview drops use output-local pointer coordinates, also on a right-hand primary", () => {
  // A drag on a 1920-wide primary at x=1920, released on the second thumbnail.
  // The compositor reports the card in its parent's space (its Screen), so these
  // are already output-local; a translation by output.x would miss the rail.
  const rail = a.railBoxes(1920,2);
  const end = { x:638, y:-309, grabX:394, grabY:417 };
  assert.deepEqual(a.dragPoint(end), { x:1032, y:108 });
  assert.equal(a.dropIndex(rail,1032,108),1);
  assert.equal(a.dropIndex(rail,1920+1032,108),-1);
});

test("a click is a drag that did not carry the card past the threshold", () => {
  assert.equal(a.dragMoved({ x:566, y:160 },566,160),false);
  assert.equal(a.dragMoved({ x:571, y:160 },566,160),false);
  assert.equal(a.dragMoved({ x:572, y:160 },566,160),true);
  assert.equal(a.dragMoved({ x:400, y:500 },566,160),true);
});

test("grid pages and vertical navigation remain bounded", () => {
  const grid = a.gridSize(1024,768);
  assert.ok(grid.cols * grid.rows >= 12);
  assert.ok(a.gridSize(300,240).rows >= 1);
  assert.equal(a.vertical("desktop",-150),"windows");
  assert.equal(a.vertical("windows",-150),"apps");
  assert.equal(a.vertical("apps",150),"windows");
  assert.equal(a.vertical("windows",150),"desktop");
  assert.equal(a.vertical("desktop",-20),"desktop");
});
