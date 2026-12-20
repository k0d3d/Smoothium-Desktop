#!/usr/bin/python3
"""The desktop recorder's engine.

Takes a ScreenCast session from the desktop portal, consumes the stream with
`smoothium-capture`, and encodes it to a file with GStreamer while mixing the
system's monitor output and the microphone.

Commands are JSON lines on standard input; events are JSON lines on standard
output:

    {"cmd":"start","path":"...","audio":"system|mic|both|none",
     "fps":30,"duration":5}
    {"cmd":"stop"}
    {"cmd":"pause"} / {"cmd":"resume"}
    {"cmd":"quit"}

    {"type":"ready"}
    {"type":"picker"}                       the SharePicker is waiting
    {"type":"started","path":...,"width":...,"height":...}
    {"type":"paused"} / {"type":"resumed"}
    {"type":"saved","path":...,"seconds":...,"frames":...}
    {"type":"error","message":...}

The compositor's ScreenCast backend asks the desktop which source to share, so
Start waits for the person to pick one in the SharePicker. Frames are fed to the
encoder on the session clock, so audio and video stay together.
"""

import json
import os
import shutil
import signal
import struct
import subprocess
import sys
import threading
import time

import gi

gi.require_version("Gst", "1.0")
from gi.repository import Gio, GLib, Gst

PORTAL = "org.freedesktop.portal.Desktop"
PORTAL_PATH = "/org/freedesktop/portal/desktop"
SCREENCAST = "org.freedesktop.portal.ScreenCast"
REQUEST = "org.freedesktop.portal.Request"

# capture.c's packed header: 5 x uint32, then a uint64 of microseconds.
HEADER_SIZE = 28
MAGIC = 0x53434150


def event(**fields):
    print(json.dumps(fields), flush=True)


def default_directory():
    videos = os.environ.get("XDG_VIDEOS_DIR") or os.path.join(os.path.expanduser("~"), "Videos")
    return os.path.join(videos, "Smoothium")


def default_path():
    stamp = time.strftime("%Y%m%dT%H%M%S")
    return os.path.join(default_directory(), f"Smoothium-{stamp}.mp4")


