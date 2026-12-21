import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CaseError, parseCase, readCaseBytes, parseTime } from '../src/case.mjs';

const valid = 'gap A B 1ns\nask A B';
const bytes = text => new TextEncoder().encode(text);

function rejects(input, code, line) {
  assert.throws(() => parseCase(input), error =>
    error instanceof CaseError && error.code === code && error.line === line);
}

test('times stay exact across all units and above the safe Number range', () => {
  const values = [
    ['0s', 0n], ['-0ns', 0n], ['+0.0us', 0n],
    ['+3.1ms', 3_100_000n], ['-2.000001ms', -2_000_001n],
    ['-0.007us', -7n], ['+0.000000001s', 1n],
    ['9007199254740993ns', 9_007_199_254_740_993n],
    ['-' + '9'.repeat(24) + '.999999999s', 1n - 10n ** 33n],
  ];
  for (const [word, expected] of values) assert.equal(parseTime(word), expected);
  const { rows } = parseCase('gap A B -1s..-0.001us\nask A B');
  assert.deepEqual(rows, [{ line: 1, from: 'A', to: 'B', lo: -1_000_000_000n, hi: -1n }]);
});

test('rejects partial numbers, implicit units, exponents, rounding and ambiguous ranges', () => {
  const badTimes = [
    '1', '00ns', '01s', '+00.1s', '.1s', '1.s', '1.0ns', '0.0000us',
    '0.0000001ms', '0.0000000000s', '1usx', '1µs', '2MS', '0x10ns',
    '1e3ms', 'NaNms', '∞s', '-Infinitys', '--1s', '+-2s', '⁺2s',
    '٢s', '2,5s', '1_000ms', '1ns..', '..2ns', '1ns...2ns',
    '1ns..2ns..3ns', '2ms..1999us', '1'.repeat(25) + 'ns',
  ];
  for (const time of badTimes) {
    assert.throws(() => parseCase('gap A B ' + time + '\nask A B'), CaseError, time);
  }
  rejects('gap A B 1ns .. 2ns', 'arity', 1);
  rejects('gap A B 1ns..-1ms', 'range', 1);
  rejects('gap A B 0.0000us', 'precision', 1);
});

test('strict grammar with exactly one question and two measured events', () => {
  for (const text of ['', ' \t \r\n', '# only a comment', 'gap A B 1ns']) rejects(text, 'query');
  for (const text of ['seen A B', 'gap A', 'ask A B 1ns', 'gap A B 1ns 2ns']) rejects(text, 'arity', 1);
  rejects('ask A B\r\rseen A B 1s', 'unknown', 1);
  rejects('ask a B\ngap A B 1s', 'unknown', 1);
  rejects(valid + '\nask A A', 'query', 3);
  rejects('\n\nSEEN A B 1s', 'command', 3);
  rejects('gap\u00a0A B 1ns', 'command', 1);
  rejects('gap A B 1ns\nask A B\u00a0', 'name', 2);
});

test('clock namespaces, repeated reads and legal property names remain distinct', () => {
  const parsed = parseCase('ask constructor toString\nseen constructor constructor 2ns\n' +
    'gap constructor toString -1ns\ngap constructor toString -1ns\nseen valueOf hasOwnProperty 5s');
  assert.deepEqual(parsed.nodes, ['@constructor', 'constructor', 'toString', '@valueOf', 'hasOwnProperty']);
  assert.equal(parsed.rows.length, 4);
  const maxName = 'z-A_9' + 'x'.repeat(27);
  parseCase('gap ' + maxName + ' B 1s\nask B B');
  for (const word of ['_A', '-A', '1a', 'é', 'а', 'a.', '@cam', 'a/b', '__proto__', maxName + 'x']) {
    rejects('gap ' + word + ' B 1ns', 'name', 1);
  }
});

test('one leading BOM, Unicode comments, tabs and all three newline forms', () => {
  const text = '\ufeff# 漢字 🎞️\r\n \task\tA B\r\tgap\tA B\t0s..0ns#résumé\n';
  const decoded = readCaseBytes(bytes(text));
  assert.equal(decoded, text);
  assert.deepEqual(parseCase(decoded).rows, [{ line: 3, from: 'A', to: 'B', lo: 0n, hi: 0n }]);
  rejects('\ufeff\ufeff' + valid, 'character', 1);
  rejects(valid + '\n#\ufeff', 'character', 3);
  rejects('# \ud800', 'encoding');
  rejects('# \udc00', 'encoding');
});

test('fatal UTF-8 decoding catches overlong, truncated, surrogate and out-of-range bytes', () => {
  for (const tail of [[0x80], [0xc0, 0x80], [0xc2], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80]]) {
    assert.throws(() => readCaseBytes(Uint8Array.from([...bytes(valid + '#'), ...tail])), { code: 'encoding' });
  }
});

test('invisible control and directional characters cannot hide in comments', () => {
  for (const codePoint of [0, 8, 9, 11, 12, 14, 27, 31, 127, 128, 159, 0x061c,
    0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202e, 0x2066, 0x2069]) {
    rejects(valid + '\n# ok' + String.fromCodePoint(codePoint), 'character', 3);
  }
});

test('byte and UTF-16 limits are independent and include comments', () => {
  const atSize = '\ufeff' + '\n'.repeat(65_536 - 3 - valid.length) + valid;
  assert.equal(parseCase(readCaseBytes(bytes(atSize))).rows[0].line, 65_536 - 3 - valid.length + 1);
  rejects(atSize + '\n', 'size');
  assert.throws(() => readCaseBytes(bytes(atSize + '\n')), { code: 'size' });
  rejects(('#' + 'é'.repeat(500) + '\n').repeat(66) + valid, 'size');
  const atLength = '\ufeff#x' + '😀'.repeat(511);
  parseCase(atLength + '\r\n' + valid);
  rejects(atLength + 'x\n' + valid, 'length', 1);
  rejects(' '.repeat(2_000_000), 'size');
});

test('the node and measurement caps apply even to repeated lines and clock aliases', () => {
  const full = 'gap A A 0ns\n'.repeat(512);
  assert.equal(parseCase(full + 'ask A A').rows.length, 512);
  rejects(full + 'gap A A 0ns\nask A A', 'rows', 513);
  const readings = Array.from({ length: 64 }, (_, i) => 'seen n' + i + ' n' + i + ' 0ns\n').join('');
  assert.equal(parseCase(readings + 'ask n0 n1').nodes.length, 128);
  rejects(readings + 'seen n0 X 1s\nask n0 n1', 'nodes', 65);
});
