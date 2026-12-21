import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { CaseError, MAX_CASE_BYTES, parseCase, readCaseBytes } from './src/case.mjs';
import { ProofError, MAX_PROOF_BYTES, verifyBytes } from './src/check.mjs';

const usage = [
  'node order.mjs solve [CASE|-]',
  'node order.mjs verify CASE|- PROOF|-',
  '',
  'Use - for standard input, at most once. The solve command defaults to standard input.',
  'A successful solve prints a JSON proof. Verification checks it against the original case.',
  'Exit 0 for success, 1 for a rejected proof, 2 for input errors, 3 for internal errors.',
].join('\n');

async function read(path, limit) {
  // Read at most one byte past the budget. A size check alone would miss
  // a growing file, and standard input might never reach end-of-file.
  try {
    if (path !== '-' && !(await stat(path)).isFile()) throw new Error();
    const stream = path === '-' ? process.stdin : createReadStream(path, { end: limit });
    const output = Buffer.alloc(limit + 1);
    let used = 0;
    for await (const chunk of stream) {
      used += chunk.copy(output, used);
      if (used > limit) break;
    }
    return output.subarray(0, used);
  } catch {
    throw new CaseError('io', 'Cannot read input. Use a regular file or - for standard input.');
  }
}

async function main(args) {
  const [command, file = '-', proofFile] = args;
  if (args.length === 1 && (command === 'help' || command === '--help')) {
    process.stdout.write(usage + '\n');
    return;
  }
  const solving = command === 'solve' && args.length <= 2;
  const checking = command === 'verify' && args.length === 3 && !(file === '-' && proofFile === '-');
  if (!solving && !checking) {
    throw new CaseError('usage', 'Run node order.mjs --help for the available commands.');
  }
  const problem = parseCase(readCaseBytes(await read(file, MAX_CASE_BYTES)));
  if (checking) {
    const bytes = await read(proofFile, MAX_PROOF_BYTES);
    const { ask, kind, order, minNs, maxNs, sumNs } = verifyBytes(problem, bytes);
    const receipt = { status: 'verified', ask, kind, order, minNs, maxNs, sumNs };
    process.stdout.write(JSON.stringify(receipt) + '\n');
    return;
  }

  // Verify can run even if the solver module is absent. Check the actual
  // bytes we are about to emit so a broken certificate never leaves here.
  const { solve } = await import('./src/solve.mjs');
  const bytes = Buffer.from(JSON.stringify(solve(problem), null, 2) + '\n');
  try {
    verifyBytes(problem, bytes);
  } catch {
    throw new Error('Generated proof did not verify.');
  }
  process.stdout.write(bytes);
}

function report(error) {
  const rejected = error instanceof ProofError;
  const known = rejected || error instanceof CaseError;
  process.exitCode = rejected ? 1 : known ? 2 : 3;
  const status = rejected ? 'rejected' : 'error';
  const { code, line, message } = known ? error : { code: 'internal', message: 'Internal consistency check failed.' };
  process.stderr.write(JSON.stringify({ status, code, line, message }) + '\n');
}

// A closed output pipe should yield a bounded failure rather than a stack trace.
process.stdout.on('error', () => { process.exitCode = 2; });
process.stderr.on('error', () => { process.exitCode = 2; });
main(process.argv.slice(2)).catch(report);
