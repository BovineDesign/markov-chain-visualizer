// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../viz/markov.js");

const good = { states: ["A", "B"], matrix: [[0.9, 0.1], [0.5, 0.5]] };

test("valid chain has no errors", () => {
  assert.deepEqual(M.validateChain(good), []);
});

test("rows must sum to 1 (with float tolerance)", () => {
  assert.deepEqual(M.validateChain({ states: ["A", "B", "C"], matrix: [[0.1, 0.2, 0.7], [1 / 3, 1 / 3, 1 / 3], [0, 0, 1]] }), []);
  const errs = M.validateChain({ states: ["A", "B"], matrix: [[0.5, 0.4], [0, 1]] });
  assert.equal(errs.length, 1);
  assert.match(errs[0], /Row "A" sums to 0.9/);
});

test("rejects bad shapes, values and names", () => {
  assert.match(M.validateChain({ states: [], matrix: [[1]] })[0], /empty 'matrix'/);
  assert.match(M.validateChain({ states: ["A", "B"], matrix: [[1, 0]] })[0], /2 rows/);
  assert.match(M.validateChain({ states: ["A", "B"], matrix: [[1], [0, 1]] })[0], /2 entries/);
  assert.match(M.validateChain({ states: ["A"], matrix: [[-0.1]] }).join(), /outside/);
  assert.match(M.validateChain({ states: ["A"], matrix: [[NaN]] }).join(), /not a number/);
  assert.match(M.validateChain({ states: ["A"], matrix: [["1"]] }).join(), /not a number/);
  assert.match(M.validateChain({ states: ["A", "A"], matrix: [[1, 0], [0, 1]] }).join(), /more than once/);
  assert.match(M.validateChain(null)[0], /object/);
});

test("zero-probability transitions are not edges", () => {
  const edges = M.edgesOf({ states: ["A", "B"], matrix: [[1, 0], [0.5, 0.5]] });
  assert.deepEqual(edges, [
    { from: 0, to: 0, p: 1 },
    { from: 1, to: 0, p: 0.5 },
    { from: 1, to: 1, p: 0.5 },
  ]);
});

test("edge width grows with probability", () => {
  assert.ok(M.edgeStyle(0.9).width > M.edgeStyle(0.1).width);
  assert.ok(M.edgeStyle(1).headHalfWidth > M.edgeStyle(1).width / 2, "arrowhead wider than the line");
});

const pts = (path) => path.match(/-?\d+(\.\d+)?/g).map(Number);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

test("straight edge starts on the source circle and its arrow tip touches the target circle", () => {
  const a = { x: 100, y: 100 }, b = { x: 400, y: 100 }, r = 30;
  const g = M.edgeGeometry(a, b, r, 0.5, false);
  const [sx, sy] = pts(g.path);
  assert.ok(Math.abs(dist({ x: sx, y: sy }, a) - r) < 0.01);
  assert.ok(Math.abs(dist(g.head[0], b) - r) < 0.01);
  assert.equal(g.hidden, false);
});

test("two-way edges bend to opposite sides so they don't overlap", () => {
  const a = { x: 100, y: 200 }, b = { x: 400, y: 200 }, r = 30;
  const ab = M.edgeGeometry(a, b, r, 0.5, true);
  const ba = M.edgeGeometry(b, a, r, 0.5, true);
  const ctrlY = (g) => pts(g.path)[3]; // Q control point y
  assert.ok(ctrlY(ab) < 200 && ctrlY(ba) > 200, `got ${ctrlY(ab)} and ${ctrlY(ba)}`);
  assert.ok(Math.abs(ab.label.y - ba.label.y) > 20, "labels are apart");
});

test("edges between overlapping nodes are hidden rather than drawn backwards", () => {
  assert.equal(M.edgeGeometry({ x: 0, y: 0 }, { x: 10, y: 0 }, 30, 0.5, false).hidden, true);
  // identical positions must not produce NaN
  const g = M.edgeGeometry({ x: 5, y: 5 }, { x: 5, y: 5 }, 30, 0.5, true);
  assert.ok(!g.path.includes("NaN"));
});

test("self-loop leaves and re-enters the node and points outward", () => {
  const c = { x: 200, y: 200 }, r = 30;
  const g = M.selfLoopGeometry(c, r, 0.4, { x: 0, y: -1 });
  const [sx, sy] = pts(g.path);
  assert.ok(Math.abs(dist({ x: sx, y: sy }, c) - r) < 0.01);
  assert.ok(Math.abs(dist(g.head[0], c) - r) < 0.01);
  assert.ok(g.label.y < c.y - r, "label sits above the node");
  assert.ok(!g.path.includes("NaN"));
});

test("circle layout keeps nodes inside the area", () => {
  for (const n of [1, 2, 5, 12]) {
    for (const p of M.circleLayout(n, 900, 600)) {
      assert.ok(p.x > 0 && p.x < 900 && p.y > 0 && p.y < 600);
    }
  }
});

test("setTransition rebalances the rest of the row proportionally", () => {
  const m = M.setTransition([[0.5, 0.3, 0.2], [0, 1, 0], [0, 0, 1]], 0, 0, 0.8);
  assert.deepEqual(m[0], [0.8, 0.12, 0.08]);
  assert.deepEqual(M.validateChain({ states: ["A", "B", "C"], matrix: m }), []);
});

test("setTransition sends the remainder to the self-loop when nothing else is there", () => {
  const m = M.setTransition([[0, 1], [0, 1]], 0, 1, 0.3);
  assert.deepEqual(m[0], [0.7, 0.3]);
  const m2 = M.setTransition([[1, 0, 0], [0, 1, 0], [0, 0, 1]], 0, 0, 0.4);
  assert.deepEqual(m2[0], [0.4, 0.3, 0.3]);
  assert.deepEqual(M.setTransition([[1]], 0, 0, 0.5)[0], [1]);
});

test("setTransition keeps rows summing to exactly 1 and rejects bad values", () => {
  const m = M.setTransition([[1 / 3, 1 / 3, 1 / 3], [0, 1, 0], [0, 0, 1]], 0, 1, 0.1);
  assert.equal(m[0].reduce((a, b) => a + b, 0), 1);
  assert.throws(() => M.setTransition([[1]], 0, 0, 1.5));
  assert.throws(() => M.setTransition([[1]], 0, 0, NaN));
});

test("checkStateName rejects empty and duplicate names", () => {
  assert.equal(M.checkStateName(["A", "B"], 0, "C"), "");
  assert.equal(M.checkStateName(["A", "B"], 0, "A"), "");
  assert.match(M.checkStateName(["A", "B"], 0, "B"), /already used/);
  assert.match(M.checkStateName(["A", "B"], 0, "  "), /empty/);
});

const B = { width: 900, height: 600 };
const R = 30;
const simulate = (pos, homes, dragged, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) pos = M.pushStep(pos, homes, dragged, R, 1 / 60, B);
  return pos;
};

test("pushStep: a node inside the zone is pushed directly away from the dragged one", () => {
  const homes = [{ x: 100, y: 300 }, { x: 170, y: 300 }]; // centres 70 apart < 2.5 r = 75
  const pos = M.pushStep(homes.map((p) => ({ ...p })), homes, 0, R, 1 / 60, B);
  assert.ok(pos[1].x > 170, "moved away");
  assert.equal(pos[1].y, 300, "along the line between centres");
  assert.deepEqual(pos[0], homes[0], "dragged node untouched");
});

test("pushStep: closer means faster (inverse distance)", () => {
  const step = (dx) => {
    const homes = [{ x: 100, y: 300 }, { x: 100 + dx, y: 300 }];
    return M.pushStep(homes.map((p) => ({ ...p })), homes, 0, R, 1 / 240, B)[1].x - (100 + dx);
  };
  assert.ok(step(62) > step(68) && step(68) > step(73) && step(73) > 0);
});

