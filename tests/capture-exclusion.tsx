import { useEffect } from "react";
import { writeFileSync } from "node:fs";
import { Rect, Screen, screenshot, useOutputs } from "smoothium";

export default function CaptureExclusion() {
  const outputs = useOutputs();
  useEffect(() => {
    if (!outputs.length) return;
    const timer = setTimeout(async () => {
      try {
        const image = await screenshot({output:outputs[0].name});
        const offset = (100 * image.width + 100) * 4;
        const pixel = [...image.pixels.subarray(offset, offset + 4)];
        if (pixel[1] < 200 || pixel[0] > 30) throw Error(`excluded overlay leaked: ${pixel}`);
        writeFileSync(`${process.env.SMOOTHIUM_TEST_SCRATCH}/excluded.ok`, "green");
      } catch (error) { console.error("[exclusion]", error); }
    }, 1500);
    return () => clearTimeout(timer);
  }, [outputs.length]);
  return <>
    <Screen><Rect width={1024} height={768} fill="#00ff00" /></Screen>
    <Screen excludeFromCapture>
      <Rect width={1024} height={768} fill="#ff0000">
        <Rect x={50} y={50} width={200} height={200} fill="#0000ff" />
      </Rect>
    </Screen>
  </>;
}
