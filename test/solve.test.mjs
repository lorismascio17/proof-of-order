import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCase } from '../src/case.mjs';
import { solve } from '../src/solve.mjs';

const read = name => readFileSync(new URL('../examples/' + name + '.case', import.meta.url), 'utf8');
const answer = text => solve(parseCase(text));

test('a shared flash allows either order, a sharper reading fixes it, a bad one conflicts', () => {
  const flexible = answer(read('start'));
  assert.equal(flexible.order, 'any');
  assert.deepEqual(flexible.schedules.map(s => s.gapNs), ['-2000000', '0', '4000000']);
  const narrow = answer(read('narrow'));
  assert.equal(narrow.order, 'a-first');
  assert.equal(narrow.minNs, '1000000');
  assert.equal(narrow.maxNs, '1000000');
  const inconsistent = answer(read('start') + '\nseen led flash 504ms');
  assert.equal(inconsistent.kind, 'conflict');
  assert.equal(inconsistent.sumNs, '-1000000');
});

test('the other five examples include a one-nanosecond reversal and a redundant row', () => {
  const relay = answer(read('relay'));
  assert.deepEqual([relay.minNs, relay.maxNs], ['10000000', '12000000']);
  assert.equal(relay.lowerPath.length, 1);
  assert.equal(relay.upperPath.length, 6);
  const reversal = answer(read('reversal'));
  assert.deepEqual([reversal.order, reversal.minNs, reversal.maxNs], ['b-first', '-1', '-1']);
  const tie = answer(read('tie'));
  assert.deepEqual([tie.order, tie.minNs, tie.maxNs], ['tie', '0', '0']);
  assert.equal(tie.schedules[0].timesNs['@log'], '-90071992547409920001');
  const conflict = answer(read('conflict'));
  assert.deepEqual(conflict.cycle.map(s => s.line).sort(), [2, 3, 4]);
  assert.equal(conflict.sumNs, '-1000000');
  const isolated = answer(read('isolated'));
  assert.equal(isolated.kind, 'unlinked');
  assert.deepEqual(isolated.cut, ['@led', 'green']);
  assert.deepEqual(isolated.schedules.map(s => s.gapNs), ['-1', '0', '1']);
});

test('global infeasibility takes precedence over a solved or an unlinked question', () => {
  for (const prefix of [read('relay'), read('isolated')]) {
    const proof = answer(prefix + '\ngap x y 1s\ngap x y 1ns\ngap y z 20ms');
    assert.equal(proof.kind, 'conflict');
    assert.equal(proof.sumNs, '-999999999');
    assert.equal(proof.cycle.length, 2);
    assert.ok(proof.cycle.every(arc => arc.from === 'x' || arc.from === 'y'));
  }
});

test('self-questions have empty proof paths, self-contradictions have a single arc', () => {
  const tie = answer('gap A A -1ns..0ns\nask A A');
  assert.deepEqual([tie.minNs, tie.maxNs, tie.lowerPath, tie.upperPath], ['0', '0', [], []]);
  assert.deepEqual(tie.schedules, [{ gapNs: '0', timesNs: { A: '0' } }]);
  for (const time of ['1ns', '-1ns']) {
    const impossible = answer('gap A A ' + time + '\nask A A');
    assert.equal(impossible.cycle.length, 1);
    assert.equal(impossible.sumNs, '-1');
  }
});

test('proof paths use a shortest chain of tight rows even when zero loops are available', () => {
  const proof = answer('gap A B 1ns\ngap B C 2ns\ngap C A -3ns\ngap C C 0ns\nask A C');
  assert.deepEqual(proof.lowerPath.map(s => s.line), [3]);
  assert.deepEqual(proof.upperPath.map(s => s.line), [3]);
});

test('a reversed 127-edge chain accumulates more digits than any individual time', () => {
  const limb = '9'.repeat(24) + '.999999999s';
  const lines = Array.from({ length: 127 }, (_, i) => 'gap e' + i + ' e' + (i + 1) + ' ' + limb);
  const proof = answer(lines.reverse().join('\n') + '\nask e0 e127');
  const expected = String(127n * (10n ** 33n - 1n));
  assert.deepEqual([proof.minNs, proof.maxNs], [expected, expected]);
  assert.equal(proof.lowerPath.length, 127);
  assert.equal(proof.upperPath.length, 127);
  assert.equal(proof.schedules[0].timesNs.e127, expected);
});

test('clock and event names can shadow built-in properties without changing arithmetic', () => {
  const proof = answer('seen constructor constructor 2ns\nseen constructor toString 7ns\nask constructor toString');
  assert.deepEqual(proof.schedules[0].timesNs, { '@constructor': '-2', constructor: '0', toString: '5' });
});