test("pushStep: nodes outside the zone are not affected", () => {
  const homes = [{ x: 100, y: 300 }, { x: 176, y: 300 }];
  const pos = M.pushStep(homes.map((p) => ({ ...p })), homes, 0, R, 1 / 60, B);
  assert.deepEqual(pos[1], homes[1]);
});

test("pushStep: circles never overlap, even if the dragged node lands on top", () => {
  const homes = [{ x: 300, y: 300 }, { x: 300, y: 300 }];
  const pos = M.pushStep(homes.map((p) => ({ ...p })), homes, 0, R, 1 / 60, B);
  const d = Math.hypot(pos[1].x - 300, pos[1].y - 300);
  assert.ok(d >= 2 * R - 1e-9 && Number.isFinite(d));
});

test("pushStep: a pushed node settles while held; released on its home, it settles further out", () => {
  const homes = [{ x: 100, y: 300 }, { x: 160, y: 300 }];
  let pos = simulate(homes.map((p) => ({ ...p })), homes, 0, 2);
  const held = pos[1].x;
  assert.ok(held > 160 && held < 100 + 2.5 * R, `settles inside the zone, got ${held}`);
  // Released right there: node 1 can't go back (node 0 sits on its home), so it settles a bit further out.
  const newHomes = M.settleHomes(pos, homes, 0, R, B);
  assert.ok(newHomes[1].x > held, `settles further out than it was held, got ${newHomes[1].x}`);
  pos = simulate(pos, newHomes, -1, 2);
  assert.ok(M.atRest(pos, newHomes), `comes to rest, got ${pos[1].x}`);
});

test("pushStep keeps pushed nodes inside the view", () => {
  const homes = [{ x: 60, y: 300 }, { x: R, y: 300 }];
  const pos = simulate(homes.map((p) => ({ ...p })), homes, 0, 1);
  assert.ok(pos[1].x >= R && pos[1].x <= B.width - R);
});

test("addTransition adds a new arrow at 0.1 and rebalances the row", () => {
  const { matrix, added } = M.addTransition([[0.5, 0.5, 0], [0, 1, 0], [0, 0, 1]], 0, 2);
  assert.equal(added, true);
  assert.deepEqual(matrix[0], [0.45, 0.45, 0.1]);
  assert.deepEqual(M.validateChain({ states: ["A", "B", "C"], matrix }), []);
});

test("addTransition leaves an existing arrow alone, and supports self-loops", () => {
  const m = [[0.5, 0.5], [0, 1]];
  const r = M.addTransition(m, 0, 1);
  assert.equal(r.added, false);
  assert.deepEqual(r.matrix, m);
  assert.notEqual(r.matrix, m, "returns a copy");
  const loop = M.addTransition([[0, 1], [1, 0]], 0, 0);
  assert.equal(loop.added, true);
  assert.deepEqual(loop.matrix[0], [0.1, 0.9]);
});

test("removeTransition scales the other arrows up so the row still sums to 1", () => {
  const r = M.removeTransition([[0.2, 0.3, 0.5], [0, 1, 0], [0, 0, 1]], 0, 2);
  assert.equal(r.removed, true);
  assert.deepEqual(r.matrix[0], [0.4, 0.6, 0]);
  const loop = M.removeTransition([[0.5, 0.5], [0, 1]], 0, 0);
  assert.deepEqual(loop.matrix[0], [0, 1]);
});

test("removeTransition refuses a state's only arrow or a missing one", () => {
  const only = M.removeTransition([[0, 1], [0, 1]], 0, 1);
  assert.equal(only.removed, false);
  assert.match(only.reason, /only arrow/);
  assert.deepEqual(only.matrix, [[0, 1], [0, 1]]);
  assert.equal(M.removeTransition([[1, 0], [0, 1]], 0, 0).removed, false, "self-loop that is the only arrow");
  assert.equal(M.removeTransition([[1, 0], [0, 1]], 0, 1).removed, false, "nothing to remove");
});

// ---- every node pushes every other node ----
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clone = (ps) => ps.map((p) => ({ ...p }));
const run = (pos, homes, dragged, seconds, check) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    pos = M.pushStep(pos, homes, dragged, R, 1 / 60, B);
    if (check) check(pos);
  }
  return pos;
};
const noOverlap = (pos) => {
  for (let i = 0; i < pos.length; i++)
    for (let j = i + 1; j < pos.length; j++)
      assert.ok(dist2(pos[i], pos[j]) >= 2 * R - 1e-6, `nodes ${i} and ${j} overlap: ${dist2(pos[i], pos[j])}`);
};

test("chain: dragging 1 into 2 pushes 2, and 2 pushes 3", () => {
  // 1 far left, 2 and 3 close together (80 apart, just outside range so they start at rest).
  const homes = [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 380, y: 300 }];
  let pos = clone(homes);
  const third = [];
  // Drag 1 toward 2 step by step, like a mouse.
  for (let x = 100; x <= 250; x += 5) {
    pos[0] = { x, y: 300 };
    pos = run(pos, homes, 0, 1 / 30, noOverlap);
    third.push(pos[2].x);
  }
  pos = run(pos, homes, 0, 1, noOverlap);
  assert.ok(pos[1].x > 300, `2 pushed, at ${pos[1].x}`);
  assert.ok(pos[2].x > 380, `3 pushed along by 2, at ${pos[2].x}`);
  assert.deepEqual(pos[0], { x: 250, y: 300 }, "dragged node never moves");
});

test("a lone undragged pair already in range pushes apart until the push and pull balance", () => {
  const homes = [{ x: 300, y: 300 }, { x: 365, y: 300 }];
  const pos = run(clone(homes), homes, -1, 3, noOverlap);
  assert.ok(pos[1].x - pos[0].x > 65, "moved apart");
  assert.ok(Math.abs((pos[0].x + pos[1].x) / 2 - 332.5) < 1e-6, "symmetric: neither is special");
});

test("after the dragged node leaves, pushed nodes go back home", () => {
  const homes = [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 380, y: 300 }];
  let pos = clone(homes);
  pos[0] = { x: 250, y: 300 };
  pos = run(pos, homes, 0, 1);
  pos[0] = { x: 100, y: 300 }; // dragged back away
  pos = run(pos, homes, 0, 3, noOverlap);
  assert.ok(M.atRest(pos, homes, 0), JSON.stringify(pos));
});

test("far nodes are never affected", () => {
  const homes = [{ x: 100, y: 100 }, { x: 160, y: 100 }, { x: 700, y: 500 }];
  const pos = run(clone(homes), homes, 0, 1);
  assert.deepEqual(pos[2], homes[2]);
});

test("no overlaps when the dragged node is dropped into a tight cluster", () => {
  const homes = [{ x: 100, y: 100 }, { x: 400, y: 300 }, { x: 470, y: 300 }, { x: 435, y: 362 }];
  let pos = clone(homes);
  pos[0] = { x: 435, y: 320 };
  pos = run(pos, homes, 0, 2, noOverlap);
});

test("settleHomes: dropped node keeps its spot; displaced nodes settle a little further out, cascading", () => {
  const homes = [{ x: 100, y: 300 }, { x: 300, y: 300 }, { x: 380, y: 300 }, { x: 700, y: 100 }];
  let pos = clone(homes);
  // Drag 1 onto 2's home and hold until things settle.
  for (let x = 100; x <= 300; x += 5) {
    pos[0] = { x, y: 300 };
    pos = run(pos, homes, 0, 1 / 30);
  }
  pos = run(pos, homes, 0, 2);
  const newHomes = M.settleHomes(pos, homes, 0, R, B);
  const range = 2.5 * R, gap = 0.25 * R;
  assert.deepEqual(newHomes[0], pos[0], "dropped node stays where it was let go");
  // 2 settles further from 1 than where the push left it (by the gap, and at least range + gap).
  assert.ok(Math.abs(dist2(newHomes[1], newHomes[0]) - (Math.max(dist2(pos[1], pos[0]), range) + gap)) < 1e-6);
  assert.ok(dist2(newHomes[1], newHomes[0]) > dist2(pos[1], pos[0]), "a little further than it was pushed");
  // 3 is displaced by 2's new home in turn.
  assert.ok(dist2(newHomes[2], newHomes[1]) >= range + gap - 1e-6);
  assert.deepEqual(newHomes[3], homes[3], "unrelated node keeps its home");
  // With these homes nothing pushes any more: it's a resting layout.
  const settled = run(clone(pos), newHomes, -1, 4, noOverlap);
  assert.ok(M.atRest(settled, newHomes), JSON.stringify(settled));
});

