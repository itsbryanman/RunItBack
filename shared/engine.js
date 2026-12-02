export const SIM_VERSION = "catch-v1";
export const CHALLENGE_VERSION = "tower-01";
export const TICK_RATE = 60;
export const IMPACT_TICK = 360;
export const INPUT = Object.freeze({ LEFT: -1, NEUTRAL: 0, RIGHT: 1 });
export const RULES = Object.freeze({
  targetX: 0,
  catchHalfWidth: 150,
  maxCatchSpeed: 6,
  acceleration: 2,
  maxSpeed: 18,
  neutralDrag: 1,
  startX: 690,
  startVx: -1
});

export function initialState() {
  return { tick: 0, x: RULES.startX, vx: RULES.startVx, terminal: false, outcome: null };
}

function towardZero(value, amount) {
  return value > 0 ? Math.max(0, value - amount) : Math.min(0, value + amount);
}

export function step(previous, rawInput = INPUT.NEUTRAL) {
  if (previous.terminal) return { ...previous };
  const input = rawInput === INPUT.LEFT || rawInput === INPUT.RIGHT ? rawInput : INPUT.NEUTRAL;
  let vx = previous.vx;
  if (input === INPUT.NEUTRAL) vx = towardZero(vx, RULES.neutralDrag);
  else vx = Math.max(-RULES.maxSpeed, Math.min(RULES.maxSpeed, vx + input * RULES.acceleration));
  const x = previous.x + vx;
  const tick = previous.tick + 1;
  if (tick < IMPACT_TICK) return { tick, x, vx, terminal: false, outcome: null };
  const offset = x - RULES.targetX;
  const caught = Math.abs(offset) <= RULES.catchHalfWidth && Math.abs(vx) <= RULES.maxCatchSpeed;
  const reason = caught ? "caught" : Math.abs(offset) > RULES.catchHalfWidth
    ? (offset < 0 ? "too-far-left" : "too-far-right")
    : "sliding-too-fast";
  return { tick, x, vx, terminal: true, outcome: { caught, reason, offset, speed: Math.abs(vx) } };
}

export function canonicalStates() {
  const states = [initialState()];
  while (!states.at(-1).terminal) states.push(step(states.at(-1), INPUT.NEUTRAL));
  return states;
}

const CANONICAL = canonicalStates();
export function canonicalStateAt(tick) {
  const safe = Math.max(0, Math.min(IMPACT_TICK, Math.trunc(tick)));
  return { ...CANONICAL[safe], outcome: CANONICAL[safe].outcome ? { ...CANONICAL[safe].outcome } : null };
}

export function normalizeInputs(takeoverTick, values) {
  const max = IMPACT_TICK - takeoverTick;
  return Array.from({ length: Math.min(max, values.length) }, (_, index) => {
    const value = Number(values[index]);
    return value === INPUT.LEFT || value === INPUT.RIGHT ? value : INPUT.NEUTRAL;
  });
}

export function simulateAttempt(takeoverTick, rawInputs) {
  if (!Number.isInteger(takeoverTick) || takeoverTick < 0 || takeoverTick >= IMPACT_TICK) throw new RangeError("Invalid takeover tick");
  const inputs = normalizeInputs(takeoverTick, rawInputs);
  let state = canonicalStateAt(takeoverTick);
  let firstEffectiveTick = null;
  const states = [state];
  for (let tick = takeoverTick; tick < IMPACT_TICK; tick++) {
    const input = inputs[tick - takeoverTick] ?? INPUT.NEUTRAL;
    const next = step(state, input);
    if (firstEffectiveTick === null) {
      const canonicalNext = CANONICAL[tick + 1];
      if (next.x !== canonicalNext.x || next.vx !== canonicalNext.vx) firstEffectiveTick = tick;
    }
    state = next;
    states.push(state);
  }
  return {
    simulationVersion: SIM_VERSION,
    challengeVersion: CHALLENGE_VERSION,
    takeoverTick,
    inputs,
    firstEffectiveTick,
    terminalTick: state.tick,
    outcome: state.outcome,
    scoreTicks: state.outcome?.caught ? IMPACT_TICK - firstEffectiveTick : null,
    states
  };
}

export function encodeRle(inputs) {
  if (!inputs.length) return [];
  const runs = [];
  let value = inputs[0], count = 1;
  for (let index = 1; index < inputs.length; index++) {
    if (inputs[index] === value && count < 65535) count++;
    else runs.push([value, count]), value = inputs[index], count = 1;
  }
  runs.push([value, count]);
  return runs;
}

export function decodeRle(runs, limit = IMPACT_TICK) {
  if (!Array.isArray(runs) || runs.length > limit) throw new TypeError("Invalid input log");
  const values = [];
  for (const run of runs) {
    if (!Array.isArray(run) || run.length !== 2) throw new TypeError("Invalid input run");
    const [value, count] = run;
    if (![INPUT.LEFT, INPUT.NEUTRAL, INPUT.RIGHT].includes(value) || !Number.isInteger(count) || count < 1 || count > limit) throw new TypeError("Invalid input run");
    if (values.length + count > limit) throw new RangeError("Input log too long");
    for (let index = 0; index < count; index++) values.push(value);
  }
  return values;
}

export function formatScore(scoreTicks) {
  return `${(scoreTicks / TICK_RATE).toFixed(2)} s`;
}
