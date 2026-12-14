"""A client-side GTK title bar: exercises xdg_toplevel.move, not a shell binding."""
import gi

gi.require_version("Gtk", "3.0")
from gi.repository import Gtk

window = Gtk.Window()
window.set_titlebar(Gtk.HeaderBar(title="Drag test"))
window.set_default_size(640, 440)
window.connect("destroy", Gtk.main_quit)
window.show_all()
Gtk.main()
