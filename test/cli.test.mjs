import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);

function cli(args, input = '', expectedExit = 0) {
  const child = spawnSync(process.execPath, ['order.mjs', ...args], {
    cwd: root, input, encoding: 'utf8', windowsHide: true, timeout: 10_000,
  });
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  assert.equal(child.status, expectedExit, child.stderr);
  if (expectedExit === 0) {
    assert.equal(child.stderr, '');
    return child.stdout;
  }
  assert.equal(child.stdout, '');
  assert.ok(child.stderr.length < 512);
  return JSON.parse(child.stderr);
}

test('the CLI solves and verifies every example, including a real conflict result', () => {
  for (const [file, kind] of Object.entries({
    start: 'bounded', narrow: 'bounded', tie: 'bounded', reversal: 'bounded',
    isolated: 'unlinked', relay: 'bounded', conflict: 'conflict',
  })) {
    const path = 'examples/' + file + '.case';
    const proof = cli(['solve', path]);
    assert.equal(JSON.parse(proof).kind, kind);
    const receipt = JSON.parse(cli(['verify', path, '-'], proof));
    assert.equal(receipt.status, 'verified');
    assert.equal(receipt.kind, kind);
  }
});

test('standard input works for both modes and a handwritten proof file verifies', () => {
  const input = readFileSync(new URL('examples/start.case', root));
  const result = JSON.parse(cli(['solve'], input));
  assert.deepEqual([result.minNs, result.maxNs], ['-2000000', '4000000']);
  const receipt = JSON.parse(cli(['verify', '-', 'test/fixtures/tiny.json'], 'gap A B 1ns..3ns\nask A B'));
  assert.deepEqual(receipt, {
    status: 'verified', ask: ['A', 'B'], kind: 'bounded', order: 'a-first', minNs: '1', maxNs: '3',
  });
});

test('bad input, encoding, input limits and usage yield distinct short diagnostics', () => {
  assert.match(cli(['--help']), /verify/);
  assert.equal(cli([], '', 2).code, 'usage');
  assert.equal(cli(['verify', '-', '-'], '', 2).code, 'usage');
  assert.equal(cli(['solve', '-', 'extra'], '', 2).code, 'usage');
  assert.equal(cli(['solve', 'examples'], '', 2).code, 'io');
  assert.equal(cli(['solve', 'no-such.case'], '', 2).code, 'io');
  assert.equal(cli(['solve'], Buffer.from([0xc3, 0x28]), 2).code, 'encoding');
  assert.equal(cli(['solve', '-'], Buffer.alloc(65537), 2).code, 'size');
  assert.equal(cli(['solve'], '', 2).code, 'query');
  const bad = cli(['solve'], '# comment\nseen device A 1.1ns\nask A A', 2);
  assert.equal(bad.code, 'precision');
  assert.equal(bad.line, 2);
});

test('a tampered, malformed or oversized proof is rejected without echoing input', () => {
  const args = ['verify', 'examples/start.case', '-'];
  const changed = cli(['solve', 'examples/start.case']).replace('"minNs": "-2000000"', '"minNs": "0"');
  for (const bytes of [changed, 'not json', Buffer.from([0xff]), Buffer.alloc(262145)]) {
    const result = cli(args, bytes, 1);
    assert.equal(result.status, 'rejected');
    assert.equal(result.code, 'proof');
  }
});
