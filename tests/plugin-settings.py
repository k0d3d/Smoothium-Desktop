"""Exercise the real plugin preferences with a private bus and config."""
import gi
import sys
from pathlib import Path

gi.require_version("Adw","1")
gi.require_version("Gtk","4.0")
from gi.repository import Adw, Gtk
sys.path.insert(0,str(Path("scripts").resolve()))
import plugins

def children(widget):
    yield widget
    child=widget.get_first_child()
    while child:
        yield from children(child)
        child=child.get_next_sibling()

Adw.init()
window=Adw.Window()
page=plugins.preferences(window)
window.set_content(page)
def find(kind,title):
    return next(w for w in children(page) if isinstance(w,kind) and w.get_title()==title)

toggle=find(Adw.SwitchRow,"Screenshot")
assert not toggle.get_active()
toggle.set_active(True)
assert "screenshot" in plugins.state()["enabled"]
language=find(Adw.EntryRow,"OCR language")
language.set_text("eng+fra")
language.emit("apply")
assert plugins.state()["settings"]["screenshot"]["language"]=="eng+fra"
print("settings passed")
