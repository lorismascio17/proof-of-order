import { parseTime } from '../src/case.mjs';

export const examples = [
  ['start', 'Shared flash', 'Two clocks recorded a flash. One also recorded a green light, the other the first movement. Which came first?'],
  ['narrow', 'A second reading', 'One extra observation pins the flash to 500 ms on the light controller. The clocks now have just one possible offset.'],
  ['reversal', 'One nanosecond apart', 'The press appears first in the log. A common mark lets us compare the two timestamps exactly.'],
  ['relay', 'Three clocks in a chain', 'A pulse and a click link three instruments. An independent elapsed time limits the gap further.'],
  ['tie', 'Same instant', 'Two readings coincide on a clock that has counted far beyond the safe integer range of ordinary JavaScript numbers.'],
  ['isolated', 'No shared event', 'Neither instrument saw an event recorded by the other. The difference between their zero points is unconstrained.'],
  ['conflict', 'Conflicting intervals', 'The first two intervals take at least 17 ms together. Compare that with the direct measurement on line 4.'],
];

export function formatNs(value, showPlus = false) {
  const ns = BigInt(value);
  const sign = ns < 0n ? '−' : showPlus && ns > 0n ? '+' : '';
  const mag = ns < 0n ? -ns : ns;
  const [factor, unit] = mag >= 1_000_000_000n ? [1_000_000_000n, 's']
    : mag >= 1_000_000n ? [1_000_000n, 'ms']
      : mag >= 1_000n ? [1_000n, 'us'] : [1n, 'ns'];
  const whole = mag / factor;
  const fraction = String(factor + mag % factor).slice(1).replace(/0+$/, '');
  return sign + whole + (fraction ? '.' + fraction : '') + '\u202f' + unit;
}

export function readGap(text) {
  if (text.length > 64) throw new RangeError('Use at most 39 integer digits in nanoseconds.');
  const word = text.trim().replace(/^−/, '-');
  const raw = /^([+-]?(?:0|[1-9][0-9]{0,38}))(?:ns)?$/.exec(word);
  return raw ? BigInt(raw[1]) : parseTime(word);
}

export function describe(proof) {
  const [a, b] = proof.ask;
  if (proof.kind === 'conflict') {
    return ['The measurements conflict.', 'No timeline can satisfy all the rows, even outside the question.'];
  }
  if (proof.kind === 'unlinked') {
    return ['No shared time reference.', 'Every integer gap is possible. The three examples below are one nanosecond apart.'];
  }
  const descriptions = {
    'a-first': [a + ' comes first.', b + ' must follow in every possible timeline.'],
    'b-first': [b + ' comes first.', a + ' must follow in every possible timeline.'],
    'tie': [a === b ? 'The same event.' : 'The events coincide.', 'The gap is exactly zero on the nanosecond grid.'],
    'a-first-or-tie': [a + ' comes first or ties.', b + ' cannot occur earlier.'],
    'b-first-or-tie': [b + ' comes first or ties.', a + ' cannot occur earlier.'],
    'any': ['Either event could be first.', 'A tie also fits. Both ends of the interval are attainable.'],
  };
  return descriptions[proof.order];
}

// Use integer arithmetic even for the graphic. Only the marker positions
// are rounded down, to millionths of a percent. Labels retain every digit.
export function positions(gaps) {
  let left = 0n;
  let right = 0n;
  for (const gap of gaps) {
    if (gap < left) left = gap;
    if (gap > right) right = gap;
  }
  return value => {
    if (left === right) return '50%';
    const units = 5_000_000n + (value - left) * 90_000_000n / (right - left);
    return String(units).slice(0, -6) + '.' + String(units).slice(-6) + '%';
  };
}
