import { checkSchedule } from './check.mjs';

// Construct another witness from an already verified proof. No graph search.
// The interactive field reserves one extra digit for adding an offset.
export function scheduleAt(problem, proof, gap) {
  if (typeof gap !== 'bigint' || gap <= -(10n ** 39n) || gap >= 10n ** 39n) {
    throw new RangeError('Enter an integer gap of at most 39 digits in nanoseconds.');
  }
  if (proof.kind === 'conflict') throw new RangeError('The measurements conflict.');

  const supplied = proof.schedules.find(s => s.gapNs === String(gap));
  let schedule = supplied;
  if (!schedule) {
    const times = new Map();
    if (proof.kind === 'unlinked') {
      // Move the side containing B as one rigid unit. No row crosses the cut.
      const fixed = new Set(proof.cut);
      const zero = proof.schedules[1].timesNs;
      for (const v of problem.nodes) {
        times.set(v, String(BigInt(zero[v]) + (fixed.has(v) ? 0n : gap)));
      }
    } else {
      const lo = BigInt(proof.minNs);
      const hi = BigInt(proof.maxNs);
      if (gap < lo || gap > hi) throw new RangeError('The gap is outside the proven interval.');
      const lower = proof.schedules[0].timesNs;
      const upper = proof.schedules.at(-1).timesNs;
      // Translation preserves differences, and the pointwise minimum
      // preserves upper bounds. A stays at 0 and B moves to the chosen gap.
      for (const v of problem.nodes) {
        const shifted = BigInt(lower[v]) + gap - lo;
        const ceiling = BigInt(upper[v]);
        times.set(v, String(shifted < ceiling ? shifted : ceiling));
      }
    }
    schedule = { gapNs: String(gap), timesNs: Object.fromEntries(times) };
  }
  checkSchedule(problem, schedule, gap);
  return schedule;
}
