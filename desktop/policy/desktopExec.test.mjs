import test from "node:test";
import assert from "node:assert/strict";
import { parseDesktopActions, parseExec } from "./desktopExec.ts";

test("parseExec splits Desktop Entry Exec lines, handles quotes, and strips field codes", () => {
  assert.deepEqual(parseExec("nautilus --new-window %U"), ["nautilus", "--new-window"]);
  assert.deepEqual(parseExec('"/opt/My App/app" --flag="a b" %F'), ["/opt/My App/app", "--flag=a b"]);
  assert.deepEqual(parseExec("env FOO=1 bar --pct=100%% %u"), ["env", "FOO=1", "bar", "--pct=100%"]);
  assert.deepEqual(parseExec('broken "unterminated'), []);
});

test("parseDesktopActions parses declared [Desktop Action] groups in order", () => {
  const sample = `
[Desktop Entry]
Name=Brave Web Browser
Exec=/snap/bin/brave %U
Actions=new-window;new-private-window;missing;

[Desktop Action new-private-window]
Name=New Incognito Window
Name[fr]=Nouvelle fenêtre privée
Exec=/snap/bin/brave --incognito

[Desktop Action new-window]
Name=New Window
Exec=/snap/bin/brave

[Desktop Action undeclared]
Name=Ignored
Exec=/bin/true
`;
  assert.deepEqual(parseDesktopActions(sample), [
    { id: "new-window", name: "New Window", exec: "/snap/bin/brave" },
    { id: "new-private-window", name: "New Incognito Window", exec: "/snap/bin/brave --incognito" },
  ]);
});
