import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCase } from '../src/case.mjs';
import { solve } from '../src/solve.mjs';
import { verify, verifyBytes, ProofError, MAX_PROOF_BYTES } from '../src/check.mjs';
import { scheduleAt } from '../src/explore.mjs';

const encode = text => new TextEncoder().encode(text);
const wire = proof => encode(JSON.stringify(proof));
const read = name => readFileSync(new URL('../examples/' + name + '.case', import.meta.url), 'utf8');
const example = name => parseCase(read(name));

function rejectChanges(problem, changes) {
  const valid = solve(problem);
  verify(problem, valid);
  for (const change of changes) {
    const changed = structuredClone(valid);
    change(changed);
    assert.throws(() => verifyBytes(problem, wire(changed)), ProofError, String(change));
  }
}

test('each example survives compact and pretty JSON, optional BOM and CRLF', () => {
  for (const name of ['start', 'narrow', 'reversal', 'tie', 'conflict', 'isolated', 'relay']) {
    const problem = example(name);
    const proof = solve(problem);
    const pretty = '\ufeff' + JSON.stringify(proof, null, 2).replaceAll('\n', '\r\n') + '\r\n';
    for (const bytes of [wire(proof), encode(pretty)]) {
      assert.deepEqual(verifyBytes(problem, bytes), proof);
    }
  }
});

test('the verifier accepts a different valid assignment and an alternate tight proof', () => {
  const problem = parseCase('gap A B 10ns\ngap B C 0ns..10ns\ngap B A -10ns\nask A B');
  const proof = solve(problem);
  proof.schedules[0].timesNs.C = '14';
  proof.upperPath = [{ line: 3, side: 'lo', from: 'A', to: 'B', maxNs: '10' }];
  verifyBytes(problem, wire(proof));
});

test('rejects altered source facts, claims, endpoints, links and schedules', () => {
  rejectChanges(example('start'), [
    p => { p.format = 'unknown'; },
    p => { p.kind = 'unlinked'; },
    p => { p.order = 'a-first'; },
    p => { p.extra = true; },
    p => { p.ask.reverse(); },
    p => { p.rows.pop(); },
    p => { p.rows[1][3] = '497'; },
    p => { p.rows[1][1] = 'led'; },
    p => { p.minNs = '-2000001'; },
    p => { p.maxNs = '-2000001'; },
    p => { p.maxNs = 4000000; },
    p => { p.maxNs = '04'; },
    p => { p.maxNs = '9'.repeat(100_000); },
    p => { p.lowerPath.pop(); },
    p => { p.lowerPath.reverse(); },
    p => { p.lowerPath[0] = null; },
    p => { p.lowerPath[0].line = 1; },
    p => { p.lowerPath[0].side = 'unknown'; },
    p => { p.upperPath[0].from = 'wrong'; },
    p => { p.upperPath[0].to = 'wrong'; },
    p => { p.upperPath[0].maxNs = '0'; },
    p => { p.upperPath = p.lowerPath; },
    p => { p.schedules.pop(); },
    p => { p.schedules[0].gapNs = '0'; },
    p => { p.schedules[0].timesNs.green = '1'; },
    p => { p.schedules[0].timesNs.move = '0'; },
    p => { p.schedules[0].timesNs.flash = '1'; },
    p => { p.schedules[0].timesNs.flash = '-0'; },
    p => { p.schedules[0].timesNs['@cam'] = '1e0'; },
    p => { delete p.schedules[0].timesNs['@led']; },
    p => { p.schedules[0].timesNs.extra = '0'; },
    p => { p.schedules[1] = p.schedules[0]; },
    p => { p.schedules.reverse(); },
  ]);
});

test('rejects false partitions and missing or impossible unlinked witnesses', () => {
  rejectChanges(example('isolated'), [
    p => { p.cut = ['move']; },
    p => { p.cut = ['green']; },
    p => { p.cut = ['green', '@led', '@led']; },
    p => { p.cut = ['green', '@led', 'missing']; },
    p => { p.cut = ['green', '@led', 'move']; },
    p => { p.cut = []; },
    p => { p.order = 'tie'; },
    p => { p.schedules[2].timesNs.move = '2'; },
    p => { p.schedules.length = 1; },
  ]);
});

test('a cycle must be closed, simple, correctly signed and strictly negative', () => {
  rejectChanges(example('conflict'), [
    p => { p.sumNs = '1000000'; },
    p => { p.cycle.splice(0, 1); },
    p => { p.cycle = []; },
    p => { p.cycle.reverse(); },
    p => { p.cycle[0].line = 5; },
    p => { p.cycle[0].maxNs = '-1'; },
  ]);
  const impossible = parseCase('gap a a 1ns\ngap x y 1s\nask x y');
  rejectChanges(impossible, [p => { p.cycle.push(p.cycle[0]); p.sumNs = '-2'; }]);
  const possible = parseCase('gap a a 0ns\nask a a');
  const fake = solve(impossible);
  fake.ask = possible.query;
  fake.rows = solve(possible).rows;
  fake.cycle[0].maxNs = '0';
  fake.sumNs = '0';
  assert.throws(() => verify(possible, fake), ProofError);
});

