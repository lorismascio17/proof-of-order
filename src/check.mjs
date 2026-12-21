// Deliberately standalone. This module has no imports and does no graph
// search. Its only authority for a bound is the corresponding input row.
export const MAX_PROOF_BYTES = 262_144;

export class ProofError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ProofError';
    this.code = 'proof';
  }
}

function requireProof(condition, message) {
  if (!condition) throw new ProofError(message);
}

function fields(value, keys) {
  requireProof(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)),
  'A proof object has missing or unexpected fields.');
}

function tuple(value, expected) {
  return Array.isArray(value) && value.length === expected.length &&
    expected.every((item, i) => value[i] === item);
}

function integer(value) {
  requireProof(typeof value === 'string' && /^(?:0|-?[1-9][0-9]{0,39})$/.test(value),
    'Times must be canonical integer strings of at most 40 digits.');
  return BigInt(value);
}

export function checkSchedule({ query, rows, nodes }, schedule, expectedGap) {
  fields(schedule, ['gapNs', 'timesNs']);
  const { gapNs, timesNs } = schedule;
  requireProof(gapNs === String(expectedGap), 'The schedule has the wrong gap.');
  fields(timesNs, nodes);
  const times = new Map(nodes.map(name => [name, integer(timesNs[name])]));
  requireProof(times.get(query[0]) === 0n && times.get(query[1]) === expectedGap,
    'The question events are at the wrong times.');
  for (const { line, from, to, lo, hi } of rows) {
    const difference = times.get(to) - times.get(from);
    requireProof(lo <= difference && difference <= hi, 'The schedule violates line ' + line + '.');
  }
}

function checkSchedules(problem, proof, gaps) {
  requireProof(Array.isArray(proof.schedules) && proof.schedules.length === gaps.length,
    'Expected one schedule per distinct endpoint and a tie when possible.');
  gaps.forEach((value, i) => checkSchedule(problem, proof.schedules[i], value));
}

// Adding the referenced inequalities cancels the intermediate times.
// The only possible remainder is t(end) - t(start) <= sum.
function pathSum(problem, path, start, end, cycle = false) {
  const byLine = new Map(problem.rows.map(row => [row.line, row]));
  requireProof(Array.isArray(path) && path.length <= problem.nodes.length,
    'A path must be a short list of steps.');
  const visited = new Set();
  let sum = 0n;
  let here = start;
  for (const step of path) {
    fields(step, ['line', 'side', 'from', 'to', 'maxNs']);
    const row = byLine.get(step.line);
    requireProof(row && (step.side === 'hi' || step.side === 'lo'), 'Unknown line or side on a path.');
    const [from, to, limit] = step.side === 'hi'
      ? [row.from, row.to, row.hi] : [row.to, row.from, -row.lo];
    requireProof(step.from === from && step.to === to && step.maxNs === String(limit),
      'A step misstates the bound on line ' + row.line + '.');
    requireProof(here === from && !visited.has(from), 'Broken or repeated link in a path.');
    visited.add(from);
    here = to;
    sum += limit;
  }
  requireProof(here === end && (cycle || !visited.has(end)), 'Wrong endpoint or non-simple path.');
  return sum;
}

function checkConflict(problem, proof) {
  requireProof(Array.isArray(proof.cycle) && proof.cycle.length > 0, 'Expected a nonempty cycle.');
  const start = proof.cycle[0]?.from;
  const sum = pathSum(problem, proof.cycle, start, start, true);
  requireProof(sum < 0n && String(sum) === proof.sumNs, 'The loop must sum to the stated negative bound.');
}

function checkUnlinked(problem, proof) {
  const [a, b] = problem.query;
  const nodes = new Set(problem.nodes);
  requireProof(proof.order === 'any' && Array.isArray(proof.cut) && proof.cut.length < nodes.size,
    'Expected a partition allowing every order.');
  const side = new Set(proof.cut);
  requireProof(side.size === proof.cut.length && proof.cut.every(v => nodes.has(v)) &&
    side.has(a) && !side.has(b), 'The partition must separate the two events.');
  for (const { from, to, line } of problem.rows) {
    requireProof(side.has(from) === side.has(to), 'Line ' + line + ' crosses the partition.');
  }
  checkSchedules(problem, proof, [-1n, 0n, 1n]);
}

function checkBounded(problem, proof) {
  const [a, b] = problem.query;
  const lo = integer(proof.minNs);
  const hi = integer(proof.maxNs);
  requireProof(lo <= hi, 'The answer interval is reversed.');
  requireProof(pathSum(problem, proof.lowerPath, b, a) === -lo, 'The lower bound lacks a matching path.');
  requireProof(pathSum(problem, proof.upperPath, a, b) === hi, 'The upper bound lacks a matching path.');

  // Which of negative, zero and positive occur inside this closed interval?
  const signs = (lo < 0n ? '-' : '') + (lo <= 0n && hi >= 0n ? '0' : '') + (hi > 0n ? '+' : '');
  const orders = { '-': 'b-first', '-0': 'b-first-or-tie', '0': 'tie',
    '0+': 'a-first-or-tie', '+': 'a-first', '-0+': 'any' };
  requireProof(proof.order === orders[signs], 'The stated order disagrees with the endpoints.');
  const gaps = lo === hi ? [lo] : signs === '-0+' ? [lo, 0n, hi] : [lo, hi];
  checkSchedules(problem, proof, gaps);
}

export function verify(problem, proof) {
  const base = ['format', 'ask', 'rows', 'kind'];
  if (proof?.kind === 'conflict') fields(proof, [...base, 'cycle', 'sumNs']);
  else if (proof?.kind === 'unlinked') fields(proof, [...base, 'order', 'cut', 'schedules']);
  else if (proof?.kind === 'bounded') {
    fields(proof, [...base, 'order', 'minNs', 'maxNs', 'lowerPath', 'upperPath', 'schedules']);
  } else throw new ProofError('Unknown proof kind.');

  requireProof(proof.format === 'proof-of-order/1' && tuple(proof.ask, problem.query),
    'Wrong format or question.');
  requireProof(Array.isArray(proof.rows) && proof.rows.length === problem.rows.length,
    'Measurement count differs from the case.');
  problem.rows.forEach(({ line, from, to, lo, hi }, i) => {
    requireProof(tuple(proof.rows[i], [line, from, to, String(lo), String(hi)]),
      'The proof differs from the case on line ' + line + '.');
  });
  if (proof.kind === 'conflict') checkConflict(problem, proof);
  if (proof.kind === 'unlinked') checkUnlinked(problem, proof);
  if (proof.kind === 'bounded') checkBounded(problem, proof);
  return proof;
}

export function verifyBytes(problem, bytes) {
  requireProof(bytes.length <= MAX_PROOF_BYTES, 'A proof may use at most 262,144 UTF-8 bytes.');
  let text;
  let proof;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    proof = JSON.parse(text);
  } catch {
    throw new ProofError('Expected a UTF-8 JSON proof.');
  }
  verify(problem, proof);
  // Only after validating the shallow schema, serialize once. No legitimate
  // string contains whitespace or needs escapes. A lexical mismatch catches
  // duplicate keys and numeric line tokens that JSON.parse silently rounded.
  requireProof(JSON.stringify(proof) === text.replace(/[ \t\r\n]/g, ''),
    'Use unique keys, plain ASCII strings and integer line numbers.');
  return proof;
}
