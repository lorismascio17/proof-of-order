import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCase } from '../src/case.mjs';
import { solve } from '../src/solve.mjs';
import { verify } from '../src/check.mjs';
import { scheduleAt } from '../src/explore.mjs';

// A = 0 by translation. The AB and AC rows force B and C into this
// five-point grid, so direct substitution covers every feasible assignment.
const grid = [-2n, -1n, 0n, 1n, 2n];
const intervals = grid.flatMap(lo => grid.filter(hi => hi >= lo).map(hi => [lo, hi]));
const fits = ([lo, hi], delta) => lo <= delta && delta <= hi;
const range = pair => pair.join('ns..') + 'ns';

function enumerate(ab, bc, ac) {
  const possible = new Set();
  for (const b of grid) {
    for (const c of grid) {
      if (fits(ab, b) && fits(bc, c - b) && fits(ac, c)) possible.add(b);
    }
  }
  return [...possible];
}

function orderFromValues(gaps) {
  const flags = [gaps.some(g => g < 0n), gaps.includes(0n), gaps.some(g => g > 0n)];
  return {
    'true,false,false': 'b-first',
    'true,true,false': 'b-first-or-tie',
    'true,true,true': 'any',
    'false,true,false': 'tie',
    'false,true,true': 'a-first-or-tie',
    'false,false,true': 'a-first',
  }[flags.join()];
}

test('all 3,375 closed-interval triangles agree with direct substitution', t => {
  const counts = new Map();
  let total = 0;
  for (const ab of intervals) for (const bc of intervals) for (const ac of intervals) {
    const text = [
      'gap A B ' + range(ab),
      'gap B C ' + range(bc),
      'gap A C ' + range(ac),
      'ask A B',
    ].join('\n');
    const gaps = enumerate(ab, bc, ac);
    const problem = parseCase(text);
    const proof = verify(problem, solve(problem));
    const category = gaps.length ? orderFromValues(gaps) : 'conflict';
    counts.set(category, (counts.get(category) ?? 0) + 1);
    total++;
    if (!gaps.length) {
      assert.equal(proof.kind, 'conflict', text);
      continue;
    }
    assert.equal(proof.kind, 'bounded', text);
    assert.equal(proof.order, category, text);
    assert.equal(proof.minNs, String(gaps.at(0)), text);
    assert.equal(proof.maxNs, String(gaps.at(-1)), text);
    assert.equal(BigInt(gaps.length), gaps.at(-1) - gaps[0] + 1n, text);
    for (const gap of gaps) {
      const { gapNs, timesNs } = scheduleAt(problem, proof, gap);
      assert.equal(gapNs, String(gap), text);
      const b = BigInt(timesNs.B);
      const c = BigInt(timesNs.C);
      assert.equal(timesNs.A, '0', text);
      assert.equal(gapNs, timesNs.B, text);
      assert.ok(fits(ab, b) && fits(bc, c - b) && fits(ac, c), text);
    }
  }
  assert.equal(total, 3375);
  assert.equal(counts.size, 7);
  t.diagnostic(JSON.stringify(Object.fromEntries(counts)));
});