test("settleHomes leaves homes alone when the drop spot is clear", () => {
  const homes = [{ x: 100, y: 300 }, { x: 300, y: 300 }];
  const pos = [{ x: 500, y: 500 }, { x: 300, y: 300 }];
  const out = M.settleHomes(pos, homes, 0, R, B);
  assert.deepEqual(out[1], homes[1]);
  assert.deepEqual(out[0], pos[0]);
});

test("a node pinned against a wall or corner slides out instead of being overlapped", () => {
  for (const home of [{ x: 35, y: 300 }, { x: 35, y: 35 }]) {
    const homes = [{ x: home.x + 170, y: home.y }, home];
    let pos = clone(homes);
    for (let t = 0; t <= 28; t++) {
      pos[0] = { x: home.x + 170 - t * 5, y: home.y }; // drag straight at it
      pos = run(pos, homes, 0, 2 / 60);
      assert.ok(dist2(pos[0], pos[1]) >= 2 * R - 1, `overlap ${dist2(pos[0], pos[1])}`);
    }
    assert.ok(pos[1].x >= R && pos[1].y >= R, "still on screen");
  }
});

// ---- species groups, links and stepping ----
global.window = global.window || {};
require("../viz/examples.js");
const ECO = window.EXAMPLES["Grass, rabbits, foxes"];
const close = (a, b, eps = 1e-9) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps);
const sum = (r) => r.reduce((a, b) => a + b, 0);

test("every built-in example is a valid model", () => {
  for (const [name, chain] of Object.entries(window.EXAMPLES)) assert.deepEqual(M.validateModel(chain), [], name);
});

test("ecosystem example: three species of Low/Medium/High, starting Grass High, Rabbits Low, Foxes High", () => {
  const { model } = M.parseModel(ECO);
  assert.equal(model.grouped, true);
  assert.deepEqual(model.groups.map((g) => g.name), ["Grass", "Rabbits", "Foxes"]);
  model.groups.forEach((g) => assert.equal(g.states.length, 3));
  assert.deepEqual(model.start.map((i) => ECO.states[i]), ["Grass High", "Rabbits Low", "Foxes High"]);
  // The rabbit rows are exactly the ones in the design doc.
  assert.deepEqual(ECO.matrix[3].slice(3, 6), [0.5, 0.4, 0.1]);
  assert.deepEqual(ECO.matrix[4].slice(3, 6), [0.2, 0.5, 0.3]);
  assert.deepEqual(ECO.matrix[5].slice(3, 6), [0.1, 0.5, 0.4]);
});

test("shiftRow: blends with a one-level shift and always stays a valid row", () => {
  assert.ok(close(M.shiftRow([0.5, 0.4, 0.1], 0.2), [0.4, 0.42, 0.18]));
  assert.ok(close(M.shiftRow([0.5, 0.4, 0.1], -0.1), [0.54, 0.37, 0.09]));
  assert.deepEqual(M.shiftRow([0.5, 0.4, 0.1], 0), [0.5, 0.4, 0.1]);
  assert.ok(close(M.shiftRow([0.2, 0.3, 0.5], 1), [0, 0.2, 0.8]), "full shift up");
  assert.ok(close(M.shiftRow([0.2, 0.3, 0.5], -1), [0.5, 0.5, 0]), "full shift down");
  assert.ok(close(M.shiftRow([0.2, 0.3, 0.5], 5), M.shiftRow([0.2, 0.3, 0.5], 1)), "clamped to [-1, 1]");
  const rng = M.seededRandom(7);
  for (let t = 0; t < 500; t++) {
    const raw = [rng(), rng(), rng(), rng()];
    const row = raw.map((v) => v / sum(raw));
    const out = M.shiftRow(row, rng() * 2 - 1);
    assert.ok(Math.abs(sum(out) - 1) < 1e-12 && out.every((v) => v >= 0));
  }
});

test("groupOdds: links from the other species' CURRENT states tilt the row", () => {
  const { model } = M.parseModel(ECO);
  // Start: Grass High (+0.3 for rabbits), Foxes High (-0.4 for rabbits) => net -0.1 on Rabbits Low's row.
  const r = M.groupOdds(ECO, model, model.start, 1);
  assert.deepEqual(r.base, [0.5, 0.4, 0.1]);
  assert.ok(Math.abs(r.delta + 0.1) < 1e-12);
  assert.ok(close(r.probs, M.shiftRow([0.5, 0.4, 0.1], -0.1)));
  assert.deepEqual(r.reasons.map((l) => ECO.states[l.ifState]).sort(), ["Foxes High", "Grass High"]);
  // Foxes: Rabbits Low => -0.4 on Foxes High's row.
  const f = M.groupOdds(ECO, model, model.start, 2);
  assert.ok(close(f.probs, M.shiftRow([0.2, 0.4, 0.4], -0.4)));
  // Grass: Rabbits Low => +0.2 on Grass High's row (already at the top).
  const g = M.groupOdds(ECO, model, model.start, 0);
  assert.ok(close(g.probs, M.shiftRow([0.05, 0.35, 0.6], 0.2)));
  for (const o of [r, f, g]) assert.ok(Math.abs(sum(o.probs) - 1) < 1e-12);
});

test("sampleIndex follows the probabilities and never picks a zero", () => {
  assert.equal(M.sampleIndex([0.2, 0.3, 0.5], 0), 0);
  assert.equal(M.sampleIndex([0.2, 0.3, 0.5], 0.19999), 0);
  assert.equal(M.sampleIndex([0.2, 0.3, 0.5], 0.2), 1);
  assert.equal(M.sampleIndex([0.2, 0.3, 0.5], 0.99999), 2);
  assert.equal(M.sampleIndex([0, 1, 0], 0.5), 1);
  assert.equal(M.sampleIndex([0.5, 0.5, 0], 0.9999999999), 1, "never the zero at the end");
  const rng = M.seededRandom(42), counts = [0, 0, 0], N = 100000;
  for (let t = 0; t < N; t++) counts[M.sampleIndex([0.2, 0.3, 0.5], rng())]++;
  counts.forEach((c, k) => assert.ok(Math.abs(c / N - [0.2, 0.3, 0.5][k]) < 0.006, `${k}: ${c / N}`));
});

test("stepModel: each species moves within its own states, all at once, with the right frequencies", () => {
  const { model } = M.parseModel(ECO);
  const rng = M.seededRandom(3);
  const expected = model.groups.map((_, g) => M.groupOdds(ECO, model, model.start, g).probs);
  const counts = model.groups.map(() => [0, 0, 0]);
  const N = 60000;
  for (let t = 0; t < N; t++) {
    const next = M.stepModel(ECO, model, model.start, rng);
    next.forEach((s, g) => {
      assert.equal(model.groupOf[s], g, "stays in its own species");
      counts[g][model.groups[g].states.indexOf(s)]++;
    });
  }
  counts.forEach((c, g) => c.forEach((n, k) => assert.ok(Math.abs(n / N - expected[g][k]) < 0.01, `${g}/${k}: ${n / N} vs ${expected[g][k]}`)));
});

