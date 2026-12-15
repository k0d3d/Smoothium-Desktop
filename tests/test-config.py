import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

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
            for key in ("size", "iconSize", "paddingStart", "paddingEnd", "margin"):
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

if __name__ == "__main__":
    unittest.main()
