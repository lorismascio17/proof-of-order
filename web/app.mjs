import { CaseError, MAX_CASE_BYTES, parseCase, readCaseBytes } from '../src/case.mjs';
import { MAX_PROOF_BYTES, ProofError, verifyBytes } from '../src/check.mjs';
import { solve } from '../src/solve.mjs';
import { scheduleAt } from '../src/explore.mjs';
import { describe, examples, formatNs, positions, readGap } from './present.mjs';

const element = id => document.getElementById(id);
function tag(name, text, className) {
  const node = document.createElement(name);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function table(caption, records) {
  const node = tag('table');
  node.append(tag('caption', caption));
  const body = tag('tbody');
  for (const record of records) {
    const row = tag('tr');
    record.forEach((value, i) => {
      const cell = tag(i === 0 ? 'th' : 'td');
      if (i === 0) cell.scope = 'row';
      cell.append(value);
      row.append(cell);
    });
    body.append(row);
  }
  node.append(body);
  return node;
}

function reading(ns, plus = false) {
  const span = tag('span', formatNs(ns, plus), 'value');
  span.title = ns + ' ns';
  return span;
}

function goToLine(line) {
  const editor = element('case');
  const lines = editor.value.split('\n');
  const offset = lines.slice(0, line - 1).reduce((sum, word) => sum + word.length + 1, 0);
  editor.focus();
  editor.setSelectionRange(offset, offset + lines[line - 1].length);
  editor.scrollTop = Math.max(0, line - 3) * parseFloat(getComputedStyle(editor).lineHeight);
  editor.scrollLeft = 0;
  editor.scrollIntoView({ block: 'nearest' });
}

function lineLink(line) {
  const link = tag('button', String(line), 'line-ref');
  link.title = 'Go to line ' + line;
  link.setAttribute('aria-label', link.title);
  link.onclick = () => goToLine(line);
  return link;
}

function pathTable(caption, path, total) {
  const group = tag('div');
  const rows = path.map(s => [lineLink(s.line), s.to + ' − ' + s.from, '≤ ' + formatNs(s.maxNs)]);
  group.append(table(caption, rows), tag('p', total, 'path-sum'));
  return group;
}

function explain(problem, proof) {
  const [a, b] = proof.ask;
  const title = element('proof-title');
  const text = element('proof-text');
  const paths = element('paths');
  element('proof').hidden = false;
  element('proof').classList.toggle('wide', proof.kind === 'conflict');
  paths.replaceChildren();
  if (proof.kind === 'conflict') {
    title.textContent = 'Why the loop is impossible';
    text.textContent = 'Add these inequalities. Every time cancels, leaving zero bounded by a negative number. Each listed row is needed for this loop. Other conflicts may exist.';
    paths.append(pathTable('Line · difference · limit', proof.cycle, 'Sum of bounds gives 0 ≤ ' + formatNs(proof.sumNs)));
  } else if (proof.kind === 'unlinked') {
    title.textContent = 'Why the gap is unlimited';
    text.textContent = 'No measurement crosses between these groups. Shift every time on the second side by the same amount and every reading stays valid.';
    const fixed = new Set(proof.cut);
    for (const [label, inside] of [['Fixed side', true], ['Movable side', false]]) {
      const group = tag('div');
      group.append(tag('div', label, 'group-name'));
      group.append(tag('div', problem.nodes.filter(v => fixed.has(v) === inside).join(', '), 'group-list'));
      paths.append(group);
    }
  } else if (a === b) {
    title.textContent = 'Why the gap is zero';
    text.textContent = 'Subtracting an event time from itself always gives zero. No measurement path is needed.';
  } else {
    title.textContent = 'Why the bounds are exact';
    text.textContent = 'Add the inequalities in each column. The minimum uses the reverse difference. Select a line number to see its source.';
    paths.append(
      pathTable('Minimum · ' + formatNs(proof.minNs, true), proof.lowerPath,
        a + ' − ' + b + ' ≤ ' + formatNs(-BigInt(proof.minNs))),
      pathTable('Maximum · ' + formatNs(proof.maxNs, true), proof.upperPath,
        b + ' − ' + a + ' ≤ ' + formatNs(proof.maxNs)),
    );
  }
}

function showSchedule(problem, proof, gap) {
  const { timesNs } = scheduleAt(problem, proof, gap);
  const [a, b] = proof.ask;
  element('schedule').hidden = false;
  element('schedule-text').textContent = 'With ' + a + ' at zero, ' + b + ' is at ' + formatNs(gap, true) + '.';
  const times = element('times');
  times.replaceChildren();
  for (const [caption, clocks] of [['Events', false], ['Clock zero points', true]]) {
    const names = problem.nodes.filter(v => v.startsWith('@') === clocks);
    if (names.length) times.append(table(caption, names.map(v => [v, reading(timesNs[v], true)])));
  }
  element('audit').hidden = false;
  const count = problem.rows.length;
  const noun = count === 1 ? ' measurement holds' : ' measurements hold';
  element('audit-label').textContent = count + noun + ' at a gap of ' + formatNs(gap, true);
  const rows = problem.rows.map(({ line, from, to, hi, lo }) => {
    const actual = BigInt(timesNs[to]) - BigInt(timesNs[from]);
    const allowed = lo === hi ? formatNs(lo) : formatNs(lo) + ' to ' + formatNs(hi);
    return [lineLink(line), to + ' − ' + from, reading(actual), allowed];
  });
  element('checks').replaceChildren(table('Line · difference · actual · allowed', rows));
}

function timelines(problem, proof) {
  const [a, b] = proof.ask;
  element('viewer').hidden = false;
  element('event-a').textContent = a;
  element('event-b').textContent = b;
  const list = element('timelines');
  const explorer = element('try-gap');
  explorer.hidden = proof.kind === 'bounded' && proof.minNs === proof.maxNs;
  const supplied = proof.schedules.map(s => BigInt(s.gapNs));
  const input = element('gap');
  const message = element('gap-message');
  input.value = '';
  message.textContent = '';
  input.oninput = () => { message.textContent = ''; };

  function draw(selected) {
    const choices = [...new Set([...supplied, selected])].sort((x, y) => x < y ? -1 : x > y ? 1 : 0);
    const position = positions(choices);
    list.replaceChildren();
    for (const gap of choices) {
      const label = gap === 0n ? 'Same instant' : (gap > 0n ? a : b) + ' first';
      const button = tag('button', undefined, 'timeline');
      button.setAttribute('aria-pressed', String(gap === selected));
      const track = tag('span', undefined, 'track');
      track.setAttribute('aria-hidden', 'true');
      track.style.setProperty('--zero', position(0n));
      track.style.setProperty('--gap', position(gap));
      track.append(tag('span', undefined, 'anchor'), tag('span', undefined, 'point'));
      button.append(tag('span', label, 'outcome'), track, reading(gap, true));
      button.onclick = () => {
        showSchedule(problem, proof, gap);
        for (const sibling of list.children) sibling.setAttribute('aria-pressed', String(sibling === button));
        message.textContent = '';
        input.value = '';
      };
      list.append(button);
    }
  }
  const first = supplied[0];
  draw(first);
  showSchedule(problem, proof, first);
  explorer.onsubmit = event => {
    event.preventDefault();
    try {
      const gap = readGap(input.value);
      showSchedule(problem, proof, gap);
      draw(gap);
      message.textContent = '';
    } catch (error) {
      message.textContent = error instanceof RangeError || error instanceof CaseError
        ? error.message : 'This schedule could not be checked.';
    }
  };
}

function showResult(problem, proof) {
  const [headline, detail] = describe(proof);
  element('headline').textContent = headline;
  element('detail').textContent = detail;
  const range = element('range');
  range.replaceChildren();
  if (proof.kind === 'conflict') {
    range.append(tag('span', '0 ≤ ' + formatNs(proof.sumNs), 'amount'));
  } else if (proof.kind === 'bounded') {
    const [a, b] = proof.ask;
    const min = formatNs(proof.minNs, true);
    const value = proof.minNs === proof.maxNs ? min : min + ' to ' + formatNs(proof.maxNs, true);
    range.append(tag('code', b + ' − ' + a), tag('span', value, 'amount'));
  }
  if (proof.kind !== 'conflict') timelines(problem, proof);
  explain(problem, proof);
  element('checked').hidden = false;
}

function saveFile(filename, bytes, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const anchor = tag('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function startApp(samples) {
  const editor = element('case');
  const picker = element('example');
  const notes = new Map();
  const status = element('file-status');
  const gutter = element('numbers');
  const original = { name: '', text: '' };
  let revision = 0;
  let active;
  for (const [id, label, note] of examples) {
    const option = tag('option', label);
    option.value = id;
    picker.append(option);
    notes.set(id, note);
  }

  function refresh() {
    revision++;
    active = undefined;
    const text = editor.value;
    const changed = text !== original.text;
    picker.value = changed ? '' : original.name;
    picker.options[0].textContent = changed ? 'Edited case' : 'Opened file';
    element('case-note').textContent = notes.get(picker.value) ?? '';
    element('case-note').hidden = !picker.value;
    element('narrow').hidden = picker.value !== 'start';
    element('verify').disabled = true;
    element('download').disabled = true;
    element('save-case').disabled = true;
    element('audit').open = false;
    for (const id of ['checked', 'viewer', 'schedule', 'proof', 'audit', 'file-status', 'locate']) {
      element(id).hidden = true;
    }

    const count = text.length <= MAX_CASE_BYTES ? text.split('\n').length : 0;
    gutter.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
    gutter.parentElement.style.setProperty('--gutter', count > 99 ? (String(count).length + 2) + 'em' : '');
    gutter.scrollTop = editor.scrollTop;
    try {
      const problem = parseCase(text);
      const bytes = new TextEncoder().encode(JSON.stringify(solve(problem), null, 2) + '\n');
      const proof = verifyBytes(problem, bytes);
      showResult(problem, proof);
      active = { problem, bytes };
      element('verify').disabled = false;
      element('download').disabled = false;
      element('save-case').disabled = false;
    } catch (error) {
      const known = error instanceof CaseError;
      element('headline').textContent = known ? (error.line ? 'Check line ' + error.line + '.' : 'Check the case.') : 'Could not verify the result.';
      element('detail').textContent = known ? error.message : 'An internal consistency check failed.';
      element('range').replaceChildren();
      element('save-case').disabled = !known || ['size', 'encoding'].includes(error.code);
      if (known && error.line) {
        element('locate').hidden = false;
        element('locate').onclick = () => goToLine(error.line);
      }
    }
  }

  function loadCase(name, text) {
    editor.value = text;
    editor.scrollTop = 0;
    editor.scrollLeft = 0;
    original.name = name;
    original.text = editor.value;
    refresh();
  }

  function notice(message) {
    status.textContent = message;
    status.hidden = false;
  }

  // An old file read must never overwrite a more recent edit or claim
  // verification against a different case.
  async function loadFile(input, isProof) {
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    const request = ++revision;
    const limit = isProof ? MAX_PROOF_BYTES : MAX_CASE_BYTES;
    if (file.size > limit) {
      notice(isProof ? 'Proof rejected. The file exceeds 262,144 bytes.' : 'Case unchanged. The file exceeds 65,536 bytes.');
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (revision !== request) return;
      if (isProof) {
        verifyBytes(active.problem, bytes);
        notice('File verified. The proof checks out against every measurement and the question in this case.');
      } else {
        loadCase('', readCaseBytes(bytes));
      }
    } catch (error) {
      if (revision !== request) return;
      if (error instanceof ProofError) notice('Proof rejected. ' + error.message);
      else if (error instanceof CaseError) notice('Case unchanged. ' + error.message);
      else notice('Could not read the selected file. The editor is unchanged.');
    }
  }

  editor.oninput = refresh;
  editor.onscroll = () => { gutter.scrollTop = editor.scrollTop; };
  picker.onchange = () => loadCase(picker.value, samples[picker.value]);
  element('narrow').onclick = () => loadCase('narrow', samples.narrow);
  element('reset').onclick = () => loadCase(original.name, original.text);
  element('open-case').onclick = () => element('case-file').click();
  element('case-file').onchange = event => loadFile(event.target, false);
  element('save-case').onclick = () => saveFile('order.case', editor.value, 'text/plain;charset=utf-8');
  element('download').onclick = () => saveFile('order.proof.json', active.bytes, 'application/json');
  element('verify').onclick = () => element('proof-file').click();
  element('proof-file').onchange = event => loadFile(event.target, true);
  element('guide-open').onclick = () => element('guide').showModal();
  element('guide-close').onclick = () => element('guide').close();
  loadCase('start', samples.start);
}
