import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildPage } from '../build.mjs';
import { parseCase } from '../src/case.mjs';
import { verifyBytes } from '../src/check.mjs';
import { describe, examples, formatNs, positions, readGap } from '../web/present.mjs';

const html = readFileSync(new URL('../Proof-of-Order.html', import.meta.url), 'utf8');
const read = id => readFileSync(new URL('../examples/' + id + '.case', import.meta.url), 'utf8');

test('offline page is reproducible and has one embedded script with no external assets', () => {
  assert.equal(buildPage(), html);
  assert.equal(html.match(/<script>/g).length, 1);
  const external = /\b(?:href|src|srcset)\s*=\s*['"]|@import\b|\burl\s*\(|\bfetch\s*\(/i;
  assert.equal(html.match(external)?.[0], undefined);
  assert.match(html, /default-src 'none'/);
});

test('labels preserve integer precision and an arbitrary gap uses exact input units', () => {
  for (const [ns, label] of [
    [0n, '0 ns'], [1n, '+1 ns'], [-1001n, '−1.001 us'], [1001000n, '+1.001 ms'],
    [90071992547409920001n, '+90071992547.409920001 s'], [10n ** 25n, '+10000000000000000 s'],
  ]) {
    assert.equal(formatNs(ns, true).replace('\u202f', ' '), label);
    assert.equal(readGap(label.replace(' ', '')), ns);
  }
  assert.equal(readGap('-5'), -5n);
  assert.equal(readGap('+3.1ms'), 3_100_000n);
  assert.equal(readGap('9'.repeat(39)), 10n ** 39n - 1n);
  for (const bad of ['', '.1ms', '1e10', '09', '9'.repeat(40), '0.1ns', '1'.repeat(200)]) {
    assert.throws(() => readGap(bad));
  }
  const pos = positions([-2n, 0n, 4n]);
  assert.deepEqual([-2n, 0n, 4n].map(pos), ['5.000000%', '35.000000%', '95.000000%']);
  assert.equal(positions([0n])(0n), '50%');
});

test('all six verdicts preserve case-sensitive event identifiers', () => {
  const ask = ['northGate', 'South_Gate'];
  for (const [order, name] of [
    ['a-first', ask[0]], ['b-first', ask[1]], ['a-first-or-tie', ask[0]], ['b-first-or-tie', ask[1]],
  ]) {
    const [headline] = describe({ kind: 'bounded', order, ask });
    assert.ok(headline.includes('“' + name + '”'));
  }
  assert.match(describe({ kind: 'bounded', order: 'tie', ask })[0], /coincide/);
  assert.match(describe({ kind: 'bounded', order: 'any', ask })[0], /Either/);
});

// A small DOM test double drives the checked-in script without a browser.
// It exercises interactions and file bytes, not CSS layout or native dialogs.
function stub() {
  const elements = new Map();
  const downloads = [];
  function node() {
    return {
      children: [], attributes: {}, value: '', hidden: false,
      classList: { toggle() {} }, style: { setProperty() {} },
      set textContent(value) { this.children = [String(value)]; },
      get textContent() { return this.children.map(v => typeof v === 'string' ? v : v.textContent).join(''); },
      setAttribute(key, value) { this.attributes[key] = value; },
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; },
      click() { if (!this.disabled) this.onclick?.(); },
      remove() {},
    };
  }
  for (const match of html.matchAll(/ id="([^"]+)"/g)) {
    assert.ok(!elements.has(match[1]), 'Duplicate ID ' + match[1]);
    elements.set(match[1], node());
  }
  const get = id => elements.get(id);
  get('example').options = [node()];
  get('numbers').parentElement = node();
  const document = { body: node(), createElement: node, getElementById: get };
  const URL = { createObjectURL(blob) { downloads.push(blob); }, revokeObjectURL() {} };
  const script = html.split('<script>')[1].split('</script>')[0];
  runInNewContext(script, { document, URL, Blob, TextDecoder, TextEncoder, setTimeout() {} });
  function choose(id) {
    get('example').value = id;
    get('example').onchange();
  }
  function edit(text) {
    get('case').value = text;
    get('case').oninput();
  }
  function tryGap(value) {
    get('gap').value = value;
    get('try-gap').onsubmit({ preventDefault() {} });
  }
  function open(id, file) {
    const target = get(id);
    target.files = [file];
    return target.onchange({ target });
  }
  return { get, downloads, choose, edit, tryGap, open };
}

test('the offline script loads all cases, switches timelines and exports independently verifiable files', async () => {
  const { get, downloads, choose, tryGap } = stub();
  assert.equal(get('case').value, read('start'));
  assert.equal(get('timelines').children.length, 3);
  assert.match(get('range').textContent, /−2.*\+4/);
  get('timelines').children[1].click();
  assert.match(get('schedule-text').textContent, /0.ns/);
  tryGap('1.234567ms');
  assert.match(get('schedule-text').textContent, /1.234567.ms/);
  assert.equal(get('timelines').children.length, 4);
  tryGap('5ms');
  assert.match(get('gap-message').textContent, /outside/);
  get('narrow').click();
  assert.equal(get('case').value, read('narrow'));
  assert.equal(get('timelines').children.length, 1);
  for (const [id] of examples) {
    choose(id);
    assert.equal(get('case').value, read(id));
    assert.equal(get('checked').hidden, false, id);
    assert.equal(get('viewer').hidden, id === 'conflict');
    assert.equal(get('proof').hidden, false);
    get('download').click();
    const file = downloads.at(-1);
    verifyBytes(parseCase(read(id)), new Uint8Array(await file.arrayBuffer()));
  }
  assert.equal(downloads.length, examples.length);
});

test('editing never leaves a stale verdict, proof or file check visible', async () => {
  const { get, downloads, edit, open } = stub();
  get('download').click();
  const proof = downloads[0];
  await open('proof-file', proof);
  assert.match(get('file-status').textContent, /File verified/);
  await open('proof-file', new Blob(['{}']));
  assert.match(get('file-status').textContent, /Proof rejected/);
  edit('gap A B 1.1ns\nask A B');
  assert.match(get('headline').textContent, /line 1/);
  for (const id of ['checked', 'viewer', 'schedule', 'proof', 'audit', 'file-status']) {
    assert.ok(get(id).hidden, id);
  }
  assert.ok(get('download').disabled && get('verify').disabled);
  get('reset').click();
  assert.equal(get('case').value, read('start'));
  await open('case-file', new Blob([Uint8Array.of(0xff)]));
  assert.match(get('file-status').textContent, /unchanged/);
  let readAttempted = false;
  await open('case-file', { size: 65537, arrayBuffer() { readAttempted = true; } });
  await open('proof-file', { size: 262145, arrayBuffer() { readAttempted = true; } });
  assert.equal(readAttempted, false);

  const delayed = open('proof-file', proof);
  edit(read('narrow'));
  await delayed;
  assert.ok(get('file-status').hidden);
  const old = open('case-file', new Blob([read('relay')]));
  edit(read('tie'));
  await old;
  assert.equal(get('case').value, read('tie'));
  await open('case-file', new Blob([read('isolated')]));
  assert.equal(get('case').value, read('isolated'));
  get('save-case').click();
  assert.equal(await downloads.at(-1).text(), read('isolated'));
});