test("stepModel is a simultaneous update: links read the states from before the step", () => {
  const { model } = M.parseModel(ECO);
  // A rigged rng: first draw (grass) picks the top, then rabbits, then foxes.
  const draws = [0.999, 0.999, 0.999];
  const rng = () => draws.shift();
  const next = M.stepModel(ECO, model, model.start, rng);
  // Rabbits' odds must come from Foxes HIGH (the old state), whatever foxes move to.
  const old = M.groupOdds(ECO, model, model.start, 1);
  assert.equal(next[1], old.states[M.sampleIndex(old.probs, 0.999)]);
});

test("same seed gives the same run", () => {
  const { model } = M.parseModel(ECO);
  const run = (seed) => {
    const rng = M.seededRandom(seed);
    let cur = model.start;
    const seen = [];
    for (let t = 0; t < 50; t++) seen.push((cur = M.stepModel(ECO, model, cur, rng)).join());
    return seen.join("|");
  };
  assert.equal(run(11), run(11));
  assert.notEqual(run(11), run(12));
});

test("chains without groups step as one token along its row", () => {
  const chain = window.EXAMPLES["Cycle"];
  const { model } = M.parseModel(chain);
  assert.equal(model.grouped, false);
  let cur = model.start;
  const seen = [];
  for (let t = 0; t < 6; t++) seen.push(chain.states[(cur = M.stepModel(chain, model, cur))[0]]);
  assert.deepEqual(seen, ["B", "C", "D", "E", "A", "B"]);
});

test("parseModel rejects arrows between groups, bad links and bad starts", () => {
  const base = JSON.parse(JSON.stringify(ECO));
  const cross = JSON.parse(JSON.stringify(base));
  cross.matrix[3] = [0.1, 0, 0, 0.4, 0.4, 0.1, 0, 0, 0];
  assert.match(M.validateModel(cross).join(), /belongs to another group/);
  const badLink = JSON.parse(JSON.stringify(base));
  badLink.links.push({ if: "Wolves High", then: "Rabbits", shift: -0.1 });
  assert.match(M.validateModel(badLink).join(), /"if" must be a state/);
  const badShift = JSON.parse(JSON.stringify(base));
  badShift.links[0].shift = 2;
  assert.match(M.validateModel(badShift).join(), /shift/);
  const badStart = JSON.parse(JSON.stringify(base));
  badStart.start = ["Rabbits Low", "Rabbits Medium", "Foxes High"];
  assert.match(M.validateModel(badStart).join(), /Two start states are in group "Rabbits"/);
  assert.match(M.validateModel({ ...base, start: ["Wolves"] }).join(), /not a state/);
  // A state no group lists is allowed: it is "not in a system".
  const missing = JSON.parse(JSON.stringify(base));
  missing.groups[2].states.pop(); // Foxes High
  missing.links = missing.links.filter((l) => l.if !== "Foxes High");
  missing.start = ["Grass High", "Rabbits Low", "Foxes Low"];
  // Foxes High still has arrows to Foxes Low/Medium, which are now in another group.
  assert.match(M.validateModel(missing).join(), /belongs to another group/);
});

test("states outside every system form one unnamed group, last, with its own start", () => {
  const c = {
    states: ["A", "B", "X", "Y"],
    matrix: [[0.5, 0.5, 0, 0], [0.5, 0.5, 0, 0], [0, 0, 0.2, 0.8], [0, 0, 0.6, 0.4]],
    groups: [{ name: "AB", states: ["A", "B"] }],
    links: [{ if: "X", then: "AB", shift: 0.5 }],
    start: ["Y", "B"], // any order, one per group
  };
  assert.deepEqual(M.validateModel(c), []);
  const { model } = M.parseModel(c);
  assert.equal(model.groups.length, 2);
  assert.ok(model.groups[1].implicit && model.groups[1].name === "");
  assert.deepEqual(model.groups[1].states, [2, 3]);
  assert.deepEqual(model.start, [1, 3]);
  // Links can come from a loose state but can't point at the unnamed group.
  assert.match(M.validateModel({ ...c, links: [{ if: "A", then: "", shift: 0.1 }] }).join(), /"then" must be a group name/);
  // Round trip: the unnamed group isn't written, its start is (after the named ones).
  assert.deepEqual(M.modelToJson(c.states, c.matrix, model), { ...c, start: ["B", "Y"] });
  // Stepping moves both groups.
  const next = M.stepModel(c, model, model.start, M.seededRandom(3));
  assert.equal(next.length, 2);
  assert.ok([0, 1].includes(next[0]) && [2, 3].includes(next[1]));
  // Missing starts default to each group's lowest level.
  assert.deepEqual(M.parseModel({ ...c, start: undefined }).model.start, [0, 2]);
});

test("modelToJson round-trips the ecosystem example", () => {
  const { model } = M.parseModel(ECO);
  assert.deepEqual(M.modelToJson(ECO.states, ECO.matrix, model), JSON.parse(JSON.stringify(ECO)));
});

// ---- the simple two-species example ----
const SIMPLE = window.EXAMPLES["Rabbits and foxes (simple)"];

test("simple example: two species, each Low or High, starting Rabbits Low and Foxes High", () => {
  const { model } = M.parseModel(SIMPLE);
  assert.deepEqual(model.groups.map((g) => g.name), ["Rabbits", "Foxes"]);
  assert.deepEqual(model.groups.map((g) => g.states.map((i) => SIMPLE.states[i])), [["Rabbits Low", "Rabbits High"], ["Foxes Low", "Foxes High"]]);
  assert.deepEqual(model.start.map((i) => SIMPLE.states[i]), ["Rabbits Low", "Foxes High"]);
  SIMPLE.matrix.forEach((row) => assert.equal(sum(row), 1));
  // each state's effect on the other species: two links per species, opposite directions
  assert.equal(SIMPLE.links.length, 4);
});

test("simple example: chance of being High next turn for every combination (the table in GAME_DESIGN.md)", () => {
  const { model } = M.parseModel(SIMPLE);
  const idx = (s) => SIMPLE.states.indexOf(s);
  const table = {
    "Rabbits Low|Foxes Low": [0.7, 0.15],
    "Rabbits Low|Foxes High": [0.2, 0.3],
    "Rabbits High|Foxes Low": [0.85, 0.65],
    "Rabbits High|Foxes High": [0.35, 0.8],
  };
  for (const [key, [rabbitsHigh, foxesHigh]] of Object.entries(table)) {
    const cur = key.split("|").map(idx);
    const r = M.groupOdds(SIMPLE, model, cur, 0).probs;
    const f = M.groupOdds(SIMPLE, model, cur, 1).probs;
    assert.ok(Math.abs(r[1] - rabbitsHigh) < 1e-12, `${key}: rabbits ${r[1]}`);
    assert.ok(Math.abs(f[1] - foxesHigh) < 1e-12, `${key}: foxes ${f[1]}`);
    assert.ok(Math.abs(sum(r) - 1) < 1e-12 && Math.abs(sum(f) - 1) < 1e-12);
  }
});

test("simple example: Foxes High always lowers rabbits' chances, Rabbits High always raises foxes'", () => {
  const { model } = M.parseModel(SIMPLE);
  const idx = (s) => SIMPLE.states.indexOf(s);
  for (const r of ["Rabbits Low", "Rabbits High"]) {
    const withFoxHigh = M.groupOdds(SIMPLE, model, [idx(r), idx("Foxes High")], 0).probs[1];
    const withFoxLow = M.groupOdds(SIMPLE, model, [idx(r), idx("Foxes Low")], 0).probs[1];
    const plain = SIMPLE.matrix[idx(r)][idx("Rabbits High")];
    assert.ok(withFoxHigh < plain && plain < withFoxLow);
  }
  for (const f of ["Foxes Low", "Foxes High"]) {
    const withRabbitHigh = M.groupOdds(SIMPLE, model, [idx("Rabbits High"), idx(f)], 1).probs[1];
    const withRabbitLow = M.groupOdds(SIMPLE, model, [idx("Rabbits Low"), idx(f)], 1).probs[1];
    const plain = SIMPLE.matrix[idx(f)][idx("Foxes High")];
    assert.ok(withRabbitLow < plain && plain < withRabbitHigh);
  }
});

