import { Rect, Screen, usePersistentState, type OutputInfo } from "smoothium";
import { cornerBox, corners, defaultHotCorners, normalizeHotCorners,
  type HotCornerAction, type HotCornerConfig } from "../policy/hotCorners.js";

/**
 * Invisible corner zones per output. Moving the pointer into a corner runs
 * its configured action — by default the top-left mirrors the Super key
 * (Overview). Zones are capture-excluded shell chrome, and only 6 px
 * squares, so they never block real clicks elsewhere.
 */
export function HotCorners({outputs, blocked, onAction}: {
  outputs: readonly OutputInfo[];
  blocked: boolean;
  onAction: (action: HotCornerAction, output: string) => void;
}) {
  const [saved] = usePersistentState<HotCornerConfig>("desktop.hotCorners", defaultHotCorners);
  if (blocked) return null;
  const config = normalizeHotCorners(saved);
  return <>{outputs.map(output => {
    const zones = corners
      .map(corner => ({corner, box: cornerBox(corner, config, output.width, output.height)}))
      .filter(z => z.box !== null);
    if (!zones.length) return null;
    return <Screen key={`hot-corner:${output.name}`} output={output.name} excludeFromCapture>
      {zones.map(({corner, box}) => box && (
        <Rect key={corner} {...box} fill="transparent" cursor="default"
          onPointerEnter={() => onAction(config[corner], output.name)} />))}
    </Screen>;
  })}</>;
}
