import { Rect, Screen, useKeyboardGrab, useOutputs } from "smoothium";

export default function InputProbe() {
  const outputs = useOutputs().filter(output => output.enabled);
  useKeyboardGrab(({key, text, pressed, modifiers}) => {
    if (pressed) console.info(`[input-probe] key ${key} ${JSON.stringify(text)} ${modifiers.join(",")}`);
  });
  return <>{outputs.map(output => <Screen key={output.name} output={output.name}>
    <Rect width={output.width} height={output.height} fill="#101014"
      onPointerDown={e => console.info(`[input-probe] down ${e.button} ${Math.round(e.x)} ${Math.round(e.y)}`)}
      onPointerUp={e => console.info(`[input-probe] up ${e.button}`)}
      onWheel={e => console.info(`[input-probe] wheel ${e.delta}`)}/>
  </Screen>)}</>;
}