test("simple example: stepping matches the odds and produces the predator-prey cycle", () => {
  const { model } = M.parseModel(SIMPLE);
  const rng = M.seededRandom(5);
  // From the start (Rabbits Low, Foxes High): P(Rabbits High) = 0.2, P(Foxes High) = 0.3
  let rh = 0, fh = 0;
  const N = 50000;
  for (let t = 0; t < N; t++) {
    const [r, f] = M.stepModel(SIMPLE, model, model.start, rng);
    if (SIMPLE.states[r] === "Rabbits High") rh++;
    if (SIMPLE.states[f] === "Foxes High") fh++;
  }
  assert.ok(Math.abs(rh / N - 0.2) < 0.01 && Math.abs(fh / N - 0.3) < 0.01, `${rh / N} ${fh / N}`);
  // Over a long run, the most common move out of each combination follows the cycle:
  // (R Low, F High) -> foxes drop; (R Low, F Low) -> rabbits rise; (R High, F Low) -> foxes rise; (R High, F High) -> rabbits drop.
  const key = (c) => c.map((i) => SIMPLE.states[i].split(" ")[1][0]).join("");
  const counts = {};
  let cur = model.start;
  for (let t = 0; t < 100000; t++) {
    const next = M.stepModel(SIMPLE, model, cur, rng);
    const k = key(cur) + ">" + key(next);
    counts[k] = (counts[k] || 0) + 1;
    cur = next;
  }
  assert.ok(counts["LH>LL"] > counts["LH>HH"], "foxes starve before rabbits recover");
  assert.ok(counts["LL>HL"] > counts["LL>LH"], "with few foxes, rabbits recover");
  assert.ok(counts["HL>HH"] > counts["HL>LL"], "with many rabbits, foxes recover");
  assert.ok(counts["HH>LH"] > counts["HH>HL"], "with many foxes, rabbits drop");
});

// ---- adding and removing states ----
test("addState: plain chain gets a new state that stays put, everything else unchanged", () => {
  const c = window.EXAMPLES["Weather"];
  const { chain, name } = M.addState(c);
  assert.equal(name, "New state");
  assert.deepEqual(M.validateModel(chain), []);
  assert.deepEqual(chain.matrix[3], [0, 0, 0, 1]);
  chain.matrix.slice(0, 3).forEach((row, i) => assert.deepEqual(row, [...c.matrix[i], 0]));
  assert.equal(M.addState(chain).name, "New state 2", "names stay unique");
  assert.equal(c.states.length, 3, "input not changed");
});

test("addState: in a system it becomes the new top level; without one it is outside every system", () => {
  assert.match(M.addState(SIMPLE, "Wolves").error, /no system/);
  const loose = M.addState(SIMPLE);
  assert.equal(loose.name, "New state");
  assert.deepEqual(M.validateModel(loose.chain), []);
  assert.ok(!loose.chain.groups.some((g) => g.states.includes("New state")));
  assert.equal(M.parseModel(loose.chain).model.groups.length, 3);
  const { chain, name } = M.addState(SIMPLE, "Foxes");
  assert.equal(name, "Foxes new");
  assert.deepEqual(M.validateModel(chain), []);
  assert.deepEqual(chain.groups[1].states, ["Foxes Low", "Foxes High", "Foxes new"]);
  assert.deepEqual(chain.links, SIMPLE.links);
  assert.deepEqual(chain.start, SIMPLE.start);
});

test("removeState: arrows to and from it go; other rows scale up to sum to 1", () => {
  const c = window.EXAMPLES["Weather"]; // Sunny [0.7,0.2,0.1], Cloudy [0.3,0.4,0.3], Rainy [0.2,0.4,0.4]
  const { chain, fallbacks } = M.removeState(c, "Rainy");
  assert.deepEqual(chain.states, ["Sunny", "Cloudy"]);
  assert.ok(close(chain.matrix[0], [0.7 / 0.9, 0.2 / 0.9], 1e-8));
  assert.ok(close(chain.matrix[1], [0.3 / 0.7, 0.4 / 0.7], 1e-8));
  chain.matrix.forEach((row) => assert.equal(sum(row), 1));
  assert.deepEqual(M.validateModel(chain), []);
  assert.deepEqual(fallbacks, []);
  assert.equal(c.states.length, 3, "input not changed");
});

test("removeState: a state whose only arrow went to the removed one now stays put", () => {
  const c = window.EXAMPLES["Cycle"]; // A->B->C->D->E->A
  const { chain, fallbacks, replacement } = M.removeState(c, "C");
  assert.deepEqual(fallbacks, ["B"]);
  assert.deepEqual(chain.matrix[chain.states.indexOf("B")], [0, 1, 0, 0]);
  assert.deepEqual(M.validateModel(chain), []);
  assert.equal(replacement, "B");
  assert.equal(M.removeState(c, "A").replacement, "B", "lowest/first: the next one up takes over");
});

test("removeState: links, groups and start stay consistent", () => {
  const { chain, removedLinks, replacement } = M.removeState(SIMPLE, "Foxes High");
  assert.deepEqual(M.validateModel(chain), []);
  assert.deepEqual(chain.groups[1].states, ["Foxes Low"]);
  assert.deepEqual(removedLinks.map((l) => l.if), ["Foxes High"]);
  assert.ok(chain.links.every((l) => l.if !== "Foxes High"));
  assert.equal(chain.links.length, 3);
  assert.equal(replacement, "Foxes Low");
  assert.deepEqual(chain.start, ["Rabbits Low", "Foxes Low"]);
  // Foxes Low's arrow to Foxes High is gone, so it now stays put.
  assert.deepEqual(chain.matrix[chain.states.indexOf("Foxes Low")], [0, 0, 1]);
  // Stepping still works.
  const { model } = M.parseModel(chain);
  const next = M.stepModel(chain, model, model.start, M.seededRandom(1));
  assert.equal(chain.states[next[1]], "Foxes Low");
});

test("removeState: middle level in a 3-level group; the level below takes over", () => {
  const { chain, replacement } = M.removeState(ECO, "Rabbits Medium");
  assert.deepEqual(M.validateModel(chain), []);
  assert.equal(replacement, "Rabbits Low");
  assert.deepEqual(chain.groups[1].states, ["Rabbits Low", "Rabbits High"]);
  const r = (s) => chain.matrix[chain.states.indexOf(s)];
  const ix = (s) => chain.states.indexOf(s);
  assert.ok(close([r("Rabbits Low")[ix("Rabbits Low")], r("Rabbits Low")[ix("Rabbits High")]], [0.5 / 0.6, 0.1 / 0.6], 1e-8));
  assert.ok(close([r("Rabbits High")[ix("Rabbits Low")], r("Rabbits High")[ix("Rabbits High")]], [0.2, 0.8], 1e-8));
  // Grass and Foxes rows untouched (apart from losing a zero column).
  assert.deepEqual(r("Grass High").slice(0, 3), [0.05, 0.35, 0.6]);
});

test("removeState refuses the last state of a chain or a group", () => {
  assert.match(M.removeState({ states: ["A"], matrix: [[1]] }, "A").error, /at least one/);
  const one = M.removeState(SIMPLE, "Foxes High").chain;
  assert.match(M.removeState(one, "Foxes Low").error, /only state left in Foxes/);
  assert.match(M.removeState(SIMPLE, "Wolves").error, /no state/);
});

test("freeSpot finds a place clear of every node and inside the view", () => {
  const B = { width: 900, height: 600 };
  const ps = [{ x: 450, y: 300 }, { x: 530, y: 300 }, { x: 450, y: 380 }];
  const p = M.freeSpot(ps, { x: 450, y: 300 }, 30, B);
  ps.forEach((q) => assert.ok(Math.hypot(p.x - q.x, p.y - q.y) >= 85));
  assert.ok(p.x >= 30 && p.x <= 870 && p.y >= 30 && p.y <= 570);
  assert.deepEqual(M.freeSpot(ps, { x: 100, y: 100 }, 30, B), { x: 100, y: 100 }, "already clear");
});

