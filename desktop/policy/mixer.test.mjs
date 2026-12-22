import test from "node:test";
import assert from "node:assert/strict";
import { audioNodes } from "./mixer.ts";

test("mixer includes Bluetooth filter routes, separates playback from capture and converts linear gain", () => {
  const graph = ["Audio/Source", "Stream/Output/Audio", "Stream/Input/Audio", "Audio/Sink", "Video/Source"].map(
    (kind, id) => ({
      id,
      type: "PipeWire:Interface:Node",
      info: {
        props: { "media.class": kind, "node.description": "Headset" },
        params: { Props: [{ channelVolumes: [0.125, 0.125], mute: true }] },
      },
    }),
  );
  const nodes = audioNodes(graph, "id 3, type Node", "id 0, type Node");
  assert.deepEqual(
    nodes.map((n) => [n.kind, n.active, n.volume, n.muted]),
    [
      ["Input", true, 0.5, true],
      ["Applications", false, 0.5, true],
      ["Output", true, 0.5, true],
    ],
  );
});

test("mixer selects Bluetooth smart-loopback device nodes (for wpctl set-default) and reads real volume from internal driver", () => {
  const node = (id, mediaClass, props, volume = 0.5, mute = false) => ({
    id,
    type: "PipeWire:Interface:Node",
    info: {
      props: { "media.class": mediaClass, "node.description": "kora strom", ...props },
      params: { Props: [{ channelVolumes: [volume * volume * volume], mute }] },
    },
  });
  const graph = [
    node(46, "Audio/Source/Internal", { "node.name": "bluez_input.4C_72_74_A0_14_E8.0" }, 0.64),
    node(
      173,
      "Audio/Source",
      {
        "node.name": "bluez_input.4C:72:74:A0:14:E8",
        "bluez5.loopback": true,
        "filter.smart": true,
        "node.group": "loopback-1",
        "node.driver-id": 46,
      },
      1,
    ),
    node(175, "Audio/Sink/Internal", { "node.name": "bluez_output.4C_72_74_A0_14_E8.1" }, 0.87),
    node(
      176,
      "Audio/Sink",
      {
        "node.name": "bluez_output.4C:72:74:A0:14:E8",
        "filter.smart": true,
        "node.group": "loopback-2",
        "node.driver-id": 175,
      },
      1,
    ),
  ];
  const nodes = audioNodes(graph, "id 176, type Node", "id 173, type Node");
  assert.deepEqual(
    nodes.map((n) => [n.id, n.nodeName, n.kind, n.active]),
    [
      ["173", "bluez_input.4C:72:74:A0:14:E8", "Input", true],
      ["176", "bluez_output.4C:72:74:A0:14:E8", "Output", true],
    ],
  );
  assert.ok(Math.abs(nodes[0].volume - 0.64) < 0.001);
  assert.ok(Math.abs(nodes[1].volume - 0.87) < 0.001);
});

test("internal-only endpoints are never emitted as unselectable devices", () => {
  const graph = [
    {
      id: 87,
      type: "PipeWire:Interface:Node",
      info: {
        props: { "media.class": "Audio/Sink/Internal", "node.description": "Phone", "node.name": "bluez_output.x.1" },
        params: { Props: [{ channelVolumes: [0.25], mute: false }] },
      },
    },
  ];
  const nodes = audioNodes(graph, "id 0, type Node", "id 0, type Node");
  assert.deepEqual(nodes, []);
});
