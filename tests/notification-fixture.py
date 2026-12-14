"""Verify the real notification server's action signal on the private test bus."""
import dbus
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()
name = "org.freedesktop.Notifications"
server = dbus.Interface(bus.get_object(name, "/org/freedesktop/Notifications"), name)


def invoked(number, action):
    if number == card:
        print(action, flush=True)
        loop.quit()


server.connect_to_signal("ActionInvoked", invoked)
card = server.Notify("Test", 0, "", "Proscenium test", "Select this notification",
                     ["default", "Open"], {}, 5000)
GLib.timeout_add_seconds(5, loop.quit)
loop.run()
