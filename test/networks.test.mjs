import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCase } from '../src/case.mjs';
import { solve } from '../src/solve.mjs';
import { verify } from '../src/check.mjs';
import { scheduleAt } from '../src/explore.mjs';

// Fixed seeds make every counterexample replayable. Numbers are only used
// as indices and for the generator. All times and differences are BigInts.
function generator(seed) {
  let state = seed;
  return size => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % size;
  };
}

function measurement(from, to, lo, hi) {
  const prefix = from.startsWith('@') ? 'seen ' + from.slice(1) : 'gap ' + from;
  return [prefix, to, lo + 'ns..' + hi + 'ns'].join(' ');
}

function checked(text) {
  const problem = parseCase(text);
  return verify(problem, solve(problem));
}

const axis = [-2n, -1n, 0n, 1n, 2n];

// A is fixed to zero and the four anchors below force every other time
// into the five-point grid. Enumerate clock origins as well as events.
function allGaps(extra) {
  const gaps = new Set();
  for (const B of axis) for (const C of axis) {
    for (const cam of axis) for (const led of axis) {
      const t = { A: 0n, B, C, '@cam': cam, '@led': led };
      if (extra.every(([from, to, lo, hi]) => {
        const d = t[to] - t[from];
        return lo <= d && d <= hi;
      })) gaps.add(C - B);
    }
  }
  return [...gaps].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

test('256 seeded two-clock networks agree with 160,000 direct assignments', t => {
  const draw = generator(212026);
  const event = () => ['A', 'B', 'C'][draw(3)];
  const clock = () => ['@cam', '@led'][draw(2)];
  const anchors = ['gap A B -2ns..2ns', 'gap A C -2ns..2ns',
    'seen cam A -2ns..2ns', 'seen led A -2ns..2ns'];
  let conflicts = 0;
  let feasible = 0;
  for (let i = 0; i < 256; i++) {
    const extra = Array.from({ length: 1 + draw(6) }, () => {
      const lo = BigInt(draw(9)) - 4n;
      const hi = lo + BigInt(draw(6));
      return [draw(3) ? clock() : event(), event(), lo, hi];
    });
    const text = [...anchors, ...extra.map(row => measurement(...row)), 'ask B C'].join('\n');
    const actual = allGaps(extra);
    const problem = parseCase(text);
    const proof = verify(problem, solve(problem));
    if (!actual.length) {
      assert.equal(proof.kind, 'conflict', text);
      conflicts++;
      continue;
    }
    feasible++;
    assert.equal(proof.kind, 'bounded', text);
    assert.deepEqual([proof.minNs, proof.maxNs], [String(actual[0]), String(actual.at(-1))], text);
    assert.equal(BigInt(actual.length), actual.at(-1) - actual[0] + 1n, text);
    for (const gap of actual) scheduleAt(problem, proof, gap);
  }
  assert.ok(conflicts && feasible);
  t.diagnostic('Consistent ' + feasible + ', conflicting ' + conflicts);
});

function generated(draw) {
  const events = Array.from({ length: 4 + draw(17) }, (_, i) => 'E' + i);
  const clocks = ['@x', '@y', '@z'];
  const times = new Map([...events, ...clocks].map(name => [name, BigInt(draw(100_000)) - 50_000n]));
  const rows = [];
  function add(from, to) {
    const gap = times.get(to) - times.get(from);
    rows.push([from, to, gap - BigInt(draw(10)), gap + BigInt(draw(10))]);
  }
  for (let i = 1; i < events.length; i++) add(events[i - 1], events[i]);
  for (const event of events) {
    for (const clock of clocks) add(clock, event);
    add(event, events[draw(events.length)]);
  }
  return { rows, last: events.at(-1), actual: times.get(events.at(-1)) - times.get('E0') };
}

function shuffle(items, draw) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

test('200 larger networks preserve bounds under equivalent changes, reverse under query swap', () => {
  const draw = generator(0x5eed1234);
  const shifts = new Map([['@x', -(10n ** 22n)], ['@y', 10n ** 23n], ['@z', -201n]]);
  for (let i = 0; i < 200; i++) {
    const { rows, last, actual } = generated(draw);
    const ask = 'ask E0 ' + last;
    const lines = rows.map(row => measurement(...row));
    const text = [...lines, 'seen spare unrelated 63ns', ask].join('\n');
    const original = checked(text);
    assert.equal(original.kind, 'bounded', text);
    assert.ok(BigInt(original.minNs) <= actual && actual <= BigInt(original.maxNs), text);

    const translated = rows.map(([from, to, lo, hi]) => shifts.has(from)
      ? measurement(from, to, lo + shifts.get(from), hi + shifts.get(from))
      : measurement(to, from, -hi, -lo));
    translated.push(ask, translated[0], translated[0]);
    const changed = checked(shuffle(translated, draw).join('\r\n'));
    for (const key of ['kind', 'order', 'minNs', 'maxNs']) assert.equal(changed[key], original[key], text);
    const swapped = checked([...lines, 'ask ' + last + ' E0'].join('\n'));
    assert.equal(swapped.minNs, String(-BigInt(original.maxNs)), text);
    assert.equal(swapped.maxNs, String(-BigInt(original.minNs)), text);
    const exact = measurement('E0', last, actual, actual);
    const off = measurement(last, 'E0', 1n - actual, 1n - actual);
    const narrowed = checked(text + '\n' + exact);
    assert.deepEqual([narrowed.minNs, narrowed.maxNs], [String(actual), String(actual)], text);
    assert.equal(checked(text + '\n' + exact + '\n' + off).kind, 'conflict', text);
  }
});

test('one nanosecond breaks a full 128-node cycle and every selected row is necessary', () => {
  const distance = 10n ** 21n;
  const chain = Array.from({ length: 127 }, (_, i) => measurement('e' + i, 'e' + (i + 1), distance, distance));
  const closure = 1n - 127n * distance;
  const lines = [...chain, measurement('e127', 'e0', closure, closure)];
  const text = [...lines, ...lines, ...lines, ...lines, 'ask e0 e1'].join('\n');
  const problem = parseCase(text);
  const proof = verify(problem, solve(problem));
  assert.equal(proof.kind, 'conflict');
  assert.equal(proof.sumNs, '-1');
  assert.equal(proof.cycle.length, 128);
  assert.equal(new Set(proof.cycle.map(s => s.line)).size, 128);

  // Deleting any one selected row leaves a chain. Build times by adding
  // its arc bounds, then substitute them into each original interval.
  for (let i = 0; i < proof.cycle.length; i++) {
    const path = [...proof.cycle.slice(i + 1), ...proof.cycle.slice(0, i)];
    const times = new Map([[path[0].from, 0n]]);
    for (const step of path) times.set(step.to, times.get(step.from) + BigInt(step.maxNs));
    for (const step of path) {
      const { from, to, lo, hi } = problem.rows[step.line - 1];
      const delta = times.get(to) - times.get(from);
      assert.ok(lo <= delta && delta <= hi);
    }
  }
});
