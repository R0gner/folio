/** Most labels that fit the axis without crowding at its narrow upper end. */
const MAX_TICKS = 7;

export interface LogAxis {
  min: number;
  max: number;
  ticks: number[];
}

/**
 * Range and round labels of a logarithmic value axis for the given values; null without a positive one, as zero
 * and below have no place on it. ECharts alone labels only powers of the base, so most prices got one or none.
 */
export function logAxis(values: readonly (number | null)[]): LogAxis | null {
  let low = Infinity;
  let high = 0;
  for (const v of values) {
    if (v === null || v <= 0) continue;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  if (high === 0) return null;
  const pad = Math.max(1.005, (high / low) ** 0.05);
  const min = low / pad;
  const max = high * pad;
  return { min, max, ticks: max / min < 8 ? evenTicks(min, max) : decadeTicks(min, max) };
}

/** Narrow range: evenly spaced round values, like a linear axis. */
function evenTicks(min: number, max: number): number[] {
  const rough = (max - min) / 5;
  const power = Math.floor(Math.log10(rough));
  const factor = [1, 2, 2.5, 5, 10].find((f) => f * 10 ** power >= rough) ?? 10;
  const ticks: number[] = [];
  for (let i = Math.ceil(min / (factor * 10 ** power)); i * factor * 10 ** power <= max; i += 1) ticks.push(round(i * factor, power));
  return ticks;
}

/** Wide range: 1, 2, 5, 10, 20, 50 ..., or only (every n-th) power of ten when those are too many. */
function decadeTicks(min: number, max: number): number[] {
  const first = Math.floor(Math.log10(min));
  const last = Math.ceil(Math.log10(max));
  const build = (factors: number[], every: number) => {
    const ticks: number[] = [];
    for (let power = first; power <= last; power += every) {
      for (const f of factors) ticks.push(round(f, power));
    }
    return ticks.filter((v) => v >= min && v <= max);
  };
  const fine = build([1, 2, 5], 1);
  return fine.length <= MAX_TICKS ? fine : build([1], Math.ceil((last - first) / MAX_TICKS));
}

/** `factor * 10^power` without binary noise (0.30000000000000004). */
function round(factor: number, power: number): number {
  return Number(`${factor}e${power}`);
}
