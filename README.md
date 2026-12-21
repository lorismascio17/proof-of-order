# Proof of Order

**Code Olympics Winter 2026 · Precision**

Did the machine move before the light turned green? The camera and the light controller have different clock origins. Both saw a reference flash. Even if every timestamp is genuine, the answer can still go either way.

Proof of Order computes the exact set of possible time gaps. It shows a complete timeline for each extreme, explains any contradiction and exports a proof you can check without running the solver.

## Run it

Open [Proof-of-Order.html](Proof-of-Order.html) in a modern browser with JavaScript enabled. The file is the complete offline build. No server, installation or internet access is required.

For the command line and the entire test suite, use **Node.js 20 or newer** from the repository root. There are no package dependencies.

```sh
node --test
```

To solve the opening case and then verify it from a pipe, run

```sh
node order.mjs solve examples/start.case
node order.mjs solve examples/start.case | node order.mjs verify examples/start.case -
```

The solver prints a JSON proof. The separate checker reads that proof against the original case and returns

```json
{"status":"verified","ask":["green","move"],"kind":"bounded","order":"any","minNs":"-2000000","maxNs":"4000000"}
```

## Try to change the answer

In **Shared flash**, select each timeline. The movement can be 2 ms early, simultaneous, or 4 ms late. Enter `1ms` under **Try a gap** and inspect the resulting schedule. Enter `5ms` and the bound rules it out.

1. Choose **Save proof**. Use **Check a proof** with the same case to verify the file.
2. Select **Add the 500 ms flash reading**. Now the light must precede motion by exactly 1 ms. The previous proof fails against this changed evidence.
3. Edit the new reading to `504ms`. The checker can now certify a contradiction. Select a line number in the proof to locate the source.

See the [case format](SPEC.md) and [short walkthrough](GUIDE.md) for the arithmetic, algorithm and proof contract.

| Fictional case | What to expect |
| --- | --- |
| [Shared flash](examples/start.case) | −2 ms through +4 ms inclusive |
| [Second reading](examples/narrow.case) | Exactly +1 ms |
| [Reversed log](examples/reversal.case) | The second event actually precedes the first by 1 ns |
| [Three clocks](examples/relay.case) | +10 ms through +12 ms |
| [Equal readings](examples/tie.case) | A forced tie at timestamps above the safe integer range of `Number` |
| [Separate clocks](examples/isolated.case) | Every integer gap is possible |
| [Conflicting rows](examples/conflict.case) | Lines 2, 3 and 4 imply the impossible inequality 0 ≤ −1 ms |

## Command line

- `node order.mjs solve [CASE]` reads a file or standard input.
- `node order.mjs verify CASE PROOF` checks a proof file or stream. Use `-` for at most one input. The checker loads no solver code.
- `node build.mjs` rebuilds the HTML from local sources. `node build.mjs --check` detects a stale build.

A successful command writes to stdout and exits **0**, including a proven conflict. Diagnostics are JSON on stderr. Exit **1** means a rejected proof, **2** an invalid case, invocation or read error, and **3** an internal failure. File inputs must be regular files. Streams need an end-of-file or enough bytes to exceed the limit.

## Design and test coverage

Every time is an integer number of nanoseconds. Decimal digits go directly to `BigInt`. A measurement becomes two directed bounds. Shortest paths rule out gaps beyond the endpoints. Explicit schedules prove each endpoint can occur. The checker independently adds inequalities and substitutes times into the original measurements. Both tools share the parser.

| Test file | What it covers |
| --- | --- |
| [Triangles](test/triangle.test.mjs) | Direct substitution on all 3,375 three-edge networks with integer endpoints in [−2, 2]. All six order verdicts, conflicts and every feasible gap |
| [Networks](test/networks.test.mjs) | 160,000 assignments across 256 seeded two-clock cases. Another 200 networks exercise clock shifts, query reversal, row order, duplicates and extra evidence. A 128-node cycle fails by 1 ns |
| [Cases](test/case.test.mjs) | Invalid UTF-8, BOM, control marks, mixed line endings, bad names, empty and oversized cases, decimal precision and boundary sizes |
| [Solver](test/solve.test.mjs) | All examples, disconnected conflicts, repeated events, self-loops, prototype names, zero cycles and a long chain of large integers |
| [Checker](test/check.test.mjs) | Convincing but incomplete claims, corrupted witnesses, paths, cycles, partitions and unused rows. Alternative valid proofs, duplicate keys, rounded line numbers and deeply nested JSON |
| [CLI](test/cli.test.mjs) | Subprocesses, files, pipes, diagnostics, exit codes and byte limits |
| [Offline build](test/web.test.mjs) | Rebuild equality and script interactions using a small DOM test double. This suite does not measure rendered layout or drive native dialogs |

## Limits and assumptions

A case may contain 65,536 UTF-8 bytes, 1,024 UTF-16 code units per line, 512 measurements and 128 clock and event names combined. Tabs can separate words in a statement. Comments must be free of control characters, including tabs. Proofs may use 262,144 UTF-8 bytes. The browser gap explorer accepts up to 39 integer digits in nanoseconds. Diagram positions are approximate. Numeric labels retain every digit.

Clocks must have equal rates and fixed offsets. Intervals are hard, inclusive bounds. A repeated event name means a single physical instant. Drift, resets within a named clock, probabilistic errors, disjoint ranges and automatic event matching are outside scope. A valid proof establishes the consequences of the supplied rows. It cannot authenticate an observation or establish causality.

## AI use

AI assistance was extensive. It helped develop the concept and design, wrote and revised the implementation, tests, interface and documentation, and ran local checks. The delivered program is deterministic and uses no AI service at runtime.