class Portal:
    """A ScreenCast session with the desktop portal."""

    def __init__(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self.sender = self.bus.get_unique_name()[1:].replace(".", "_")
        self.tokens = 0
        self.session = None

    def _token(self, kind):
        self.tokens += 1
        return f"recorder{kind}{self.tokens}"

    def _call(self, method, fmt, args, options):
        token = self._token("req")
        path = f"{PORTAL_PATH}/request/{self.sender}/{token}"
        options = dict(options)
        options["handle_token"] = GLib.Variant("s", token)
        box = {}

        def response(_bus, _sender, _path, _iface, _signal, params):
            code, results = params.unpack()
            box["code"], box["results"] = code, results

        subscription = self.bus.signal_subscribe(
            PORTAL, REQUEST, "Response", path, None, Gio.DBusSignalFlags.NONE, response)
        try:
            self.bus.call_sync(PORTAL, PORTAL_PATH, SCREENCAST, method,
                               GLib.Variant(fmt, args + (options,)), None,
                               Gio.DBusCallFlags.NONE, 10000, None)
            context = GLib.MainContext.default()
            deadline = time.time() + 120  # the person picks a source meanwhile
            while "code" not in box and time.time() < deadline:
                context.iteration(False)
                time.sleep(0.01)
        finally:
            self.bus.signal_unsubscribe(subscription)
        if "code" not in box:
            raise RuntimeError(f"{method} did not answer")
        if box["code"] != 0:
            raise RuntimeError(f"{method} was cancelled ({box['code']})")
        return box["results"]

    def pick(self, cursor_mode=2):
        """Run the picker and return (node id, width, height)."""
        results = self._call("CreateSession", "(a{sv})", (),
                             {"session_handle_token": GLib.Variant("s", self._token("session"))})
        self.session = results["session_handle"]
        self._call("SelectSources", "(oa{sv})", (self.session,), {
            "types": GLib.Variant("u", 1),                  # monitors
            "cursor_mode": GLib.Variant("u", cursor_mode),  # embedded
            "multiple": GLib.Variant("b", False),
        })
        event(type="picker")
        results = self._call("Start", "(osa{sv})", (self.session, ""), {})
        streams = results.get("streams") or []
        if not streams:
            raise RuntimeError("the portal returned no stream")
        node, properties = streams[0]
        width, height = properties.get("size", (0, 0))
        return node, width, height

    def close(self):
        if not self.session:
            return
        try:
            self.bus.call_sync(PORTAL, self.session, "org.freedesktop.portal.Session", "Close",
                               None, None, Gio.DBusCallFlags.NONE, 2000, None)
        except GLib.Error:
            pass
        self.session = None


class Recorder:
    def __init__(self, capture):
        self.capture = capture
        self.pipeline = None
        self.appsrc = None
        self.capture_process = None
        self.reader = None
        self.portal = None
        self.path = None
        self.partial = None
        self.started_at = None
        self.paused_at = None
        self.paused_total = 0.0
        self.stopping = False
        self.pushed = 0

    def _element(self, factory, **properties):
        element = Gst.ElementFactory.make(factory)
        if element is None:
            raise RuntimeError(f"GStreamer lacks {factory}")
        for key, value in properties.items():
            element.set_property(key, value)
        self.pipeline.add(element)
        return element

    def _audio(self, audio):
        """Add the audio branch (sources mixed into AAC), returning its elements."""
        if audio == "none":
            return []
        devices = (["@DEFAULT_MONITOR@", "@DEFAULT_SOURCE@"] if audio == "both"
                   else ["@DEFAULT_MONITOR@"] if audio == "system" else ["@DEFAULT_SOURCE@"])
        elements = []
        mixer = self._element("audiomixer")
        elements.append(mixer)
        for device in devices:
            branch = [self._element("pulsesrc", device=device),
                      self._element("audioconvert"), self._element("queue")]
            elements += branch
            for first, second in zip(branch, branch[1:]):
                first.link(second)
            branch[-1].link(mixer)
        caps = self._element("capsfilter")
        caps.set_property("caps", Gst.Caps.from_string("audio/x-raw,rate=48000,channels=2"))
        tail = [self._element("audioresample"), self._element("queue"), caps,
                self._element("avenc_aac")]
        elements += tail
        for first, second in zip([mixer] + tail, tail):
            first.link(second)
        return elements

    def start(self, path, audio="system", fps=30, duration=None):
        if self.pipeline:
            raise RuntimeError("already recording")
        self.path = path
        self.partial = os.path.join(os.path.dirname(path) or ".",
                                    f".{os.path.basename(path)}.part")
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        self.portal = Portal()
        node, width, height = self.portal.pick()
        if not width or not height:
            raise RuntimeError("the stream has no size")

        self.pipeline = Gst.Pipeline.new("recorder")
        self.appsrc = self._element(
            "appsrc", format=Gst.Format.TIME, is_live=True, do_timestamp=False,
            caps=Gst.Caps.from_string(
                f"video/x-raw,format=RGBA,width={width},height={height},framerate={fps}/1"),
            max_bytes=8 * 1024 * 1024, block=True)
        video = [self.appsrc, self._element("queue"), self._element("videoconvert"),
                 self._element("x264enc", speed_preset="ultrafast", tune="zerolatency",
                               key_int_max=60),
                 self._element("h264parse")]
        mux = self._element("mp4mux", name="mux")
        sink = self._element("filesink", location=self.partial, sync=False)
        mux.link(sink)
        for first, second in zip(video, video[1:]):
            if not first.link(second):
                raise RuntimeError(f"could not link {first.get_name()} to {second.get_name()}")
        video[-1].link(mux)
        audio_elements = self._audio(audio)
        if audio_elements:
            audio_elements[-1].link(mux)

        self.capture_process = subprocess.Popen(
            [self.capture, "--target", str(node)],
            stdout=subprocess.PIPE, stderr=None, bufsize=0)
        self.started_at = time.monotonic()
        if self.pipeline.set_state(Gst.State.PLAYING) == Gst.StateChangeReturn.FAILURE:
            raise RuntimeError("the encoder did not start")
        thread = threading.Thread(target=self._watch_bus, daemon=True)
        thread.start()
        self.reader = threading.Thread(target=self._read, args=(width, height), daemon=True)
        self.reader.start()
        event(type="started", path=path, width=width, height=height, node=node)
        if duration:
            GLib.timeout_add_seconds(int(duration), lambda: (threading.Thread(
                target=self.stop, daemon=True).start(), False)[1])

    def _watch_bus(self):
        bus = self.pipeline.get_bus() if self.pipeline else None
        while bus and not self.stopping:
            message = bus.timed_pop_filtered(200 * Gst.MSECOND,
                                             Gst.MessageType.ERROR | Gst.MessageType.WARNING)
            if message is None:
                continue
            if message.type == Gst.MessageType.ERROR:
                error, debug = message.parse_error()
                event(type="error", message=f"{error.message} {debug or ''}".strip())
            else:
                warning, _ = message.parse_warning()
                event(type="warning", message=warning.message)

    @staticmethod
    def _read_exact(stream, size):
        """A pipe read returns what is available, so keep reading until SIZE."""
        parts = []
        remaining = size
        while remaining:
            chunk = stream.read(remaining)
            if not chunk:
                return None
            parts.append(chunk)
            remaining -= len(chunk)
        return b"".join(parts)

    def _read(self, width, height):
        stream = self.capture_process.stdout
        size = width * height * 4
        while True:
            header = self._read_exact(stream, HEADER_SIZE)
            if header is None:
                break
            magic, w, h, _stride, _format, _pts = struct.unpack("<IIIIIQ", header)
            if magic != MAGIC or w != width or h != height:
                break
            frame = self._read_exact(stream, size)
            if frame is None:
                break
            self._push(frame)

    def _push(self, frame):
        if not self.appsrc or self.stopping or self.paused_at is not None:
            return
        buffer = Gst.Buffer.new_wrapped(frame)
        # The session clock, shared with the audio sources, keeps them together.
        elapsed = time.monotonic() - (self.started_at or time.monotonic()) - self.paused_total
        buffer.pts = buffer.dts = max(0, int(elapsed * Gst.SECOND))
        buffer.duration = int(Gst.SECOND / 30)
        self.appsrc.emit("push-buffer", buffer)
        self.pushed += 1

    def pause(self):
        if not self.pipeline or self.paused_at is not None:
            return
        self.paused_at = time.monotonic()
        self.pipeline.set_state(Gst.State.PAUSED)
        event(type="paused")

    def resume(self):
        if not self.pipeline or self.paused_at is None:
            return
        self.paused_total += time.monotonic() - self.paused_at
        self.paused_at = None
        self.pipeline.set_state(Gst.State.PLAYING)
        event(type="resumed")

    def stop(self):
        if not self.pipeline or self.stopping:
            return
        self.stopping = True
        seconds = time.monotonic() - (self.started_at or time.monotonic()) - self.paused_total
        if self.capture_process:
            self.capture_process.terminate()
            try:
                self.capture_process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.capture_process.kill()
        if self.reader:
            self.reader.join(timeout=3)
        # End the whole pipeline: live audio sources never end on their own.
        self.pipeline.send_event(Gst.Event.new_eos())
        bus = self.pipeline.get_bus()
        bus.timed_pop_filtered(5 * Gst.SECOND, Gst.MessageType.EOS | Gst.MessageType.ERROR)
        self.pipeline.set_state(Gst.State.NULL)
        self.pipeline = None
        self.appsrc = None
        if self.portal:
            self.portal.close()
            self.portal = None
        if not self.pushed:
            if os.path.exists(self.partial):
                os.unlink(self.partial)
            event(type="error", message="no frames were captured")
            return
        os.replace(self.partial, self.path)
        event(type="saved", path=self.path, seconds=round(seconds, 2), frames=self.pushed)


def main():
    os.umask(0o077)
    Gst.init(None)
    capture = (os.environ.get("SMOOTHIUM_CAPTURE") or shutil.which("smoothium-capture")
               or os.path.join(os.path.dirname(os.path.abspath(__file__)),
                               "../../../build/meson/smoothium-capture"))
    args = sys.argv[1:]
    if len(args) >= 2 and args[0] == "--capture":
        capture = args[1]
    recorder = Recorder(capture)
    loop = GLib.MainLoop()

    threads = []

    def background(function):
        def run():
            try:
                function()
            except Exception as error:
                event(type="error", message=str(error))
        thread = threading.Thread(target=run, daemon=True)
        threads.append(thread)
        thread.start()

    def quit_when_idle():
        # Standard input may close right after a start command; the recording
        # still has to finish and save before the daemon leaves.
        if any(thread.is_alive() for thread in threads) or recorder.pipeline is not None:
            GLib.timeout_add(200, quit_when_idle)
            return False
        loop.quit()
        return False

    def dispatch(line):
        try:
            command = json.loads(line)
        except ValueError:
            event(type="error", message="commands are JSON lines")
            return
        name = command.get("cmd")
        try:
            if name == "start":
                background(lambda: recorder.start(
                    command.get("path") or default_path(), command.get("audio", "system"),
                    int(command.get("fps", 30)), command.get("duration")))
            elif name == "stop":
                background(recorder.stop)
            elif name == "pause":
                recorder.pause()
            elif name == "resume":
                recorder.resume()
            elif name == "quit":
                background(recorder.stop)
                loop.quit()
            else:
                event(type="error", message=f"unknown command {name!r}")
        except Exception as error:  # the plugin must hear about every failure
            event(type="error", message=str(error))

    def read_stdin():
        for line in sys.stdin:
            GLib.idle_add(dispatch, line.strip())
        GLib.idle_add(quit_when_idle)

    threading.Thread(target=read_stdin, daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: GLib.idle_add(loop.quit))
    event(type="ready")
    loop.run()
    recorder.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
