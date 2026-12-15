/** Wheel-notch accumulator shared by desktop and overview bindings. */

export interface WheelStepState {
  total: number;
  until: number;
}

export interface WheelStepEvent {
  delta: number;
  discrete?: number;
  source?: string;
  orientation?: string;
}

export function wheelState(): WheelStepState {
  return { total: 0, until: 0 };
}

/**
 * Turn a stream of wheel events into discrete workspace directions.
 * Mouse wheels report 120 units per notch in `discrete`; high-resolution
 * wheels and touchpads accumulate `delta` until one notch is reached.
 * The cooldown stops a fast flick from crossing many workspaces at once.
 */
export function wheelDirections(
  state: WheelStepState,
  event: WheelStepEvent,
  now: number,
  cooldown = 70,
): (-1 | 1)[] {
  if (event.orientation === "horizontal") return [];
  const units = event.discrete || event.delta;
  if (!units) return [];
  if (Math.sign(units) !== Math.sign(state.total)) state.total = 0;
  state.total += units;
  const notches = Math.trunc(state.total / 120);
  state.total %= 120;
  const directions: (-1 | 1)[] = [];
  for (let i = 0; i < Math.abs(notches); i++) {
    if (now < state.until) continue;
    state.until = now + cooldown;
    directions.push(notches > 0 ? 1 : -1);
  }
  return directions;
}
