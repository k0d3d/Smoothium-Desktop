#!/usr/bin/python3
"""The desktop recorder's engine.

Takes a ScreenCast session from the desktop portal, consumes the stream with
`smoothium-capture`, and encodes it to a file with GStreamer while mixing the
system's monitor output and the microphone.

Commands are JSON lines on standard input; events are JSON lines on standard
output:

    {"cmd":"start","path":"...","audio":"system|mic|both|none",
     "fps":30,"duration":5,"source":"monitor|window","countdown":3,
     "encoder":"auto|software|hardware",
     "region":{"x":0,"y":0,"width":640,"height":480}}
    {"cmd":"stop"}
    {"cmd":"export","path":"...mp4","format":"webm|gif","start":0,"end":12}
    {"cmd":"pause"} / {"cmd":"resume"}
    {"cmd":"quit"}

    {"type":"ready"}
    {"type":"picker"}                       the SharePicker is waiting
    {"type":"started","path":...,"width":...,"height":...}
    {"type":"paused"} / {"type":"resumed"}
    {"type":"saved","path":...,"seconds":...,"frames":...}
    {"type":"exporting","format":...} / {"type":"exported","path":...,"format":...}
    {"type":"error","message":...}

The compositor's ScreenCast backend asks the desktop which source to share, so
Start waits for the person to pick one in the SharePicker. Frames are fed to the
encoder on the session clock, so audio and video stay together.
"""

import json
import os
import math
import queue
import shutil
import signal
import struct
import subprocess
import sys
import threading
import time
import uuid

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
    return os.path.join(default_directory(), f"Smoothium-{stamp}-{uuid.uuid4().hex[:8]}.mp4")


class Cancelled(Exception):
    pass