// ---- starting state ----
test("plain chains keep a chosen start state through JSON", () => {
  const c = window.EXAMPLES["Weather"];
  const { model } = M.parseModel(c);
  assert.equal(M.modelToJson(c.states, c.matrix, model).start, undefined, "default start (first state) isn't written");
  model.start = [2];
  const json = M.modelToJson(c.states, c.matrix, model);
  assert.deepEqual(json.start, ["Rainy"]);
  assert.deepEqual(M.parseModel(json).model.start, [2]);
  assert.deepEqual(M.validateModel(json), []);
  // removing that start state hands it to the previous state
  assert.deepEqual(M.removeState(json, "Rainy").chain.start, ["Cloudy"]);
});

test("grouped start changes survive JSON and validate", () => {
  const { model } = M.parseModel(SIMPLE);
  model.start = [SIMPLE.states.indexOf("Rabbits High"), SIMPLE.states.indexOf("Foxes Low")];
  const json = M.modelToJson(SIMPLE.states, SIMPLE.matrix, model);
  assert.deepEqual(json.start, ["Rabbits High", "Foxes Low"]);
  assert.deepEqual(M.validateModel(json), []);
});

test("freeSpot keeps a clicked point when it is clear, else moves just enough", () => {
  const B = { width: 900, height: 600 };
  const ps = [{ x: 300, y: 300 }];
  assert.deepEqual(M.freeSpot(ps, { x: 500, y: 300 }, 30, B, 75), { x: 500, y: 300 });
  const p = M.freeSpot(ps, { x: 320, y: 300 }, 30, B, 75);
  const d = Math.hypot(p.x - 300, p.y - 300);
  assert.ok(d >= 75 && d < 75 + 3 * 30, `moved to ${d}`);
});

test("an empty chain is valid, round-trips and steps to nothing", () => {
  assert.deepStrictEqual(M.validateChain({ states: [], matrix: [] }), []);
  assert.deepStrictEqual(M.validateModel({ states: [], matrix: [] }), []);
  const { model } = M.parseModel({ states: [], matrix: [] });
  assert.strictEqual(model.grouped, false);
  assert.deepStrictEqual(model.start, []);
  assert.deepStrictEqual(M.modelToJson([], [], model), { states: [], matrix: [] });
  assert.deepStrictEqual(M.stepModel({ states: [], matrix: [] }, model, [], M.seededRandom(1)), []);
  assert.deepStrictEqual(M.circleLayout(0, 600, 400), []);
  const added = M.addState({ states: [], matrix: [] }).chain;
  assert.deepStrictEqual(added.states, ["New state"]);
  assert.deepStrictEqual(added.matrix, [[1]]);
  assert.deepStrictEqual(M.validateModel(added), []);
});

// ---------- systems: box-select to name a group of states ----------
const WEATHER = window.EXAMPLES["Weather"];
const rowsOk = (c) => c.matrix.every((r) => Math.abs(r.reduce((a, b) => a + b, 0) - 1) < 1e-9);

test("makeSystem on a plain chain: picked states become the system, the rest stay outside", () => {
  // Weather: Sunny, Cloudy, Rainy, all connected to each other.
  const res = M.makeSystem(WEATHER, ["Cloudy", "Sunny"], " Sky ");
  assert.ok(!res.error, res.error);
  const c = res.chain;
  assert.deepEqual(M.validateModel(c), []);
  assert.deepEqual(c.groups.map((g) => [g.name, g.states]), [["Sky", ["Cloudy", "Sunny"]]]);
  assert.equal(res.other, undefined);
  // Every arrow between Rainy and the others is cut, rows still add to 1.
  assert.ok(rowsOk(c));
  const R = c.states.indexOf("Rainy");
  assert.deepEqual(c.matrix[R], c.states.map((_, j) => (j === R ? 1 : 0)));
  assert.deepEqual(res.fallbacks, []); // Rainy had a self-loop to keep
  assert.equal(res.removedArrows.length, 4);
  assert.ok(Math.abs(c.matrix[0][0] - 0.7 / 0.9) < 1e-8 && Math.abs(c.matrix[0][1] - 0.2 / 0.9) < 1e-8);
  assert.deepEqual(c.start, ["Sunny", "Rainy"]); // Sunny was the start; Rainy is the only loose state
  assert.ok(c.groups[0].color);
  const { model } = M.parseModel(c);
  assert.ok(model.groups[1].implicit);
});

test("makeSystem picking every state of a plain chain gives one system and no arrows cut", () => {
  const res = M.makeSystem(WEATHER, ["Rainy", "Cloudy", "Sunny"], "Sky");
  assert.deepEqual(res.chain.groups.map((g) => g.name), ["Sky"]);
  assert.equal(res.removedArrows.length, 0);
  assert.deepEqual(res.chain.matrix, WEATHER.matrix);
  assert.deepEqual(M.validateModel(res.chain), []);
  assert.equal(M.parseModel(res.chain).model.groups.length, 1);
});

test("makeSystem in a grouped chain: moves states out of their old systems and cleans links", () => {
  // Take Rabbits High and Foxes High into a new system.
  const res = M.makeSystem(ECO, ["Rabbits High", "Foxes High"], "Top");
  const c = res.chain;
  assert.deepEqual(M.validateModel(c), []);
  assert.deepEqual(c.groups.map((g) => g.name), ["Grass", "Rabbits", "Foxes", "Top"]);
  assert.deepEqual(c.groups[1].states, ["Rabbits Low", "Rabbits Medium"]);
  assert.deepEqual(res.emptied, []);
  assert.ok(rowsOk(c));
  // Links from Rabbits High / Foxes High still exist (they now trigger from inside Top).
  assert.ok(c.links.some((l) => l.if === "Rabbits High" && l.then === "Grass"));
  // Foxes High -> Rabbits stays; nothing links into Top, so nothing to drop there.
  assert.ok(c.links.some((l) => l.if === "Foxes High" && l.then === "Rabbits"));
  assert.equal(c.start[3], "Foxes High"); // Foxes High was a start
  assert.equal(c.start[2], "Foxes Low");
});

test("makeSystem drops links that would point into their own system and systems swallowed whole", () => {
  const res = M.makeSystem(SIMPLE, ["Rabbits Low", "Rabbits High", "Foxes Low"], "Mix");
  const c = res.chain;
  assert.deepEqual(M.validateModel(c), []);
  assert.deepEqual(res.emptied, ["Rabbits"]);
  assert.deepEqual(c.groups.map((g) => g.name), ["Foxes", "Mix"]);
  // Links into Rabbits vanish with it; Rabbits High/Low -> Foxes stay; Foxes Low is now outside Foxes.
  assert.deepEqual(c.links.map((l) => `${l.if}>${l.then}`).sort(), ["Rabbits High>Foxes", "Rabbits Low>Foxes"]);
  assert.equal(res.removedLinks.length, 2);
  // Foxes High only had arrows to Foxes Low and itself -> keeps its self-loop.
  const FH = c.states.indexOf("Foxes High");
  assert.equal(c.matrix[FH][FH], 1);
});

test("makeSystem reuses the name of a system it swallowed whole without inheriting its links", () => {
  const res = M.makeSystem(SIMPLE, ["Rabbits Low", "Rabbits High"], "Rabbits");
  assert.deepEqual(M.validateModel(res.chain), []);
  assert.deepEqual(res.chain.groups.map((g) => g.name), ["Foxes", "Rabbits"]);
  assert.ok(!res.chain.links.some((l) => l.then === "Rabbits"));
});

