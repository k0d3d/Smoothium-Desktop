import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMicrophones } from "./microphones.ts";

const status = `PipeWire 'pipewire-0'
Audio
 ├─ Devices:
 │      51. Radeon High Definition Audio Controller [alsa]
 ├─ Sinks:
 │  *   35. Ryzen HD Audio Controller Analog Stereo [vol: 0.67]
 ├─ Sources:
 │  *   47. Ryzen HD Audio Controller Analog Stereo [vol: 0.00 MUTED]
 │      48. USB Microphone [vol: 0.80]
 ├─ Filters:
 │
 └─ Streams:
        66. hex
             68. input_FL        < ALC269VC Analog:capture_FL	[active]
Video
 ├─ Sources:
 │      90. Camera
`;

test("microphones come from the audio sources, default first", () => {
  assert.deepEqual(parseMicrophones(status), [
    {id: "47", name: "Ryzen HD Audio Controller Analog Stereo", muted: true, default: true},
    {id: "48", name: "USB Microphone", muted: false, default: false},
  ]);
});

test("a status without audio sources is empty", () => {
  assert.deepEqual(parseMicrophones("Video\n ├─ Sources:\n │  90. Camera\n"), []);
});
