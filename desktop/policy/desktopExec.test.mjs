import test from "node:test";
import assert from "node:assert/strict";
import { parseExec } from "./desktopExec.ts";

test("parseExec splits Desktop Entry Exec lines, handles quotes, and strips field codes", () => {
  assert.deepEqual(parseExec("nautilus --new-window %U"), ["nautilus", "--new-window"]);
  assert.deepEqual(parseExec('"/opt/My App/app" --flag="a b" %F'), ["/opt/My App/app", "--flag=a b"]);
  assert.deepEqual(parseExec("env FOO=1 bar --pct=100%% %u"), ["env", "FOO=1", "bar", "--pct=100%"]);
  assert.deepEqual(parseExec('broken "unterminated'), []);
});
