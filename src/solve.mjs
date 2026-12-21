// An arc from u to v means t(v) <= t(u) + weight. A lower bound
// contributes an arc in the opposite direction with its sign reversed.
function arcsFor(rows) {
  return rows.flatMap(({ line, from, to, hi, lo }) => [
    { line, side: 'hi', from, to, weight: hi },
    { line, side: 'lo', from: to, to: from, weight: -lo },
  ]);
}

function step({ line, side, from, to, weight }) {
  return { line, side, from, to, maxNs: String(weight) };
}

function negativeCycle(last, previous, nodes) {
  // The final update can be downstream of a negative loop. Walk back
  // a full vertex count before collecting the loop, then face forward.
  let start = last;
  for (let i = 0; i < nodes.length; i++) start = previous.get(start).from;
  let at = start;
  const cycle = [];
  do {
    const arc = previous.get(at);
    cycle.push(arc);
    at = arc.from;
  } while (at !== start);
  return cycle.reverse();
}

function bellmanFord(nodes, arcs, source) {
  // With no source, start all nodes at zero. This also checks components
  // unreachable from the question and supplies feasible times for them.
  const dist = source === undefined
    ? new Map(nodes.map(node => [node, 0n]))
    : new Map([[source, 0n]]);
  const previous = new Map();
  for (let pass = 0; pass < nodes.length; pass++) {
    let last;
    for (const arc of arcs) {
      if (!dist.has(arc.from)) continue;
      const bound = dist.get(arc.from) + arc.weight;
      if (!dist.has(arc.to) || bound < dist.get(arc.to)) {
        dist.set(arc.to, bound);
        previous.set(arc.to, arc);
        last = arc.to;
      }
    }
    if (last === undefined) return { dist };
    if (pass === nodes.length - 1) return { cycle: negativeCycle(last, previous, nodes) };
  }
}

// Among all paths proving this same bound, prefer the fewest rows.
// Breadth-first traversal of tight arcs also avoids zero-weight loops.
function tightPath(arcs, dist, start, end) {
  const links = new Map();
  for (const arc of arcs) {
    if (!dist.has(arc.from) || dist.get(arc.from) + arc.weight !== dist.get(arc.to)) continue;
    if (!links.has(arc.from)) links.set(arc.from, []);
    links.get(arc.from).push(arc);
  }
  const queue = [start];
  const parent = new Map([[start, null]]);
  for (const at of queue) {
    if (at === end) break;
    for (const arc of links.get(at) ?? []) {
      if (parent.has(arc.to)) continue;
      parent.set(arc.to, arc);
      queue.push(arc.to);
    }
  }
  const path = [];
  for (let v = end; v !== start; v = parent.get(v).from) path.push(step(parent.get(v)));
  return path.reverse();
}

function classify(min, max) {
  if (min > 0n) return 'a-first';
  if (max < 0n) return 'b-first';
  if (min === 0n && max === 0n) return 'tie';
  if (min === 0n) return 'a-first-or-tie';
  if (max === 0n) return 'b-first-or-tie';
  return 'any';
}

export function solve({ query, rows, nodes }) {
  const [a, b] = query;
  const proof = {
    format: 'proof-of-order/1',
    ask: [a, b],
    rows: rows.map(r => [r.line, r.from, r.to, String(r.lo), String(r.hi)]),
  };
  const arcs = arcsFor(rows);
  const global = bellmanFord(nodes, arcs);
  if (global.cycle) {
    const sum = global.cycle.reduce((total, arc) => total + arc.weight, 0n);
    return { ...proof, kind: 'conflict', cycle: global.cycle.map(step), sumNs: String(sum) };
  }

  const fromA = bellmanFord(nodes, arcs, a).dist;
  const fromB = bellmanFord(nodes, arcs, b).dist;
  function schedule(gap) {
    // Anchor A at zero and B at gap. Pointwise minima preserve every arc
    // inequality. Symmetric reachability keeps unrelated components intact.
    function time(v) {
      if (!fromA.has(v)) return fromB.has(v) ? gap + fromB.get(v) : global.dist.get(v);
      if (!fromB.has(v)) return fromA.get(v);
      const viaA = fromA.get(v);
      const viaB = gap + fromB.get(v);
      return viaA < viaB ? viaA : viaB;
    }
    const timesNs = Object.fromEntries(nodes.map(v => [v, String(time(v))]));
    return { gapNs: String(gap), timesNs };
  }

  if (!fromA.has(b)) {
    return {
      ...proof, kind: 'unlinked', order: 'any',
      cut: nodes.filter(node => fromA.has(node)),
      schedules: [-1n, 0n, 1n].map(schedule),
    };
  }
  const min = -fromB.get(a);
  const max = fromA.get(b);
  const gaps = new Set([min]);
  if (min < 0n && max > 0n) gaps.add(0n);
  gaps.add(max);
  return {
    ...proof, kind: 'bounded', order: classify(min, max),
    minNs: String(min), maxNs: String(max),
    lowerPath: tightPath(arcs, fromB, b, a),
    upperPath: tightPath(arcs, fromA, a, b),
    schedules: [...gaps].map(schedule),
  };
}
