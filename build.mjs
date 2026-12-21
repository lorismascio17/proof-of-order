import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { examples } from './web/present.mjs';

const file = path => new URL(path, import.meta.url);
const read = path => readFileSync(file(path), 'utf8').replace(/\r\n?/g, '\n');
const output = 'Proof-of-Order.html';

// These six local modules use named imports only, one per line. Put their
// declarations in a single private scope so file:// needs no module loader.
export function buildPage() {
  const sources = ['src/case.mjs', 'src/solve.mjs', 'src/check.mjs', 'src/explore.mjs',
    'web/present.mjs', 'web/app.mjs'];
  const code = sources.map(path => {
    const body = read(path)
      .replace(/^import \{ [^}]+ \} from '[^']+';\n/gm, '')
      .replace(/^export /gm, '');
    if (/^(import|export)\b/m.test(body) || /<\/script/i.test(body)) throw new Error('Review ' + path);
    return '// ' + path + '\n' + body;
  }).join('\n');

  const cases = Object.fromEntries(examples.map(([id]) => [id, read('examples/' + id + '.case')]));
  const data = JSON.stringify(cases).replaceAll('<', '\\u003c');
  const script = "\n(() => {\n'use strict';\n\n" + code + '\nstartApp(' + data + ');\n})();\n';
  return read('web/page.html')
    .replace('/* STYLE */', () => '\n' + read('web/style.css'))
    .replace('/* SCRIPT */', () => script);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const page = buildPage();
  if (process.argv.includes('--check')) {
    if (read(output) !== page) throw new Error('Rebuild with node build.mjs');
    console.log('Offline build matches the sources.');
  } else {
    writeFileSync(file(output), page);
    console.log('Wrote ' + output);
  }
}
