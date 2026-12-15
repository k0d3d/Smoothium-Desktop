import json
import os
import runpy
from pathlib import Path
import subprocess
import tempfile
import unittest

class PanelGeometry(unittest.TestCase):
    def setUp(self):
        self.editor = runpy.run_path(str(Path(__file__).resolve().parents[1]/"scripts"/"desktop-config"))

    def fit(self, changed, size, icon, start, end):
        return self.editor["fit_panel"](changed, size, icon, start, end)

    def test_spacing_and_icon_expand_only_when_needed(self):
        self.assertEqual(self.fit("paddingStart",32,24,8,4), (36,24,8,4))
        self.assertEqual(self.fit("paddingEnd",48,32,4,6), (48,32,4,6))
        self.assertEqual(self.fit("iconSize",48,48,24,24), (96,48,24,24))

    def test_shrink_preserves_spacing_until_minimum_icon(self):
        self.assertEqual(self.fit("size",32,24,8,4), (32,20,8,4))
        self.assertEqual(self.fit("size",24,32,24,12), (24,12,8,4))
        self.assertEqual(self.fit("size",25,12,24,24), (25,12,6,7))

class Profile(unittest.TestCase):
    def test_capture_and_customize(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            def run(action):
                return subprocess.run(["/usr/bin/python3", str(Path(__file__).resolve().parent.parent/"scripts"/"desktop-config"), action],
                    env=dict(os.environ, DESKTOP_CONFIG=str(root/"desktop.json"), DESKTOP_CAPTURE=str(root/"snapshot")),
                    capture_output=True, text=True)
            result = run("capture")
            self.assertEqual(result.returncode, 0, result.stderr)
            raw = json.loads((root/"snapshot"/"gnome.json").read_text())
            if "org.gnome.shell.extensions.tilingshell" not in raw["schemas"]:
                self.skipTest("GNOME Tiling Shell is not installed in this session")
            file = root/"desktop.json"
            data = json.loads(file.read_text())
            self.assertEqual(data["tiling"]["innerGap"], raw["schemas"]["org.gnome.shell.extensions.tilingshell"]["inner-gaps"])
            self.assertEqual(data["dock"]["iconSize"], raw["schemas"]["org.gnome.shell.extensions.dash-to-dock"]["dash-max-icon-size"])
            self.assertEqual(data["theme"]["compact"],raw["schemas"]["org.gnome.shell.extensions.theme-studio"]["compact-layout"])
            # The design system's new theme settings are in the generated defaults.
            self.assertIs(data["theme"]["glass"], True)
            self.assertEqual(data["theme"]["uiFont"], "Inter")
            self.assertEqual(data["theme"]["monoFont"], "JetBrains Mono")
            self.assertIs(data["theme"]["reduceMotion"], False)
            self.assertEqual(data["panel"]["size"], 48)
            self.assertEqual(data["panel"]["iconSize"], 32)
            self.assertEqual(data["panel"]["paddingStart"], 4)
            self.assertEqual(data["panel"]["paddingEnd"], 4)
            self.assertEqual(data["panel"]["margin"], 4)
            self.assertEqual(data["panel"]["windowGap"], 4)
            self.assertEqual(file.stat().st_mode & 0o077, 0)
            data["tiling"]["innerGap"] = 7
            file.write_text(json.dumps(data))
            self.assertEqual(run("capture").returncode, 0)
            self.assertEqual(json.loads(run("show").stdout)["tiling"]["innerGap"], 7)
            # Font family names are free text; only the colors are hex validated.
            data = json.loads(file.read_text())
            data["theme"]["uiFont"] = "Fira Code"
            data["theme"]["monoFont"] = "FiraCode Nerd Font Mono"
            file.write_text(json.dumps(data))
            self.assertEqual(run("check").returncode, 0, run("check").stderr)
            data["theme"]["accent"] = "blue"
            file.write_text(json.dumps(data))
            self.assertNotEqual(run("check").returncode, 0)
            self.assertIn("theme.accent", run("check").stderr)
            data = json.loads(file.read_text())
            data["theme"]["accent"] = "#89b4ff"
            file.write_text(json.dumps(data))
            # A profile written before the new keys existed still validates and
            # gains the defaults, and capture merges them into the file.
            for key in ("glass", "uiFont", "monoFont", "reduceMotion"):
                del data["theme"][key]
            for key in ("size", "iconSize", "paddingStart", "paddingEnd", "margin", "windowGap"):
                del data["panel"][key]
            file.write_text(json.dumps(data))
            self.assertEqual(run("check").returncode, 0, run("check").stderr)
            shown = json.loads(run("show").stdout)
            self.assertIs(shown["theme"]["glass"], True)
            self.assertEqual(shown["theme"]["uiFont"], "Inter")
            self.assertEqual(shown["theme"]["monoFont"], "JetBrains Mono")
            self.assertIs(shown["theme"]["reduceMotion"], False)
            self.assertEqual(shown["panel"]["size"], 48)
            self.assertEqual(shown["panel"]["paddingStart"], 4)
            self.assertEqual(shown["panel"]["margin"], 4)
            self.assertEqual(shown["panel"]["windowGap"], 4)
            self.assertEqual(run("capture").returncode, 0)
            self.assertEqual(json.loads(file.read_text())["theme"]["uiFont"], "Inter")
            data = json.loads(file.read_text())
            data["panel"]["size"] = 30
            file.write_text(json.dumps(data))
            bad = run("check")
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn("panel.size", bad.stderr)
            data["panel"]["size"] = 48
            data["dock"]["iconSize"] = -2
            file.write_text(json.dumps(data))
            self.assertNotEqual(run("check").returncode, 0)
            self.assertIn("dock.iconSize", run("check").stderr)
            self.assertEqual(run("reset").returncode, 0)
            self.assertEqual(json.loads(file.read_text()),json.loads((root/"snapshot"/"defaults.json").read_text()))

    def test_schema_and_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            snap = root/"snapshot"
            snap.mkdir()
            template = {
                "panel": {"edge":"right","size":48,"windowGap":4,"rtl":False,"x":16},
                "theme": {"language":"lens","accent":"#89b4ff","glass":True},
                "tiling": {"ratios":[0.33,0.67]},
                "dock": {"visible":True,"iconSize":32},
            }
            (snap/"defaults.json").write_text(json.dumps(template))
            env = dict(os.environ, DESKTOP_CONFIG=str(root/"desktop.json"), DESKTOP_CAPTURE=str(snap))
            def call(action, stdin=None):
                return subprocess.run(["/usr/bin/python3", str(Path(__file__).resolve().parents[1]/
                    "scripts/desktop-config"), action], env=env, input=stdin, text=True, capture_output=True)
            schema = json.loads(call("schema").stdout)
            self.assertEqual(call("reset").returncode,0)
            schema = json.loads(call("schema").stdout)
            groups = {g["name"]:g for g in schema["groups"]}
            self.assertEqual([g["name"] for g in schema["groups"]],list(template))
            fields = {(f["group"],f["name"]):f for f in schema["fields"]}
            self.assertEqual(fields["panel","windowGap"]["label"],"Window gap (px)")
            self.assertEqual(fields["panel","windowGap"]["type"],"integer")
            self.assertEqual(fields["panel","windowGap"]["min"],0)
            self.assertEqual(fields["panel","edge"]["choices"],["right","left","top","bottom","free"])
            self.assertEqual(fields["theme","language"]["type"],"choice")
            self.assertEqual(fields["theme","accent"]["type"],"color")
            self.assertEqual(fields["panel","rtl"]["type"],"boolean")
            self.assertEqual(fields["tiling","ratios"]["type"],"list")
            self.assertNotIn(("dock","iconSize"),fields)
            self.assertIn(("dock","visible"),fields)
            data = json.loads((root/"desktop.json").read_text())
            data["panel"]["windowGap"] = 12
            result = call("apply",json.dumps(data))
            self.assertEqual(result.returncode,0,result.stderr)
            data["dock"]["iconSize"] = 26
            self.assertEqual(call("apply",json.dumps(data)).returncode,0)
            self.assertEqual(call("apply",'{"dock":{"visible":false}}').returncode,0)
            self.assertEqual(json.loads((root/"desktop.json").read_text())["dock"],{"visible":False,"iconSize":26})
            self.assertEqual(json.loads((root/"desktop.json").read_text())["panel"]["windowGap"],12)
            data["panel"]["windowGap"] = -4
            self.assertNotEqual(call("apply",json.dumps(data)).returncode,0)
            self.assertEqual(json.loads((root/"desktop.json").read_text())["panel"]["windowGap"],12)

if __name__ == "__main__":
    unittest.main()