test("makeSystem refuses empty picks, unknown states and taken names", () => {
  assert.match(M.makeSystem(WEATHER, [], "X").error, /at least one/);
  assert.match(M.makeSystem(WEATHER, ["Foggy"], "X").error, /no state/);
  assert.match(M.makeSystem(WEATHER, ["Sunny"], "  ").error, /needs a name/);
  assert.match(M.makeSystem(ECO, ["Grass Low"], "Foxes").error, /already a system/);
  // "Other" is an ordinary name now.
  assert.deepEqual(M.makeSystem(WEATHER, ["Sunny"], "Other").chain.groups.map((g) => g.name), ["Other"]);
});

test("renameSystem renames the group and the links that point at it", () => {
  const res = M.renameSystem(SIMPLE, "Rabbits", "Hares");
  assert.deepEqual(M.validateModel(res.chain), []);
  assert.deepEqual(res.chain.groups.map((g) => g.name), ["Hares", "Foxes"]);
  assert.equal(res.chain.links.filter((l) => l.then === "Hares").length, 2);
  assert.match(M.renameSystem(SIMPLE, "Rabbits", "Foxes").error, /already/);
  assert.ok(!M.renameSystem(SIMPLE, "Rabbits", "Rabbits").error);
  assert.match(M.renameSystem(WEATHER, "Sky", "X").error, /no system/);
});

test("removeSystem removes the name; its states stay, outside every system", () => {
  const res = M.removeSystem(SIMPLE, "Rabbits");
  assert.deepEqual(M.validateModel(res.chain), []);
  assert.deepEqual(res.chain.groups.map((g) => g.name), ["Foxes"]);
  assert.deepEqual(res.chain.states, SIMPLE.states); // nothing deleted
  assert.deepEqual(res.chain.matrix, SIMPLE.matrix); // no arrows cut
  assert.deepEqual(res.removedArrows, []);
  // Links into Rabbits are gone; links from rabbit states to Foxes stay.
  assert.ok(!res.chain.links.some((l) => l.then === "Rabbits"));
  assert.equal(res.chain.links.filter((l) => l.then === "Foxes").length, 2);
  assert.equal(res.removedLinks.length, 2);
  const { model } = M.parseModel(res.chain);
  assert.equal(model.groups.length, 2);
  assert.ok(model.groups[1].implicit);
  assert.deepEqual(model.groups[1].states.map((i) => res.chain.states[i]), ["Rabbits Low", "Rabbits High"]);
  assert.deepEqual(res.chain.start, ["Foxes High", "Rabbits Low"]); // starts kept
  // Step still works with the loose group.
  assert.equal(M.stepModel(res.chain, model, model.start, M.seededRandom(9)).length, 2);
  // Removing the last system gives a plain chain (links dropped).
  const plain = M.removeSystem(res.chain, "Foxes");
  assert.equal(plain.chain.groups, undefined);
  assert.equal(plain.chain.links, undefined);
  assert.deepEqual(M.validateModel(plain.chain), []);
  assert.deepEqual(plain.chain.matrix, SIMPLE.matrix);
  // Start: the plain chain starts at the first start it finds in chain order (Rabbits Low = first state).
  assert.equal(plain.chain.start, undefined);
  // From the 3-species example: remove Foxes, Grass/Rabbits untouched.
  const eco = M.removeSystem(ECO, "Foxes");
  assert.deepEqual(M.validateModel(eco.chain), []);
  assert.deepEqual(eco.chain.groups.map((g) => g.name), ["Grass", "Rabbits"]);
  assert.ok(eco.chain.links.some((l) => l.if === "Foxes High" && l.then === "Rabbits"));
  assert.ok(!eco.chain.links.some((l) => l.then === "Foxes"));
  assert.match(M.removeSystem(WEATHER, "Sky").error, /no systems/);
});

test("removeState works for states outside every system", () => {
  const res = M.removeSystem(SIMPLE, "Rabbits");
  const r = M.removeState(res.chain, "Rabbits Low");
  assert.equal(r.replacement, "Rabbits High");
  assert.deepEqual(M.validateModel(r.chain), []);
  assert.deepEqual(r.chain.start, ["Foxes High", "Rabbits High"]);
  const r2 = M.removeState(r.chain, "Rabbits High"); // the last loose state
  assert.deepEqual(M.validateModel(r2.chain), []);
  assert.deepEqual(r2.chain.start, ["Foxes High"]);
});

test("setEffects / effectsBetween: edit how one system affects another", () => {
  assert.deepEqual(M.effectsBetween(SIMPLE, "Foxes", "Rabbits"), { "Foxes Low": 0.5, "Foxes High": -0.5 });
  // Replace: only Foxes High matters now, and more strongly.
  const r = M.setEffects(SIMPLE, "Foxes", "Rabbits", { "Foxes Low": "", "Foxes High": "-0.8" });
  assert.ok(!r.error, r.error);
  assert.equal(r.count, 1);
  assert.deepEqual(M.validateModel(r.chain), []);
  assert.deepEqual(M.effectsBetween(r.chain, "Foxes", "Rabbits"), { "Foxes High": -0.8 });
  // Rabbits -> Foxes untouched.
  assert.deepEqual(M.effectsBetween(r.chain, "Rabbits", "Foxes"), M.effectsBetween(SIMPLE, "Rabbits", "Foxes"));
  // The new effect changes the odds: with Foxes High, rabbits lean down by 0.8.
  const { model } = M.parseModel(r.chain);
  const odds = M.groupOdds(r.chain, model, model.start, 0); // Rabbits, start Rabbits Low / Foxes High
  assert.ok(Math.abs(odds.delta - -0.8) < 1e-9);
  // A brand new pair, written in level order; the unicode minus is accepted.
  const eco = M.setEffects(ECO, "Grass", "Foxes", { "Grass High": 0.2, "Grass Low": "−0.1" });
  assert.deepEqual(M.validateModel(eco.chain), []);
  const added = eco.chain.links.slice(-2);
  assert.deepEqual(added, [{ if: "Grass Low", then: "Foxes", shift: -0.1 }, { if: "Grass High", then: "Foxes", shift: 0.2 }]);
  // Clearing all effects removes the links.
  const none = M.setEffects(SIMPLE, "Foxes", "Rabbits", {});
  assert.equal(none.count, 0);
  assert.deepEqual(M.effectsBetween(none.chain, "Foxes", "Rabbits"), {});
  // Refusals.
  assert.match(M.setEffects(SIMPLE, "Foxes", "Foxes", {}).error, /itself/);
  assert.match(M.setEffects(SIMPLE, "Wolves", "Foxes", {}).error, /no system/);
  assert.match(M.setEffects(SIMPLE, "Foxes", "Rabbits", { "Foxes High": 1.5 }).error, /-1 to 1/);
  assert.match(M.setEffects(SIMPLE, "Foxes", "Rabbits", { "Foxes High": "lots" }).error, /-1 to 1/);
  assert.match(M.setEffects(SIMPLE, "Foxes", "Rabbits", { "Rabbits Low": 0.1 }).error, /not in Foxes/);
});

test("copyStates keeps arrows, systems, effects and starts among the copied states only", () => {
  const c = M.copyStates(ECO, ["Rabbits Low", "Rabbits Medium", "Foxes High"], { "Rabbits Low": { x: 1, y: 2 } });
  assert.deepEqual(c.states, ["Rabbits Low", "Rabbits Medium", "Foxes High"]);
  assert.ok(rowsOk(c));
  // Rabbits Low [.5 .4 .1] -> only Low/Medium copied: [.5 .4] / .9
  assert.ok(Math.abs(c.matrix[0][0] - 0.5 / 0.9) < 1e-8 && c.matrix[0][2] === 0);
  // Foxes High's arrows all went to foxes that weren't copied, except its self-loop (.4) -> 1.
  assert.deepEqual(c.matrix[2], [0, 0, 1]);
  assert.deepEqual(c.groups.map((g) => [g.name, g.states]), [["Rabbits", ["Rabbits Low", "Rabbits Medium"]], ["Foxes", ["Foxes High"]]]);
  // Effects among copied systems: Foxes High -> Rabbits, Rabbits Low -> Foxes.
  assert.deepEqual(c.links.filter((l) => !l.outside).map((l) => `${l.if}>${l.then}`).sort(), ["Foxes High>Rabbits", "Rabbits Low>Foxes"]);
  // Effects on systems left behind (Grass) are kept, marked outside.
  const out = c.links.filter((l) => l.outside);
  assert.ok(out.length > 0 && out.every((l) => l.then === "Grass" && ["Rabbits Low", "Rabbits Medium", "Foxes High"].includes(l.if)));
  assert.equal(c.links.length, ECO.links.filter((l) => ["Rabbits Low", "Rabbits Medium", "Foxes High"].includes(l.if)).length);
  assert.deepEqual(c.start, ["Rabbits Low", "Foxes High"]);
  assert.deepEqual(c.positions, { "Rabbits Low": { x: 1, y: 2 } });
});

