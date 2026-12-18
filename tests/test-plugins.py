import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]

class Plugins(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.env = dict(os.environ, XDG_CONFIG_HOME=str(self.base/"config"),
                        XDG_DATA_HOME=str(self.base/"data"), XDG_RUNTIME_DIR=str(self.base),
                        DESKTOP_BASELINE="0", SMOOTHIUM_SCREENSHOT="1")
        self.source = self.base/"src"
        self.source.mkdir()
        self.manifest = dict(id="sample", name="Sample", version="1.0", api=1,
                             entry="widget.json", contributes=["panel"], permissions=[],
                             settings={"label":{"type":"string","default":"A"}})
        (self.source/"widget.json").write_text('{"face":"{label}"}')

    def cli(self, *args, ok=True):
        result = subprocess.run(["node", ROOT/"sdk/bin/smoothium.mjs", "plugin", *args],
                                env=self.env, text=True, capture_output=True)
        self.assertEqual(result.returncode == 0, ok, result.stderr or result.stdout)
        return result.stdout + result.stderr

    def install(self, ok=True):
        (self.source/"plugin.json").write_text(json.dumps(self.manifest))
        return self.cli("install", self.source, ok=ok)

    def catalog(self):
        return {p["id"]:p for p in json.loads(self.cli("list","--json"))}

    def test_lifecycle(self):
        self.install()
        self.assertFalse(self.catalog()["sample"]["enabled"])
        self.cli("enable","sample")
        self.cli("set","sample","label","B")
        self.assertEqual(self.catalog()["sample"]["values"]["label"],"B")
        self.env["DESKTOP_BASELINE"]="1"
        self.assertFalse(self.catalog()["sample"]["active"])
        self.assertTrue(self.catalog()["screenshot"]["active"])
        self.cli("disable","screenshot")
        self.assertFalse(self.catalog()["screenshot"]["active"])
        self.env["DESKTOP_BASELINE"]="0"
        self.manifest["version"]="2"
        (self.source/"plugin.json").write_text(json.dumps(self.manifest))
        self.cli("update","sample")
        self.assertEqual(self.catalog()["sample"]["version"],"2")
        self.assertEqual(self.catalog()["sample"]["values"]["label"],"B")
        self.cli("disable","sample")
        self.assertFalse(self.catalog()["sample"]["active"])

    def test_invalid_and_untrusted(self):
        self.manifest["api"]=9
        self.assertIn("API",self.install(False))
        self.manifest.update(api=1,entry="../bad")
        self.install(False)
        self.manifest.update(entry="index.tsx",permissions=["native"])
        (self.source/"index.tsx").write_text("throw Error('must not run in CLI')")
        self.install()
        self.assertIn("--trust-native",self.cli("enable","sample",ok=False))
        self.cli("enable","sample","--trust-native")
        self.assertTrue(self.catalog()["sample"]["active"])
        (self.base/"data/smoothium/plugins/sample/index.tsx").write_text("changed")
        self.assertFalse(self.catalog()["sample"]["active"])
        self.assertIn("changed", self.cli("doctor",ok=False))

    def test_bad_neighbor_and_denied_permissions(self):
        bad = self.base/"data/smoothium/plugins/broken"
        bad.mkdir(parents=True)
        (bad/"plugin.json").write_text("not JSON")
        self.assertIn("broken",self.cli("doctor",ok=False))
        self.assertTrue(self.catalog()["screenshot"]["active"])
        self.manifest["permissions"]=["screen.capture"]
        self.assertIn("permission",self.install(False))
        self.manifest.update(id="screenshot",permissions=[])
        self.install(False)

    def test_bundled_example_and_permission_changes(self):
        self.cli("install","memory-meter")
        self.assertFalse(self.catalog()["memory-meter"]["enabled"])
        self.cli("enable","memory-meter")
        self.assertTrue(self.catalog()["memory-meter"]["active"])
        self.install()
        self.cli("enable","sample")
        self.manifest.update(permissions=["clipboard.write"],contributes=["panel","actions"])
        (self.source/"plugin.json").write_text(json.dumps(self.manifest))
        self.cli("update","sample")
        self.assertIn("permission changes",self.cli("doctor",ok=False))
        self.assertFalse(self.catalog()["sample"]["active"])
        self.cli("enable","sample")
        self.assertTrue(self.catalog()["sample"]["active"])

    def test_altscape_builtin(self):
        item = self.catalog()["altscape"]
        self.assertTrue(item["enabled"])
        self.assertTrue(item["active"])
        self.assertEqual(item["api"], 1)
        self.assertIn("panel", item["contributes"])
        self.assertIn("overlay", item["contributes"])
        self.assertIn("overview", item["contributes"])
        self.assertIn("actions", item["contributes"])
        self.assertIn("shortcuts", item["contributes"])
        self.assertEqual(item["shortcuts"]["open"][1], "LOGO+ALT+Tab")
        self.assertEqual(item["values"]["layout"], "overview")
        self.assertEqual(item["values"]["scope"], "all")
        self.assertEqual(item["values"]["monitor"], "all")
        self.env["DESKTOP_BASELINE"] = "1"
        self.assertTrue(self.catalog()["altscape"]["active"])

    def test_kdeconnect_builtin(self):
        item = self.catalog()["kdeconnect"]
        self.assertTrue(item["enabled"])
        self.assertTrue(item["active"])
        self.assertEqual(item["api"], 1)
        self.assertIn("panel", item["contributes"])
        self.assertIn("native", item["permissions"])
        self.env["DESKTOP_BASELINE"] = "1"
        self.assertTrue(self.catalog()["kdeconnect"]["active"])

    def test_overlay_layers(self):
        self.assertEqual(self.catalog()["screenshot"]["overlayLayer"], "capture")
        self.assertEqual(self.catalog()["altscape"]["overlayLayer"], "modal")
        self.manifest["overlayLayer"] = "floating"
        self.assertIn("layer", self.install(False))
        self.manifest.update(overlayLayer="capture", contributes=["overlay"],
                             permissions=["native"], entry="index.tsx")
        (self.source/"index.tsx").write_text("export default {api:1,render(){return null}}")
        self.assertIn("capture layer", self.install(False))

    def test_update_cannot_replace_other_plugin(self):
        self.install()
        self.manifest.update(id="other")
        (self.source/"plugin.json").write_text(json.dumps(self.manifest))
        self.cli("update","sample",ok=False)
        self.assertEqual(self.catalog()["sample"]["version"],"1.0")

    def test_setting_choices_validation(self):
        self.manifest["settings"]["mode"] = {"type":"string","default":"grid","choices":["grid","list"]}
        self.install()
        self.cli("set","sample","mode","list")
        self.assertEqual(self.catalog()["sample"]["values"]["mode"],"list")
        self.cli("set","sample","mode","unknown",ok=False)
        self.assertEqual(self.catalog()["sample"]["values"]["mode"],"list")
        self.assertEqual(self.catalog()["altscape"]["settings"]["scope"]["choices"],["all","current","other"])

    def test_panel_icon_visibility(self):
        self.assertTrue(self.catalog()["altscape"]["showInPanel"])
        self.cli("panel","altscape","hide")
        self.assertFalse(self.catalog()["altscape"]["showInPanel"])
        self.assertTrue(self.catalog()["altscape"]["active"])
        self.cli("panel","altscape","show")
        self.assertTrue(self.catalog()["altscape"]["showInPanel"])

    def test_workspaces_builtin_disabled_by_default(self):
        item = self.catalog()["workspaces"]
        self.assertTrue(item["system"])
        self.assertFalse(item["enabled"])
        self.assertFalse(item["active"])
        self.assertIn("panel", item["contributes"])
        self.cli("enable", "workspaces")
        self.assertTrue(self.catalog()["workspaces"]["active"])

    def test_keystroke_launcher_builtin(self):
        item = self.catalog()["keystroke"]
        self.assertTrue(item["system"])
        self.assertTrue(item["enabled"])
        self.assertTrue(item["active"])
        self.assertEqual(item["api"], 1)
        self.assertIn("launcher", item["contributes"])
        self.assertEqual(item["values"]["search-engine"], "google")
        self.assertTrue(item["values"]["show-calculator"])
        # Declarative widgets cannot claim the native-only launcher slot.
        self.manifest["contributes"] = ["launcher"]
        self.assertIn("unsupported entry", self.install(False))

    def test_smoothium_help_builtin(self):
        item = self.catalog()["smoothium-help"]
        self.assertTrue(item["system"])
        self.assertTrue(item["enabled"])
        self.assertTrue(item["active"])
        self.assertEqual(item["api"], 1)
        for slot in ("help", "panel", "quick-settings", "actions"):
            self.assertIn(slot, item["contributes"])
        self.assertEqual(item["values"]["default-chapter"], "welcome")
        self.assertEqual(
            item["settings"]["default-chapter"]["choices"],
            ["welcome", "layouts", "docks", "overview", "shortcuts", "plugins"],
        )
        self.assertTrue(item["values"]["show-quests"])
        self.assertTrue(item["values"]["daily-tip"])
        self.assertFalse(item["values"]["compact-keycaps"])
        self.cli("set", "smoothium-help", "default-chapter", "shortcuts")
        self.assertEqual(self.catalog()["smoothium-help"]["values"]["default-chapter"], "shortcuts")
        self.env["DESKTOP_BASELINE"] = "1"
        self.assertTrue(self.catalog()["smoothium-help"]["active"])
        # Declarative widgets cannot claim the native-only help slot.
        self.manifest["contributes"] = ["help"]
        self.assertIn("unsupported entry", self.install(False))

if __name__ == "__main__":
    unittest.main()