test('feasible endpoints alone cannot prove that the claimed interval is tight', () => {
  const problem = parseCase('gap A B 0ns..3ns\nask A B');
  const proof = solve(problem);
  // Both 1 and 3 are attainable. This would discard the genuine tie at 0.
  proof.minNs = '1';
  proof.order = 'a-first';
  proof.schedules[0] = { gapNs: '1', timesNs: { A: '0', B: '1' } };
  assert.throws(() => verify(problem, proof), /lower bound/);
});

test('genuine row paths alone cannot prove an unattainable endpoint', () => {
  const problem = parseCase('gap A B 0ns..3ns\ngap A B 0ns..9ns\nask A B');
  const proof = solve(problem);
  // The new upper path is valid but weaker. The schedule fails on line 1.
  proof.maxNs = '9';
  proof.upperPath = [{ line: 2, side: 'hi', from: 'A', to: 'B', maxNs: '9' }];
  proof.schedules[1] = { gapNs: '9', timesNs: { A: '0', B: '9' } };
  assert.throws(() => verify(problem, proof), /schedule violates line 1/);
});

test('three valid signs alone do not prove an unbounded interval', () => {
  const problem = parseCase('gap A B -1ns..1ns\nask A B');
  const { format, ask, rows, order, schedules } = solve(problem);
  const fake = { format, ask, rows, order, schedules, kind: 'unlinked', cut: ['A'] };
  assert.throws(() => verify(problem, fake), /crosses the partition/);
});

test('proofs bind even unused rows and check assignments outside the queried component', () => {
  const text = 'gap A B 1ns\ngap X Y 0ns..10ns\nask A B';
  const problem = parseCase(text);
  const proof = solve(problem);
  const changed = parseCase(text.replace('10ns', '11ns'));
  assert.throws(() => verify(changed, proof), ProofError);
  rejectChanges(problem, [p => { p.schedules[0].timesNs.X = '1000'; }]);
  verify(parseCase(text.replace('1ns', '0.001us') + '  # equivalent'), proof);
});

test('malformed, deeply nested, noncanonical and oversized proof bytes fail safely', () => {
  const problem = example('start');
  const json = JSON.stringify(solve(problem));
  const tooMuch = json.padEnd(MAX_PROOF_BYTES + 1);
  verifyBytes(problem, encode(tooMuch.slice(0, -1)));
  for (const text of [
    '', 'null', '[]', '{}', 'true', '1e9999', '"bounded"', '{bad',
    '['.repeat(100_000) + ']'.repeat(100_000), '\ufeff\ufeff' + json, tooMuch,
    json.replace('{', '{"kind":"conflict",'),
    json.replace('{', '{"__proto__":{},'),
    json.replace('"line":', '"line":1,"line":'),
    json.replace('"line":', '"\\u006cine":'),
    json.replace(/"line":(\d+)/, '"line":$1.00000000000000001'),
    json.replace(/"line":(\d+)/, '"line":$1e0'),
  ]) assert.throws(() => verifyBytes(problem, encode(text)), ProofError);
  assert.throws(() => verifyBytes(problem, Uint8Array.of(0xff)), ProofError);
});

test('a long proof with 512 rows, 128 nodes and three schedules still fits the wire bound', () => {
  const long = i => ('e' + i).padEnd(32, 'z');
  const time = '9'.repeat(24) + 's';
  const lines = Array.from({ length: 512 }, (_, i) =>
    'gap ' + long(i % 127) + ' ' + long(i % 127 + 1) + ' -' + time + '..' + time);
  const problem = parseCase(lines.join('\n') + '\nask ' + long(0) + ' ' + long(127));
  const proof = solve(problem);
  assert.equal(proof.schedules.length, 3);
  assert.equal(proof.lowerPath.length, 127);
  assert.equal(proof.upperPath.length, 127);
  const bytes = encode(JSON.stringify(proof, null, 2));
  assert.ok(bytes.length <= MAX_PROOF_BYTES);
  verifyBytes(problem, bytes);
});

test('arbitrary interior witnesses and independent component translations are exact', () => {
  const linked = example('start');
  const proof = solve(linked);
  for (const gap of [-2000000n, -1999999n, -1n, 0n, 1234567n, 3999999n, 4000000n]) {
    const s = scheduleAt(linked, proof, gap);
    assert.equal(s.timesNs.move, String(gap));
  }
  for (const gap of [-2000001n, 4000001n, 0, '0', 10n ** 39n]) {
    assert.throws(() => scheduleAt(linked, proof, gap), RangeError);
  }
  const isolated = example('isolated');
  const disjoint = solve(isolated);
  for (const gap of [10n ** 39n - 1n, 1n - 10n ** 39n]) {
    const s = scheduleAt(isolated, disjoint, gap);
    assert.equal(s.timesNs.move, String(gap));
    assert.equal(BigInt(s.timesNs.move) - BigInt(s.timesNs['@cam']), 1010000000n);
  }
  const conflict = example('conflict');
  assert.throws(() => scheduleAt(conflict, solve(conflict), 0n), RangeError);
});
