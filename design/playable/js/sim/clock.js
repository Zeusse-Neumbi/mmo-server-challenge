// Tide clock helpers. One period (a Tide) is 60 s = 1,200 engine ticks at
// 20 Hz. Everything is derived from an integer tick count; there is no wall
// clock anywhere in the simulation.
//
//   periodTick   0..39     surfing      "Surfacing"   0–2 s
//                40..899    open         "Open water"  2–45 s
//                900..999   lastcall     "Last call"   45–50 s
//                1000..1199 hush         "The Hush"    50–60 s
// Tidebook lock tick = 1000 (books close at exactly t = 50.0 s).
// secondsToTurn(tick) = ceil((1200 - periodTick) / 20), so periodTick 0 -> 60.

export const TICK_HZ = 20;
export const TICK_MS = 50;
export const TICKS_PER_SECOND = 20;
export const PERIOD_TICKS = 1200;
export const SURFACING_END_TICK = 40;
export const OPEN_END_TICK = 900;
export const LOCK_TICK = 1000;
export const STAND_BY_TICK = 1140;

export const PHASES = Object.freeze(['surfacing', 'open', 'lastcall', 'hush']);

export const PHASE_LABELS = Object.freeze({
  surfacing: 'Surfacing',
  open: 'Open water',
  lastcall: 'Last call',
  hush: 'The Hush',
});

export function periodOf(tick) {
  return Math.floor(tick / PERIOD_TICKS);
}

export function tickInPeriod(tick) {
  const r = tick % PERIOD_TICKS;
  return r < 0 ? r + PERIOD_TICKS : r;
}

export function phaseAtTickInPeriod(periodTick) {
  if (periodTick < SURFACING_END_TICK) return 'surfacing';
  if (periodTick < OPEN_END_TICK) return 'open';
  if (periodTick < LOCK_TICK) return 'lastcall';
  return 'hush';
}

export function phaseAt(tick) {
  return phaseAtTickInPeriod(tickInPeriod(tick));
}

export function phaseLabel(phase) {
  return PHASE_LABELS[phase] || PHASES[0];
}

/** Whole seconds until the next Turn (60 at the first tick of a period). */
export function secondsToTurn(tick) {
  const periodTick = tickInPeriod(tick);
  return Math.ceil((PERIOD_TICKS - periodTick) / TICKS_PER_SECOND);
}

/** Seconds elapsed in the current period (float, periodTick / 20). */
export function secondsIntoPeriod(tick) {
  return tickInPeriod(tick) / TICKS_PER_SECOND;
}

/** Convert a duration in milliseconds to whole ticks (at least 1). */
export function msToTicks(ms, hz = TICK_HZ) {
  return Math.max(1, Math.ceil((ms * hz) / 1000));
}
