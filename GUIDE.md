# How to check an answer

## Start with the flash

Open [the first case](examples/start.case). Use milliseconds for the following calculation. Let the flash occur at time `F`.

- The camera saw the flash at 100 and motion at 250. Motion occurred at `F + 150`.
- The controller saw the flash between 497 and 503, and green at 649. Green occurred between `F + 146` and `F + 152`.
- Subtract green from motion. The smallest gap is `150 − 152 = −2`. The largest is `150 − 146 = 4`.

Set green to zero. Each column gives a complete assignment. To check a reading, subtract its clock zero from the event time.

| Time in ms | Motion first | Tie | Green first |
| --- | ---: | ---: | ---: |
| `green` | 0 | 0 | 0 |
| `move` | −2 | 0 | 4 |
| `flash` | −152 | −150 | −146 |
| `@cam` | −252 | −250 | −246 |
| `@led` | −649 | −649 | −649 |

For example, the middle column gives a controller flash reading of `−150 − (−649) = 499`. Fixing that reading to 500 instead places motion exactly 1 ms after green.

## How the code generalises this

[The parser](src/case.mjs) represents a clock by the instant its display reads zero. Both `seen` and `gap` then mean

```text
lo ≤ t(v) − t(u) ≤ hi
```

[The solver](src/solve.mjs) writes two arrows per row. An arrow `u → v` with weight `w` means `t(v) − t(u) ≤ w`. One arrow uses `hi`. The reverse uses `−lo`. Adding inequalities along a path cancels every intermediate time.

**Consistency.** Start Bellman–Ford with every node at zero. This includes unrelated components. If no arrow can lower a value, those values form a valid schedule. A decrease on pass `V`, where `V` is the number of nodes, implies a negative cycle. Follow predecessor arrows backwards `V` times to enter it, then collect one turn. Adding its bounds yields `0 ≤ a negative number`. Removing any one of these rows breaks this particular simple loop. Other conflicts may remain.

**Bounds.** Run from each question event. Write `d(A,B)` for the shortest path weight from A to B. The gap `g = t(B) − t(A)` must satisfy

```text
−d(B,A) ≤ g ≤ d(A,B)
```

A breadth-first walk over arrows where the distance inequality is tight selects a path with the fewest rows among equally strong bounds. If the events have no connecting path, no measurement crosses the cut around A. The other side can move by any integer offset.

**Attainment.** For any integer `g` inside the bounds, assign each linked node `v` the smaller of `d(A,v)` and `g + d(B,v)`. This gives A time zero and B time `g`. A common shift preserves all differences. Taking the pointwise minimum also preserves each arrow. Whichever schedule supplies the smaller time at the tail supplies an upper bound at the head. For a node reachable from only one event, use the corresponding term. For a node reachable from neither, use the initial feasible schedule.

[The explorer](src/explore.mjs) can build the same kind of witness directly from two endpoint schedules. Shift the lower schedule by `g − min` and take its pointwise minimum with the upper schedule. For disconnected groups, translate the movable group from the tie schedule.

## Audit a proof without solving

[The checker](src/check.mjs) imports nothing. [The command line](order.mjs) parses the original case and passes it to the checker. A proof may differ from the solver's preferred output if its evidence still works.

1. Match the question and all normalized rows, even unused ones. Each row is `[line, from, to, lowerNs, upperNs]`. Blank lines and comments count toward line numbers. Comment text is omitted.
2. For a bounded result, check the two paths against the original rows. Verify their directions, sums and endpoints. The lower path runs from B to A. Check the order against the signs present in the interval.
3. Check every time in each supplied schedule by direct subtraction. Require both distinct extrema and a tie whenever possible. A one-point interval needs just one schedule.
4. For an unlinked result, check the separating cut and schedules at −1, 0 and +1 ns. For a conflict, check the closed simple loop and its strictly negative sum instead.

The wire format is UTF-8 JSON with an optional initial BOM. The schema uses plain unescaped ASCII strings, unique field names, positive integer line numbers and canonical signed decimal strings for times (at most 40 digits, no plus sign, leading zeros or negative zero). Whitespace between JSON tokens and field order may vary. See the [small handwritten proof](test/fixtures/tiny.json) for `gap A B 1ns..3ns` followed by `ask A B`.

The solver uses `O(VE)` time and `O(V + E)` graph storage for `V` nodes and `E` arrows. Verification is linear in the input and proof sizes with ordinary map lookups. The [browser code](web/app.mjs) runs the same parser, solver and checker as the CLI. [The build script](build.mjs) embeds the modules, seven synthetic cases and local styles in one HTML file.

The underlying difference-constraint method is standard. See Dechter, Meiri and Pearl, [Temporal constraint networks](https://www.sciencedirect.com/science/article/pii/0004370291900066), *Artificial Intelligence* 49 (1991), pp. 61–95.
