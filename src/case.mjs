// Parse a case before constructing any graph. One row always denotes
// lo <= time(to) - time(from) <= hi, including observations of a clock.
export const MAX_CASE_BYTES = 65_536;
const MAX_LINE = 1_024;
const MAX_ROWS = 512;
const MAX_NODES = 128;

export class CaseError extends Error {
  constructor(code, message, line) {
    super(message);
    this.name = 'CaseError';
    this.code = code;
    this.line = line;
  }
}

function tooBig() {
  throw new CaseError('size', 'A case may use at most 65,536 UTF-8 bytes.');
}

// Keep the BOM until after the size check. A second BOM must stay visible.
export function readCaseBytes(bytes) {
  if (bytes.length > MAX_CASE_BYTES) tooBig();
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new CaseError('encoding', 'Use well-formed UTF-8 for the case.');
  }
}

const decimals = { s: 9, ms: 6, us: 3, ns: 0 };
const timePattern = /^([+-]?)(0|[1-9][0-9]{0,23})(?:\.([0-9]{1,9}))?(ms|us|ns|s)$/;

export function parseTime(word, line) {
  const match = timePattern.exec(word);
  if (!match) {
    throw new CaseError('time', 'Use a decimal such as -1.02ms with the unit s, ms, us or ns.', line);
  }
  const [, sign, whole, fraction = '', unit] = match;
  const places = decimals[unit];
  if (fraction.length > places) {
    throw new CaseError('precision', 'Use at most 9 decimals for s, 6 for ms, 3 for us and none for ns.', line);
  }
  const ns = BigInt(whole + fraction.padEnd(places, '0'));
  return sign === '-' ? -ns : ns;
}

function parseRange(word, line) {
  const parts = word.split('..');
  if (parts.length > 2 || parts.includes('')) {
    throw new CaseError('range', 'Use a single time or two times joined by .. with no spaces.', line);
  }
  const lo = parseTime(parts[0], line);
  const hi = parts.length === 2 ? parseTime(parts[1], line) : lo;
  if (lo > hi) throw new CaseError('range', 'The lower endpoint exceeds the upper endpoint.', line);
  return [lo, hi];
}

function validName(name) {
  return /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(name);
}

// Tab is a word separator in a statement. Comments permit no controls.
// Check the whole line for bidi controls before stripping any text.
const forbidden = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029\ufeff\p{Bidi_Control}]/u;

export function parseCase(text) {
  if (typeof text !== 'string') throw new CaseError('encoding', 'Expected case text.');
  if (text.length > MAX_CASE_BYTES || new TextEncoder().encode(text).length > MAX_CASE_BYTES) tooBig();
  if (/[\ud800-\udfff]/u.test(text)) throw new CaseError('encoding', 'The text contains an unpaired surrogate.');

  const rows = [];
  const nodes = new Set();
  let query;
  let questionLine;
  const lines = text.replace(/^\ufeff/, '').split(/\r\n?|\n/);
  for (const [index, raw] of lines.entries()) {
    const line = index + 1;
    if (raw.length > MAX_LINE) throw new CaseError('length', 'Use at most 1,024 UTF-16 units per line.', line);
    if (forbidden.test(raw)) throw new CaseError('character', 'Remove control marks or unusual line breaks.', line);

    const comment = raw.indexOf('#');
    if (comment >= 0 && raw.includes('\t', comment)) {
      throw new CaseError('character', 'Use spaces instead of tabs inside a comment.', line);
    }
    const statement = comment < 0 ? raw : raw.slice(0, comment);
    const words = statement.split(/[ \t]+/).filter(Boolean);
    if (!words.length) continue;
    const [op, left, right, value] = words;
    if (op !== 'gap' && op !== 'seen' && op !== 'ask') {
      throw new CaseError('command', 'Start the line with seen, gap or ask.', line);
    }
    if (words.length !== (op === 'ask' ? 3 : 4)) {
      throw new CaseError('arity', 'Use two names after ask. Add a time or range after seen or gap.', line);
    }
    if (!validName(left) || !validName(right)) {
      throw new CaseError('name', 'Start with an ASCII letter. Use 1–32 letters, digits, underscores or hyphens.', line);
    }
    if (op === 'ask') {
      if (query) throw new CaseError('query', 'Keep only one ask line.', line);
      query = [left, right];
      questionLine = line;
      continue;
    }

    if (rows.length >= MAX_ROWS) throw new CaseError('rows', 'Use at most 512 measurement lines.', line);
    const from = op === 'seen' ? '@' + left : left;
    const to = right;
    nodes.add(from).add(to);
    if (nodes.size > MAX_NODES) throw new CaseError('nodes', 'Use at most 128 events and clocks in total.', line);
    const [lo, hi] = parseRange(value, line);
    rows.push({ line, from, to, lo, hi });
  }
  if (!query) throw new CaseError('query', 'Add one question such as ask start stop.');
  if (!query.every(name => nodes.has(name))) {
    throw new CaseError('unknown', 'Measure both events in the question. A clock name alone is insufficient.', questionLine);
  }
  return { query, rows, nodes: [...nodes] };
}
