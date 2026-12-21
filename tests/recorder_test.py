"""Recorder regressions using real GStreamer and a deterministic frame producer."""
import importlib.util
import io
import json
import math
import os
from pathlib import Path
import tempfile
import subprocess
import array
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("recorder", ROOT / "desktop/system/helpers/recorderd.py")
engine = importlib.util.module_from_spec(spec)
spec.loader.exec_module(engine)
engine.Gst.init(None)
REAL_PORTAL = engine.Portal


class Portal:
    size = (64, 48)

    def pick(self, **_):
        return 1, Portal.size[0], Portal.size[1]

    def close(self):
        pass


class RecorderTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix="recorder-", dir="/tmp/opencode")
        self.root = Path(self.directory.name)
        self.capture = self.root / "capture"
        Portal.size = (64, 48)
        self.write_producer(64, 48)
        self.events = []
        self.patches = [patch.object(engine, "Portal", Portal),
                        patch.object(engine, "event", lambda **fields: self.events.append(fields))]
        for item in self.patches:
            item.start()
        self.recorder = engine.Recorder(str(self.capture))

    def write_producer(self, width, height):
        self.capture.write_text(f"""#!/usr/bin/python3
import struct, sys, time
W, H = {width}, {height}
for n in range(1000):
    sys.stdout.buffer.write(struct.pack('<IIIIIQ', 0x53434150, W, H, W*4, 11, n*33333))
    sys.stdout.buffer.write(bytes([n%256, 80, 190, 255])*W*H)
    sys.stdout.buffer.flush()
    time.sleep(1/30)
""")
        self.capture.chmod(0o700)

    def tearDown(self):
        self.recorder.stop()
        for item in self.patches:
            item.stop()
        self.directory.cleanup()

    def record(self, name):
        self.recorder.start(str(self.root / name), audio="none", fps=15)
        time.sleep(0.5)
        self.recorder.stop()

    def test_two_recordings_have_independent_state(self):
        self.record("one.mp4")
        self.record("two.mp4")
        saved = [e for e in self.events if e["type"] == "saved"]
        self.assertEqual(len(saved), 2)
        self.assertTrue((self.root / "two.mp4").stat().st_size > 1000)
        self.assertGreater(saved[1]["frames"], 0)
        probe = json.loads(subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(self.root / "two.mp4")]))
        self.assertEqual(probe["streams"][0]["pix_fmt"], "yuv420p")

    def test_invalid_options_are_rejected_before_opening_portal(self):
        for options in ({"fps": 0}, {"fps": 61}, {"audio": "bogus"}, {"duration": -1}):
            with self.subTest(options=options):
                with self.assertRaises(ValueError):
                    self.recorder.start(str(self.root / "invalid.mp4"), **options)

    def test_existing_destination_is_never_overwritten(self):
        destination = self.root / "existing.mp4"
        destination.write_bytes(b"keep this recording")
        with self.assertRaises(FileExistsError):
            self.recorder.start(str(destination), audio="none")
        self.assertEqual(destination.read_bytes(), b"keep this recording")

    def test_partial_reads_are_reassembled(self):
        class Fragments(io.BytesIO):
            def read(self, size):
                return super().read(min(size, 3))
        self.assertEqual(engine.Recorder._read_exact(Fragments(b"abcdefgh"), 8), b"abcdefgh")
        self.assertIsNone(engine.Recorder._read_exact(Fragments(b"abc"), 8))

    def test_capture_failure_never_reports_saved(self):
        self.capture.write_text("#!/bin/sh\nexit 1\n")
        self.recorder.start(str(self.root / "failed.mp4"), audio="none")
        time.sleep(0.5)
        self.recorder.stop()
        self.assertFalse(any(e["type"] == "saved" for e in self.events))
        self.assertTrue(any(e["type"] == "error" for e in self.events))
        self.assertIsNone(self.recorder.pipeline)

    def test_malformed_format_is_rejected(self):
        text = self.capture.read_text().replace(", 11,", ", 12,")
        self.capture.write_text(text)
        self.record("malformed.mp4")
        self.assertFalse(any(e["type"] == "saved" for e in self.events))
        self.assertTrue(any(e["type"] == "error" for e in self.events))

    def test_stop_while_paused_finalizes(self):
        self.recorder.start(str(self.root / "paused.mp4"), audio="none")
        time.sleep(0.5)
        self.recorder.pause()
        time.sleep(0.3)
        self.recorder.stop()
        saved = [e for e in self.events if e["type"] == "saved"]
        self.assertEqual(len(saved), 1)
        self.assertLess(saved[0]["seconds"], 0.75)

    def test_finalization_timeout_keeps_partial_and_never_publishes(self):
        self.recorder.start(str(self.root / "timeout.mp4"), audio="none")
        time.sleep(0.3)
        with patch.object(self.recorder.eos, "wait", return_value=False):
            self.recorder.stop()
        self.assertFalse((self.root / "timeout.mp4").exists())
        self.assertTrue((self.root / ".timeout.mp4.part").exists())
        self.assertFalse(any(e["type"] == "saved" for e in self.events))

    def test_silent_capture_is_stopped_by_watchdog(self):
        self.capture.write_text("#!/usr/bin/python3\nimport time\ntime.sleep(60)\n")
        self.recorder.start(str(self.root / "silent.mp4"), audio="none")
        self.recorder.started_at -= 20
        self.recorder.tick()
        self.assertIsNone(self.recorder.pipeline)
        self.assertTrue(any(e["type"] == "error" for e in self.events))

    def test_start_failure_closes_portal_and_allows_retry(self):
        self.recorder.capture = str(self.root / "missing")
        with self.assertRaises(FileNotFoundError):
            self.recorder.start(str(self.root / "failed.mp4"), audio="none")
        self.assertIsNone(self.recorder.pipeline)
        self.assertIsNone(self.recorder.portal)
        self.recorder.capture = str(self.capture)
        self.record("retry.mp4")
        self.assertTrue(any(e["type"] == "saved" for e in self.events))

    def test_countdown_cancel_cleans_up_without_recording(self):
        import threading
        timer = threading.Timer(0.1, self.recorder.cancel.set)
        timer.start()
        try:
            with self.assertRaises(engine.Cancelled):
                self.recorder.start(str(self.root / "cancel.mp4"), audio="none", countdown=3)
        finally:
            timer.join()
        self.assertIsNone(self.recorder.portal)
        self.assertFalse((self.root / ".cancel.mp4.part").exists())

    def test_both_audio_sources_are_audible_and_pause_stays_in_sync(self):
        original = self.recorder._element

        def synthetic(factory, **properties):
            if factory == "pulsesrc":
                frequency = 440 if properties["device"] == "@DEFAULT_MONITOR@" else 880
                return original("audiotestsrc", is_live=True, freq=frequency, volume=0.2)
            return original(factory, **properties)

        destination = self.root / "mixed.mp4"
        with patch.object(self.recorder, "_element", side_effect=synthetic):
            self.recorder.start(str(destination), audio="both")
            time.sleep(1.2)
            self.recorder.pause()
            time.sleep(0.8)
            self.recorder.resume()
            time.sleep(0.8)
            self.recorder.stop()
        levels = [e for e in self.events if e["type"] == "level"]
        self.assertTrue(levels, self.events)
        self.assertTrue(any(e["peak"] > 0.05 for e in levels), levels[:3])
        probe = json.loads(subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(destination)]))
        streams = {s["codec_type"]: s for s in probe["streams"]}
        self.assertLess(abs(float(streams["audio"]["duration"]) -
                            float(streams["video"]["duration"])), 0.3)
        self.assertLess(float(streams["video"]["duration"]), 2.4)
        samples = array.array("f", subprocess.check_output(
            ["ffmpeg", "-v", "error", "-i", str(destination), "-vn", "-ac", "1",
             "-ar", "4800", "-f", "f32le", "-"]))
        # Each independent source must survive the mixer and AAC encoding.
        samples = samples[2400:4800]
        for hz in (440, 880):
            magnitude = abs(sum(sample * complex(math.cos(2*math.pi*hz*i/4800),
                                                 math.sin(2*math.pi*hz*i/4800))
                                for i, sample in enumerate(samples))) / len(samples)
            self.assertGreater(magnitude, 0.03, (hz, magnitude))


    def probe_video(self, name):
        probe = json.loads(subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(self.root / name)]))
        return probe["streams"][0]

    def test_region_is_cropped_to_validated_pixels(self):
        self.recorder.start(str(self.root / "region.mp4"), audio="none", fps=15,
                            region={"x": 8, "y": 6, "width": 31, "height": 21})
        time.sleep(0.5)
        self.recorder.stop()
        video = self.probe_video("region.mp4")
        self.assertEqual((video["width"], video["height"]), (30, 20))
        started = [e for e in self.events if e["type"] == "started"][0]
        self.assertEqual((started["width"], started["height"]), (30, 20))

    def test_invalid_region_is_rejected(self):
        for region in ({"x": -1, "y": 0, "width": 10, "height": 10},
                       {"x": 0, "y": 0, "width": 0, "height": 10},
                       {"x": 0, "y": 0, "width": 1.5, "height": 10}, "nope"):
            with self.subTest(region=region):
                with self.assertRaises(ValueError):
                    self.recorder.start(str(self.root / "badregion.mp4"), audio="none", region=region)

    def test_region_outside_stream_is_rejected_after_pick(self):
        with self.assertRaises(RuntimeError):
            self.recorder.start(str(self.root / "outside.mp4"), audio="none",
                                region={"x": 60, "y": 0, "width": 10, "height": 10})
        self.assertIsNone(self.recorder.portal)

    def test_odd_dimensions_encode_even_output(self):
        Portal.size = (63, 47)
        self.write_producer(63, 47)
        self.record("odd.mp4")
        video = self.probe_video("odd.mp4")
        self.assertEqual(video["width"] % 2, 0)
        self.assertEqual(video["height"] % 2, 0)
        self.assertEqual(video["pix_fmt"], "yuv420p")

    def test_window_source_requests_window_types(self):
        seen = {}
        portal = object.__new__(REAL_PORTAL)
        portal.tokens = 0
        portal.session = None
        portal.cancel = __import__("threading").Event()

        def call(method, fmt, args, options):
            if method == "CreateSession":
                return {"session_handle": "/session/1"}
            if method == "SelectSources":
                seen["types"] = options["types"].unpack()
            if method == "Start":
                return {"streams": [(7, {"size": (800, 600)})]}
            return {}

        portal._call = call
        self.assertEqual(portal.pick(source="window"), (7, 800, 600))
        self.assertEqual(seen["types"], 2)
        portal.pick(source="monitor")
        self.assertEqual(seen["types"], 1)

    def test_bool_duration_and_countdown_are_rejected(self):
        for options in ({"duration": True}, {"countdown": True}, {"fps": 30.0}):
            with self.subTest(options=options):
                with self.assertRaises(ValueError):
                    self.recorder.start(str(self.root / "bool.mp4"), audio="none", **options)


    def test_invalid_encoder_is_rejected(self):
        with self.assertRaises(ValueError):
            self.recorder.start(str(self.root / "badenc.mp4"), audio="none", encoder="bogus")

    def test_auto_encoder_falls_back_with_warning(self):
        self.recorder.start(str(self.root / "auto.mp4"), audio="none", encoder="auto")
        time.sleep(0.4)
        self.recorder.stop()
        self.assertTrue((self.root / "auto.mp4").exists())
        if engine.Recorder._hardware_encoder() is None:
            self.assertTrue(any(e["type"] == "warning" and "x264" in e["message"]
                                for e in self.events), self.events)

    def test_explicit_hardware_without_hardware_errors_cleanly(self):
        if engine.Recorder._hardware_encoder() is not None:
            self.skipTest("hardware encoder present")
        with self.assertRaises(RuntimeError):
            self.recorder.start(str(self.root / "hw.mp4"), audio="none", encoder="hardware")
        self.assertIsNone(self.recorder.pipeline)
        self.assertIsNone(self.recorder.portal)

    def test_exports_webm_and_trimmed_gif(self):
        self.record("source.mp4")
        source = self.root / "source.mp4"
        webm = self.recorder.export_recording(str(source), "webm")
        probe = json.loads(subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", webm]))
        self.assertEqual(probe["streams"][0]["codec_name"], "vp9")
        gif = self.recorder.export_recording(str(source), "gif", start=0.1, end=0.6)
        probe = json.loads(subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", gif]))
        self.assertEqual(probe["streams"][0]["codec_name"], "gif")
        self.assertLessEqual(probe["streams"][0]["width"], 480)
        self.assertLess(float(probe["format"]["duration"]), 0.9)
        self.assertTrue(any(e["type"] == "exported" for e in self.events))

    def test_export_validates_inputs(self):
        self.record("source2.mp4")
        source = str(self.root / "source2.mp4")
        with self.assertRaises(ValueError):
            self.recorder.export_recording(source, "avi")
        with self.assertRaises(FileNotFoundError):
            self.recorder.export_recording(str(self.root / "missing.mp4"), "webm")
        with self.assertRaises(ValueError):
            self.recorder.export_recording(source, "gif", start=1, end=0.5)


if __name__ == "__main__":
    unittest.main()