class Portal:
    """A ScreenCast session with the desktop portal."""

    def __init__(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self.sender = self.bus.get_unique_name()[1:].replace(".", "_")
        self.tokens = 0
        self.session = None
        self.cancel = threading.Event()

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
            deadline = time.monotonic() + 120
            while "code" not in box and time.monotonic() < deadline:
                if self.cancel.is_set():
                    raise Cancelled()
                context.iteration(False)
                time.sleep(0.01)
        finally:
            self.bus.signal_unsubscribe(subscription)
            if "code" not in box:
                try:
                    self.bus.call_sync(PORTAL, path, REQUEST, "Close", None, None,
                                       Gio.DBusCallFlags.NONE, 2000, None)
                except GLib.Error:
                    pass
        if "code" not in box:
            raise RuntimeError(f"{method} did not answer")
        if box["code"] == 1:
            raise Cancelled()
        if box["code"] != 0:
            raise RuntimeError(f"{method} failed ({box['code']})")
        return box["results"]

    def pick(self, cursor_mode=2, source="monitor"):
        """Run the picker and return (node id, width, height)."""
        results = self._call("CreateSession", "(a{sv})", (),
                             {"session_handle_token": GLib.Variant("s", self._token("session"))})
        self.session = results["session_handle"]
        self._call("SelectSources", "(oa{sv})", (self.session,), {
            "types": GLib.Variant("u", 2 if source == "window" else 1),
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
        self.cancel = threading.Event()
        self.lock = threading.RLock()
        self.failure = None
        self.watcher = None
        self.eos = threading.Event()
        self.finished = threading.Event()
        self.fps = 30
        self.last_pts = None
        self.duration = None
        self.owns_partial = False
        self.last_frame_at = None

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
                self._link(first, second)
            self._link(branch[-1], mixer)
        caps = self._element("capsfilter")
        caps.set_property("caps", Gst.Caps.from_string("audio/x-raw,rate=48000,channels=2"))
        tail = [self._element("audioresample"), self._element("queue"), caps,
                self._element("level", interval=100 * Gst.MSECOND),
                self._element("avenc_aac")]
        elements += tail
        for first, second in zip([mixer] + tail, tail):
            self._link(first, second)
        return elements

    @staticmethod
    def _link(first, second):
        if not first.link(second):
            raise RuntimeError(f"could not link {first.get_name()} to {second.get_name()}")

    HARDWARE_ENCODERS = ("vaapih264enc", "nvh264enc", "qsvh264enc")

    @staticmethod
    def _hardware_encoder():
        for name in Recorder.HARDWARE_ENCODERS:
            if Gst.ElementFactory.find(name):
                return name
        return None

    def _choose_encoder(self, mode):
        """Return (factory, properties, warning) for MODE."""
        software = ("x264enc", {"speed_preset": "ultrafast", "tune": "zerolatency",
                                "key_int_max": 60}, None)
        if mode == "software":
            return software
        hardware = self._hardware_encoder()
        if hardware:
            return hardware, {}, None
        if mode == "hardware":
            raise RuntimeError("no hardware H.264 encoder (VA-API/NVENC/QSV) is available")
        return ("x264enc", software[1], "no hardware encoder available, using x264enc (software)")

    @staticmethod
    def _validate_region(region):
        if region is None:
            return None
        if not isinstance(region, dict) or set(region) != {"x", "y", "width", "height"}:
            raise ValueError("region must have x, y, width and height")
        values = []
        for key in ("x", "y", "width", "height"):
            value = region[key]
            if not isinstance(value, int) or isinstance(value, bool):
                raise ValueError("region values must be integers")
            values.append(value)
        x, y, width, height = values
        if x < 0 or y < 0 or width < 2 or height < 2:
            raise ValueError("region must lie inside the stream and be at least 2x2")
        return x, y, width, height

    def start(self, path, audio="system", fps=30, duration=None, source="monitor",
              countdown=0, region=None, encoder="auto"):
        with self.lock:
            if self.pipeline or self.portal:
                raise RuntimeError("already recording")
            if not isinstance(fps, int) or isinstance(fps, bool) or not 15 <= fps <= 60:
                raise ValueError("fps must be an integer from 15 to 60")
            if audio not in ("none", "system", "mic", "both"):
                raise ValueError("unknown audio source")
            if source not in ("monitor", "window"):
                raise ValueError("unknown capture source")
            if encoder not in ("auto", "software", "hardware"):
                raise ValueError("unknown encoder")
            if not isinstance(countdown, int) or isinstance(countdown, bool) or not 0 <= countdown <= 10:
                raise ValueError("countdown must be from 0 to 10 seconds")
            if duration is not None and (not isinstance(duration, (int, float))
                                        or isinstance(duration, bool)
                                        or not math.isfinite(duration) or duration <= 0):
                raise ValueError("duration must be positive")
            region = self._validate_region(region)
            if os.path.lexists(path):
                raise FileExistsError(path)
            self.stopping = False
            self.failure = None
            self.pushed = 0
            self.paused_at = None
            self.paused_total = 0.0
            self.last_pts = None
            self.last_frame_at = None
            self.started_at = None
            self.fps = fps
            self.duration = duration
            self.owns_partial = False
            self.eos.clear()
            self.finished.clear()
            try:
                self._start(path, audio, fps, source, countdown, region, encoder)
            except Exception:
                self.stopping = True
                self._cleanup()
                if self.owns_partial and self.partial and os.path.exists(self.partial):
                    os.unlink(self.partial)
                self.owns_partial = False
                self.cancel.clear()
                raise

    def _start(self, path, audio, fps, source, countdown, region=None, encoder="auto"):
        if self.cancel.is_set():
            raise Cancelled()
        if self.pipeline:
            raise RuntimeError("already recording")
        self.path = path
        self.partial = os.path.join(os.path.dirname(path) or ".",
                                    f".{os.path.basename(path)}.part")
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        self.portal = Portal()
        self.portal.cancel = self.cancel
        node, width, height = self.portal.pick(source=source)
        if not 0 < width <= 3840 or not 0 < height <= 2160:
            raise RuntimeError("unsupported stream dimensions (maximum 3840×2160)")
        if region is not None:
            rx, ry, rw, rh = region
            if rx + rw > width or ry + rh > height:
                raise RuntimeError("region lies outside the captured stream")
        for remaining in range(countdown, 0, -1):
            event(type="countdown", seconds=remaining)
            if self.cancel.wait(1):
                raise Cancelled()
        if self.cancel.is_set():
            raise Cancelled()
        encoder_factory, encoder_props, encoder_warning = self._choose_encoder(encoder)
        if encoder_warning:
            event(type="warning", message=encoder_warning)
        # Reserve privately without truncating another recording or stale recovery file.
        fd = os.open(self.partial, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        os.close(fd)
        self.owns_partial = True

        self.pipeline = Gst.Pipeline.new("recorder")
        self.appsrc = self._element(
            "appsrc", format=Gst.Format.TIME, is_live=True, do_timestamp=False,
            caps=Gst.Caps.from_string(
                f"video/x-raw,format=RGBA,width={width},height={height},framerate={fps}/1"),
            max_bytes=8 * 1024 * 1024, block=True)
        compatible = self._element("capsfilter", caps=Gst.Caps.from_string("video/x-raw,format=I420"))
        if region is not None:
            rx, ry, rw, rh = region
            crop = {"left": rx, "top": ry,
                    "right": width - rx - rw + (rw % 2),
                    "bottom": height - ry - rh + (rh % 2)}
            out_width, out_height = rw - (rw % 2), rh - (rh % 2)
        else:
            crop = {"right": -(width % 2), "bottom": -(height % 2)}
            out_width, out_height = width, height
        video = [self.appsrc, self._element("queue"),
                 self._element("videobox", **crop),
                 self._element("videoconvert"), compatible,
                 self._element(encoder_factory, **encoder_props),
                 self._element("h264parse")]
        mux = self._element("mp4mux", name="mux")
        sink = self._element("filesink", location=self.partial, sync=False)
        self._link(mux, sink)
        for first, second in zip(video, video[1:]):
            if not first.link(second):
                raise RuntimeError(f"could not link {first.get_name()} to {second.get_name()}")
        self._link(video[-1], mux)
        audio_elements = self._audio(audio)
        if audio_elements:
            self._link(audio_elements[-1], mux)

        self.capture_process = subprocess.Popen(
            [self.capture, "--target", str(node)],
            stdout=subprocess.PIPE, stderr=None, bufsize=0)
        self.started_at = time.monotonic()
        if self.pipeline.set_state(Gst.State.PLAYING) == Gst.StateChangeReturn.FAILURE:
            raise RuntimeError("the encoder did not start")
        self.watcher = threading.Thread(target=self._watch_bus, daemon=True)
        self.watcher.start()
        self.reader = threading.Thread(target=self._read, args=(width, height), daemon=True)
        self.reader.start()
        event(type="started", path=path, width=out_width, height=out_height, node=node,
              encoder=encoder_factory, audio=audio,
              region=list(region) if region else None)

    def _watch_bus(self):
        bus = self.pipeline.get_bus() if self.pipeline else None
        while bus and not self.finished.is_set():
            message = bus.timed_pop_filtered(200 * Gst.MSECOND,
                                             Gst.MessageType.ERROR | Gst.MessageType.WARNING |
                                             Gst.MessageType.EOS | Gst.MessageType.ELEMENT)
            if message is None:
                continue
            if message.type == Gst.MessageType.ERROR:
                error, debug = message.parse_error()
                self.failure = f"{error.message} {debug or ''}".strip()
                self.eos.set()
                break
            elif message.type == Gst.MessageType.EOS:
                self.eos.set()
                break
            elif message.type == Gst.MessageType.ELEMENT:
                structure = message.get_structure()
                if structure and structure.get_name() == "level":
                    peaks = structure.get_value("peak") or []
                    linear = [10 ** (db / 20) for db in peaks if db > -100]
                    if linear:
                        event(type="level", peak=round(max(0.0, min(1.0, max(linear))), 3))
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
        while not self.stopping:
            header = self._read_exact(stream, HEADER_SIZE)
            if header is None:
                break
            magic, w, h, stride, format_, _pts = struct.unpack("<IIIIIQ", header)
            if magic != MAGIC or w != width or h != height or stride != width * 4 or format_ != 11:
                self.failure = "invalid capture frame header"
                break
            frame = self._read_exact(stream, size)
            if frame is None:
                break
            self.last_frame_at = time.monotonic()
            self._push(frame)
        if not self.stopping and not self.failure:
            self.failure = "capture stream ended unexpectedly"

    def _push(self, frame):
        if not self.appsrc or self.stopping or self.paused_at is not None:
            return
        buffer = Gst.Buffer.new_wrapped(frame)
        # The session clock, shared with the audio sources, keeps them together.
        clock = self.pipeline.get_clock()
        if clock is None:
            return
        pts = max(0, clock.get_time() - self.pipeline.get_base_time())
        if self.last_pts is not None and pts - self.last_pts < Gst.SECOND / self.fps:
            return
        buffer.pts = buffer.dts = pts
        buffer.duration = int(Gst.SECOND / self.fps)
        result = self.appsrc.emit("push-buffer", buffer)
        if result != Gst.FlowReturn.OK:
            if not self.stopping:
                self.failure = f"encoder rejected frame: {result.value_nick}"
            return
        self.last_pts = pts
        self.pushed += 1

    def elapsed(self):
        if self.started_at is None:
            return 0
        return max(0, (self.paused_at or time.monotonic()) - self.started_at - self.paused_total)

    def tick(self):
        if (self.pipeline and self.started_at is not None and
                time.monotonic() - (self.last_frame_at or self.started_at) > 15):
            self.failure = "capture source stopped delivering frames"
        if self.pipeline and (self.failure or
                              (self.duration is not None and self.elapsed() >= self.duration)):
            self.stop()

    def export_recording(self, path, format_, start=0, end=None):
        """Export (optionally trimmed) WebM/GIF beside PATH; returns the new file."""
        if format_ not in ("webm", "gif"):
            raise ValueError("export format must be webm or gif")
        for label, value in (("start", start), ("end", end)):
            if value is not None and (not isinstance(value, (int, float))
                                      or isinstance(value, bool)
                                      or not math.isfinite(value) or value < 0):
                raise ValueError(f"export {label} must be a non-negative number")
        if end is not None and end <= start:
            raise ValueError("export end must be after start")
        if not isinstance(path, str) or not os.path.isfile(path):
            raise FileNotFoundError(path)
        with self.lock:
            if self.pipeline:
                raise RuntimeError("stop recording before exporting")
            ffmpeg = shutil.which("ffmpeg")
            if not ffmpeg:
                raise RuntimeError("ffmpeg is required to export recordings")
            stem, _ = os.path.splitext(path)
            output = f"{stem}.{format_}"
            suffix = 1
            while os.path.lexists(output):
                output = f"{stem}-{suffix}.{format_}"
                suffix += 1
            event(type="exporting", format=format_)
            command = [ffmpeg, "-hide_banner", "-loglevel", "error",
                       "-ss", str(start), "-i", path]
            if end is not None:
                command += ["-t", str(end - start)]
            if format_ == "webm":
                command += ["-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "30",
                            "-c:a", "libopus", "-y", output]
            else:
                command += ["-vf", "fps=12,scale='min(480,iw)':-2:flags=lanczos",
                            "-an", "-loop", "0", "-y", output]
            try:
                result = subprocess.run(command, capture_output=True, text=True, timeout=600)
            except subprocess.TimeoutExpired:
                raise RuntimeError("export timed out")
            if result.returncode != 0:
                if os.path.exists(output):
                    os.unlink(output)
                detail = (result.stderr or "").strip().splitlines()
                raise RuntimeError(f"export failed: {detail[-1] if detail else 'ffmpeg error'}")
            event(type="exported", path=output, format=format_)
            return output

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
        with self.lock:
            self._stop()

    def _stop(self):
        if not self.pipeline or self.stopping:
            self.cancel.clear()
            return
        seconds = self.elapsed()
        if self.paused_at is not None:
            self.resume()
        self.stopping = True
        event(type="saving")
        # The reader must be drained before EOS so no buffer follows it.
        if self.capture_process:
            self.capture_process.terminate()
            try:
                self.capture_process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.capture_process.kill()
                self.capture_process.wait()
        if self.reader:
            self.reader.join(timeout=3)
        # End the whole pipeline: live audio sources never end on their own.
        if not self.failure:
            if not self.pipeline.send_event(Gst.Event.new_eos()) or not self.eos.wait(8):
                self.failure = "encoder did not finalize before the deadline"
        self._cleanup()
        if self.failure or not self.pushed:
            if not self.pushed and os.path.exists(self.partial):
                os.unlink(self.partial)
            event(type="error", message=self.failure or "no frames were captured",
                  partial=self.partial if os.path.exists(self.partial) else None)
            self.cancel.clear()
            return
        # link is atomic and refuses to replace an existing destination.
        try:
            with open(self.partial, "rb") as file:
                os.fsync(file.fileno())
            os.link(self.partial, self.path)
            os.unlink(self.partial)
        except OSError as error:
            event(type="error", message=str(error), partial=self.partial)
            self.cancel.clear()
            return
        self.owns_partial = False
        self.cancel.clear()
        event(type="saved", path=self.path, seconds=round(seconds, 2), frames=self.pushed)

    def _cleanup(self):
        self.finished.set()
        if self.pipeline:
            self.pipeline.set_state(Gst.State.NULL)
        if self.capture_process:
            if self.capture_process.poll() is None:
                self.capture_process.terminate()
                try:
                    self.capture_process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    self.capture_process.kill()
                    self.capture_process.wait()
            if self.reader:
                self.reader.join(timeout=3)
            self.capture_process.stdout.close()
        if self.watcher:
            self.watcher.join(timeout=1)
        if self.portal:
            self.portal.close()
        self.pipeline = self.appsrc = self.capture_process = self.portal = None
        self.reader = self.watcher = None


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
    commands = queue.Queue()

    def dispatch(line):
        command = json.loads(line)
        if not isinstance(command, dict):
            raise ValueError("commands must be JSON objects")
        name = command.get("cmd")
        if name == "start":
            recorder.start(
                command.get("path") or default_path(), command.get("audio", "system"),
                command.get("fps", 30), command.get("duration"),
                command.get("source", "monitor"), command.get("countdown", 0),
                command.get("region"), command.get("encoder", "auto"))
        elif name == "export":
            recorder.export_recording(command.get("path"), command.get("format"),
                                      command.get("start", 0), command.get("end"))
        elif name == "stop":
            recorder.stop()
        elif name == "pause":
            recorder.pause()
        elif name == "resume":
            recorder.resume()
        elif name == "quit":
            recorder.stop()
            return False
        else:
            raise ValueError(f"unknown command {name!r}")
        return True

    def submit(line):
        try:
            command = json.loads(line)
            if isinstance(command, dict) and command.get("cmd") in ("stop", "quit"):
                recorder.cancel.set()
        except ValueError:
            pass
        commands.put(line)

    def read_stdin():
        for line in sys.stdin:
            submit(line.strip())
        # Closing the controller must finalize the recording, never orphan it.
        submit('{"cmd":"quit"}')

    threading.Thread(target=read_stdin, daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: submit('{"cmd":"quit"}'))
    signal.signal(signal.SIGINT, lambda *_: submit('{"cmd":"quit"}'))
    event(type="ready")
    try:
        while True:
            try:
                line = commands.get(timeout=0.1)
            except queue.Empty:
                recorder.tick()
                continue
            try:
                if dispatch(line) is False:
                    break
            except Cancelled:
                event(type="cancelled")
            except Exception as error:
                event(type="error", message=str(error))
            recorder.tick()
    finally:
        recorder.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