test("pasteStates into the same chain renames clashes and keeps systems and effects", () => {
  const clip = M.copyStates(SIMPLE, SIMPLE.states); // everything
  const res = M.pasteStates(SIMPLE, clip);
  assert.ok(!res.error, res.error);
  const c = res.chain;
  assert.deepEqual(M.validateModel(c), []);
  assert.deepEqual(c.groups.map((g) => g.name), ["Rabbits", "Foxes", "Rabbits 2", "Foxes 2"]);
  assert.deepEqual(c.groups[2].states, ["Rabbits 2 Low", "Rabbits 2 High"]);
  assert.equal(new Set(c.groups.map((g) => g.color)).size, 4); // each system its own colour
  assert.equal(c.links.length, 8);
  assert.ok(c.links.some((l) => l.if === "Foxes 2 High" && l.then === "Rabbits 2" && l.shift === -0.5));
  assert.deepEqual(c.start, ["Rabbits Low", "Foxes High", "Rabbits 2 Low", "Foxes 2 High"]);
  assert.equal(res.names["Rabbits Low"], "Rabbits 2 Low");
  // The copy steps like the original.
  const { model } = M.parseModel(c);
  assert.equal(M.stepModel(c, model, model.start, M.seededRandom(4)).length, 4);
});

test("pasteStates into a plain, an empty and a grouped chain", () => {
  const sys = M.copyStates(SIMPLE, ["Rabbits Low", "Rabbits High"]);
  // plain + system: Weather's states end up outside every system
  const w = M.pasteStates(WEATHER, sys).chain;
  assert.deepEqual(M.validateModel(w), []);
  assert.deepEqual(w.groups.map((g) => g.name), ["Rabbits"]);
  assert.equal(M.parseModel(w).model.groups.length, 2);
  // empty + system
  const e = M.pasteStates({ states: [], matrix: [] }, sys).chain;
  assert.deepEqual(M.validateModel(e), []);
  assert.deepEqual(e.states, ["Rabbits Low", "Rabbits High"]);
  // grouped + plain states: they join the loose states
  const loose = M.copyStates(WEATHER, ["Sunny", "Rainy"]);
  const g = M.pasteStates(SIMPLE, loose).chain;
  assert.deepEqual(M.validateModel(g), []);
  assert.ok(!g.groups.some((x) => x.states.includes("Sunny")));
  assert.match(M.pasteStates(SIMPLE, null).error, /Nothing/);
});

test("pasting a system keeps its effects on systems of the same name where you paste it", () => {
  const rabbits = M.copyStates(SIMPLE, ["Rabbits Low", "Rabbits High"]);
  // same tab: Rabbits 2 affects the existing Foxes like Rabbits does
  const same = M.pasteStates(SIMPLE, rabbits).chain;
  assert.deepEqual(M.validateModel(same), []);
  const onFoxes = (c, who) => c.links.filter((l) => l.if.startsWith(who) && l.then === "Foxes").map((l) => l.shift);
  assert.deepEqual(onFoxes(same, "Rabbits 2"), onFoxes(SIMPLE, "Rabbits "));
  // a tab with no Foxes: those effects are dropped
  const e = M.pasteStates({ states: [], matrix: [] }, rabbits).chain;
  assert.deepEqual(e.links || [], []);
  // cut Foxes, paste back: Foxes' effects on Rabbits return (Rabbits' on Foxes went with the cut)
  const foxes = M.copyStates(SIMPLE, ["Foxes Low", "Foxes High"]);
  const back = M.pasteStates(M.deleteStates(SIMPLE, ["Foxes Low", "Foxes High"]).chain, foxes).chain;
  assert.deepEqual(M.validateModel(back), []);
  assert.deepEqual(back.links.map((l) => `${l.if}>${l.then}`).sort(), SIMPLE.links.filter((l) => l.then === "Rabbits").map((l) => `${l.if}>${l.then}`).sort());
});

test("deleteStates removes states, empty systems and effects, and rescales rows", () => {
  const r = M.deleteStates(ECO, ["Foxes Low", "Foxes Medium", "Foxes High", "Rabbits High"]);
  assert.deepEqual(M.validateModel(r.chain), []);
  assert.deepEqual(r.removedSystems, ["Foxes"]);
  assert.deepEqual(r.chain.groups.map((g) => g.name), ["Grass", "Rabbits"]);
  assert.ok(rowsOk(r.chain));
  assert.ok(!r.chain.links.some((l) => l.then === "Foxes" || l.if.startsWith("Foxes") || l.if === "Rabbits High"));
  assert.deepEqual(r.chain.start, ["Grass High", "Rabbits Low"]);
  // plain chain
  const w = M.deleteStates(WEATHER, ["Rainy"]).chain;
  assert.deepEqual(w.states, ["Sunny", "Cloudy"]);
  assert.ok(rowsOk(w));
  // everything
  assert.deepEqual(M.deleteStates(SIMPLE, SIMPLE.states).chain, { states: [], matrix: [] });
  // the only system's states -> plain chain of the rest
  const solo = M.makeSystem(WEATHER, ["Sunny"], "Sun").chain;
  const back = M.deleteStates(solo, ["Sunny"]).chain;
  assert.equal(back.groups, undefined);
  assert.deepEqual(M.validateModel(back), []);
  assert.match(M.deleteStates(WEATHER, []).error, /Nothing/);
});

test("placeLabels never lets two labels overlap", () => {
  const overlap = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;
  // Two arrows crossing at the middle (as with two systems affecting each other), plus a
  // bundle of arrows on the same line, plus random ones.
  const rnd = M.seededRandom(7);
  const items = [
    { start: { x: 0, y: 0 }, end: { x: 400, y: 200 }, w: 90, h: 16 },
    { start: { x: 0, y: 200 }, end: { x: 400, y: 0 }, w: 90, h: 16 },
    ...Array.from({ length: 6 }, () => ({ start: { x: 0, y: 100 }, end: { x: 400, y: 100 }, w: 80, h: 16 })),
    ...Array.from({ length: 30 }, () => ({ start: { x: rnd() * 600, y: rnd() * 400 }, end: { x: rnd() * 600, y: rnd() * 400 }, w: 60 + rnd() * 40, h: 16 })),
  ];
  const obstacles = [{ x: 200, y: 100, w: 60, h: 60 }];
  const spots = M.placeLabels(items, obstacles);
  const boxes = spots.map((p, k) => ({ ...p, w: items[k].w, h: items[k].h }));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `${i} and ${j} overlap`);
  // The first label gets the middle of its arrow if nothing is there...
  assert.deepEqual(M.placeLabels([items[1]]), [{ x: 200, y: 100 }]);
  // ...and moves along its arrow (not off it) to avoid an obstacle when it can.
  const p = M.placeLabels([items[1]], obstacles)[0];
  assert.ok(Math.abs(p.y - (200 - p.x / 2)) < 1e-9 && !overlap({ ...p, w: 90, h: 16 }, obstacles[0]));
  // Same inputs, same layout (no jumping around while nothing moves).
  assert.deepEqual(M.placeLabels(items, obstacles), spots);
});
