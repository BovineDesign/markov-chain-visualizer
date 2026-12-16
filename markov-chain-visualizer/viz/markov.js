/*
 * Markov chain model, validation and edge geometry.
 * Pure functions with no DOM access, so they can be unit-tested in Node
 * and reused by any renderer (SVG today, maybe Canvas/WebGL later).
 *
 * Loaded as a classic script in the browser (window.Markov) so index.html
 * works when opened straight from disk, and as a CommonJS module in Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Markov = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const ROW_TOLERANCE = 1e-6;

  /**
   * The area states may be in. Accepts { width, height } (from 0, 0) or
   * { minX, minY, maxX, maxY } (the viewer's big canvas, which extends past its home view).
   */
  function area(b) {
    return { x0: b.minX ?? 0, y0: b.minY ?? 0, x1: b.maxX ?? b.width, y1: b.maxY ?? b.height };
  }
  /** Keep a circle of radius r inside the area. */
  function clampInto(b, r, p) {
    const a = area(b);
    return { x: Math.min(a.x1 - r, Math.max(a.x0 + r, p.x)), y: Math.min(a.y1 - r, Math.max(a.y0 + r, p.y)) };
  }

  /**
   * Validate a chain definition { states: string[], matrix: number[][] }.
   * matrix[i][j] is the probability of moving from states[i] to states[j].
   * Returns a list of human-readable error strings (empty when valid).
   */
  function validateChain(chain) {
    const errors = [];
    if (!chain || typeof chain !== "object") return ["Chain must be an object with 'states' and 'matrix'."];
    const { states, matrix } = chain;

    if (!Array.isArray(states)) {
      errors.push("'states' must be an array of names.");
      return errors;
    }
    // An empty chain (a cleared or brand-new tab) is allowed: no states, no rows.
    if (states.length === 0) {
      if (!Array.isArray(matrix) || matrix.length !== 0) errors.push("An empty chain must have an empty 'matrix'.");
      return errors;
    }
    const seen = new Set();
    states.forEach((s, i) => {
      if (typeof s !== "string" || s.trim() === "") errors.push(`State ${i + 1} must be a non-empty string.`);
      else if (seen.has(s)) errors.push(`State name "${s}" is used more than once.`);
      seen.add(s);
    });

    const n = states.length;
    if (!Array.isArray(matrix) || matrix.length !== n) {
      errors.push(`'matrix' must have ${n} rows (one per state).`);
      return errors;
    }
    matrix.forEach((row, i) => {
      const name = states[i];
      if (!Array.isArray(row) || row.length !== n) {
        errors.push(`Row "${name}" must have ${n} entries.`);
        return;
      }
      let sum = 0;
      let rowOk = true;
      row.forEach((p, j) => {
        if (typeof p !== "number" || !Number.isFinite(p)) {
          errors.push(`Entry ${name} → ${states[j]} is not a number.`);
          rowOk = false;
        } else if (p < 0 || p > 1) {
          errors.push(`Entry ${name} → ${states[j]} = ${p} is outside [0, 1].`);
          rowOk = false;
        } else sum += p;
      });
      if (rowOk && Math.abs(sum - 1) > ROW_TOLERANCE) {
        errors.push(`Row "${name}" sums to ${+sum.toFixed(6)}, but each row must sum to 1.`);
      }
    });
    return errors;
  }

  /** List the edges that are actually drawn: every transition with p > 0. */
  function edgesOf(chain) {
    const edges = [];
    chain.matrix.forEach((row, i) =>
      row.forEach((p, j) => {
        if (p > 0) edges.push({ from: i, to: j, p });
      })
    );
    return edges;
  }

  // ---------- geometry helpers ----------
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
  const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
  const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
  const len = (a) => Math.hypot(a.x, a.y);
  const unit = (a, fallback = { x: 0, y: -1 }) => {
    const l = len(a);
    return l < 1e-9 ? fallback : { x: a.x / l, y: a.y / l };
  };
  const fromAngle = (t) => ({ x: Math.cos(t), y: Math.sin(t) });

  /** Visual size of an edge for probability p (0 < p <= 1). */
  function edgeStyle(p) {
    const width = 1 + 7 * p; // 1px .. 8px
    return { width, headLength: 9 + 1.6 * width, headHalfWidth: 4 + 0.9 * width };
  }

  /** Triangle points for an arrowhead whose tip is at `tip`, pointing along unit vector `dir`. */
  function arrowHead(tip, dir, headLength, headHalfWidth) {
    const base = sub(tip, mul(dir, headLength));
    const normal = { x: -dir.y, y: dir.x };
    return [tip, add(base, mul(normal, headHalfWidth)), add(base, mul(normal, -headHalfWidth))];
  }

  /**
   * Geometry for an edge between two different nodes.
   * a, b: centres {x, y}; r: node radius; p: probability;
   * curved: bend the edge (used when the reverse edge also exists, so the two
   * arrows sit side by side instead of on top of each other).
   * Returns { path, head: [3 points], label: {x, y} }.
   */
  function edgeGeometry(a, b, r, p, curved) {
    const style = edgeStyle(p);
    const d = sub(b, a);
    const dist = len(d);
    const dir = unit(d, { x: 1, y: 0 });
    const left = { x: dir.y, y: -dir.x }; // perpendicular; flips for the reverse edge
    const bend = curved ? Math.min(0.25 * dist, 60) : 0;
    const control = add(add(a, mul(d, 0.5)), mul(left, bend));

    // Start and end on the node circles, aimed at the control point.
    const start = add(a, mul(unit(sub(control, a), dir), r));
    const tip = add(b, mul(unit(sub(control, b), mul(dir, -1)), r));
    const endDir = unit(sub(tip, control), dir); // tangent of the curve at its end
    const end = sub(tip, mul(endDir, style.headLength * 0.9)); // stop under the arrowhead

    // When nodes overlap there is no room for an edge; draw nothing sensible but valid.
    const tooClose = dist < 2 * r + style.headLength;

    const mid = {
      x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x,
      y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y,
    };
    const label = add(mid, mul(left, curved ? 12 : 12 + style.width / 2));

    return {
      path: `M ${f(start.x)} ${f(start.y)} Q ${f(control.x)} ${f(control.y)} ${f(end.x)} ${f(end.y)}`,
      head: arrowHead(tip, endDir, style.headLength, style.headHalfWidth),
      label,
      width: style.width,
      hidden: tooClose,
    };
  }

  /**
   * Geometry for a self-loop on a node at `c`. The loop points along `outward`
   * (a unit vector, normally away from the centre of the graph) so it tends to
   * stay clear of other edges.
   */
  function selfLoopGeometry(c, r, p, outward) {
    const style = edgeStyle(p);
    const theta = Math.atan2(outward.y, outward.x);
    const spread = 0.7; // half-angle (radians) between where the loop leaves and re-enters the node
    const reach = 3.4 * r; // how far the loop's control points stick out

    const start = add(c, mul(fromAngle(theta - spread), r));
    const tip = add(c, mul(fromAngle(theta + spread), r));
    const c1 = add(c, mul(fromAngle(theta - spread * 1.1), reach));
    const c2 = add(c, mul(fromAngle(theta + spread * 1.1), reach));
    const endDir = unit(sub(tip, c2));
    const end = sub(tip, mul(endDir, style.headLength * 0.9));
    // The loop's outermost point is about 0.75 * reach from the centre.
    const label = add(c, mul(fromAngle(theta), 0.75 * reach + 12 + style.width / 2));

    return {
      path: `M ${f(start.x)} ${f(start.y)} C ${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(end.x)} ${f(end.y)}`,
      head: arrowHead(tip, endDir, style.headLength, style.headHalfWidth),
      label,
      width: style.width,
      hidden: false,
    };
  }

  /**
   * Return a copy of `matrix` with matrix[i][j] set to p, rebalancing the rest
   * of row i so it still sums to 1:
   * - the other entries keep their proportions and are scaled to fill 1 - p;
   * - if they are all 0, the remainder goes to staying put (i -> i), or, when
   *   the edited entry is the self-loop itself, is split evenly over the others.
   */
  function setTransition(matrix, i, j, p) {
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) {
      throw new Error("Probability must be a number between 0 and 1.");
    }
    const out = matrix.map((r) => [...r]);
    const row = out[i];
    const n = row.length;
    const rest = 1 - p;
    const othersSum = row.reduce((acc, v, k) => (k === j ? acc : acc + v), 0);
    row[j] = p;
    if (othersSum > 1e-12) {
      for (let k = 0; k < n; k++) if (k !== j) row[k] = (row[k] / othersSum) * rest;
    } else if (rest > 0) {
      if (j !== i) row[i] = rest;
      else if (n > 1) for (let k = 0; k < n; k++) if (k !== j) row[k] = rest / (n - 1);
      else row[j] = 1; // a one-state chain can only stay put
    }
    // Clean up floating point noise so the JSON stays readable.
    for (let k = 0; k < n; k++) row[k] = Math.round(row[k] * 1e9) / 1e9;
    const drift = 1 - row.reduce((a, b) => a + b, 0);
    if (Math.abs(drift) > 0) {
      const big = row.indexOf(Math.max(...row));
      row[big] = Math.round((row[big] + drift) * 1e9) / 1e9;
    }
    return out;
  }

  /** Starting probability for a connection the player adds. */
  const NEW_CONNECTION_P = 0.1;

  /**
   * Add a connection i -> j. If it already exists the matrix is returned unchanged
   * (as a copy) and `added` is false; otherwise it starts at probability p and the
   * rest of row i is scaled down so the row still sums to 1.
   */
  function addTransition(matrix, i, j, p = NEW_CONNECTION_P) {
    if (matrix[i][j] > 0) return { matrix: matrix.map((r) => [...r]), added: false };
    return { matrix: setTransition(matrix, i, j, p), added: true };
  }

  /**
   * Remove the connection i -> j. The other arrows leaving i scale up in proportion
   * so the row still sums to 1. A state's only outgoing arrow can't be removed
   * (every state needs somewhere to go next); then `removed` is false and `reason` says why.
   */
  function removeTransition(matrix, i, j) {
    const copy = matrix.map((r) => [...r]);
    if (!(matrix[i][j] > 0)) return { matrix: copy, removed: false, reason: "There is no such connection." };
    const others = matrix[i].some((v, k) => k !== j && v > 0);
    if (!others) return { matrix: copy, removed: false, reason: "This is the only arrow leaving this state, and every state needs somewhere to go. Add another connection first." };
    return { matrix: setTransition(matrix, i, j, 0), removed: true, reason: "" };
  }

  /** Validate a new name for state i. Returns an error string, or "" if it's fine. */
  function checkStateName(states, i, name) {
    if (typeof name !== "string" || name.trim() === "") return "Name can't be empty.";
    if (states.some((s, k) => k !== i && s === name.trim())) return `"${name.trim()}" is already used.`;
    return "";
  }

  /**
   * Default tuning for the "hitbox" push.
   * zone:      push range, measured from one node's centre to the other node's edge,
   *            as a multiple of the radius (1.5 => centres closer than 2.5 r push).
   * strength:  push speed scale (px/s * px). Speed = strength * (1/d - 1/range),
   *            i.e. inverse distance, shifted so it fades to zero at the edge of the
   *            range instead of jumping (which would make nodes jitter there).
   * homeRate:  how quickly a displaced node eases back home (1/s).
   * settleGap: when a pushed node can't go back home (something now sits there), it
   *            settles this much further out (as a multiple of the radius).
   */
  const PUSH_DEFAULTS = { zone: 1.5, strength: 300000, homeRate: 6, settleGap: 0.25 };

  /** The dragged node(s) as a Set: an index (-1 for none), an array or a Set. */
  function heldSet(dragged) {
    if (dragged instanceof Set) return dragged;
    if (Array.isArray(dragged)) return new Set(dragged);
    return new Set(dragged >= 0 ? [dragged] : []);
  }

  // Stable direction for two nodes sitting exactly on top of each other.
  const tieBreak = (i, j) => fromAngle(2.399963 * (i + 1) + 0.7 * (j + 1));

  /**
   * Advance the push/spring-back simulation by dt seconds.
   * positions, homes: arrays of {x, y}; dragged: index being dragged, or -1, or a list of
   * indices moved together (a selection). bounds: see area(); r: node radius.
   * - Every pair of nodes closer than the push range pushes apart (inverse distance),
   *   so a push passes along a chain of nodes.
   * - The dragged node is never moved: it stays under the pointer.
   * - Every other node is also pulled back toward its home.
   * - Circles are then separated so none overlap (the dragged one never gives way).
   * Returns new positions.
   */
  function pushStep(positions, homes, dragged, r, dt, bounds, params = PUSH_DEFAULTS) {
    const n = positions.length;
    const range = (1 + params.zone) * r;
    const minDist = 2 * r;
    const ease = 1 - Math.exp(-params.homeRate * dt);
    const next = positions.map((p) => ({ x: p.x, y: p.y }));
    const held = heldSet(dragged);
    const free = (i) => !held.has(i);

    // 1. Ease toward home.
    for (let i = 0; i < n; i++) {
      if (!free(i)) continue;
      next[i].x += (homes[i].x - positions[i].x) * ease;
      next[i].y += (homes[i].y - positions[i].y) * ease;
    }

    // 2. Push every close pair apart, based on where things were at the start of the step.
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = positions[i].x - positions[j].x;
        const dy = positions[i].y - positions[j].y;
        const d = Math.hypot(dx, dy);
        if (d >= range) continue;
        const dir = d < 1e-6 ? tieBreak(i, j) : { x: dx / d, y: dy / d }; // points from j to i
        const move = params.strength * (1 / Math.max(d, 1) - 1 / range) * dt;
        if (free(i)) { next[i].x += dir.x * move; next[i].y += dir.y * move; }
        if (free(j)) { next[j].x -= dir.x * move; next[j].y -= dir.y * move; }
      }
    }

    // 3. No overlaps. A few passes let a separation travel down a chain.
    const clampNode = (i) => {
      next[i] = clampInto(bounds, r, next[i]);
    };
    for (let i = 0; i < n; i++) if (free(i)) clampNode(i);
    for (let pass = 0; pass < 6; pass++) {
      let changed = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          if (!free(i) && !free(j)) continue;
          const dx = next[i].x - next[j].x;
          const dy = next[i].y - next[j].y;
          const d = Math.hypot(dx, dy);
          if (d >= minDist - 1e-9) continue;
          const dir = d < 1e-6 ? tieBreak(i, j) : { x: dx / d, y: dy / d };
          const gap = minDist - d;
          // The dragged node holds still, so the other one takes the whole correction.
          const si = free(i) ? (free(j) ? gap / 2 : gap) : 0;
          const sj = free(j) ? (free(i) ? gap / 2 : gap) : 0;
          next[i].x += dir.x * si; next[i].y += dir.y * si;
          next[j].x -= dir.x * sj; next[j].y -= dir.y * sj;
          if (free(i)) clampNode(i);
          if (free(j)) clampNode(j);
          // Pinned against a wall by the dragged node, head-on: slide sideways along the wall.
          if (free(i) !== free(j)) {
            const k = free(i) ? i : j;
            const o = free(i) ? j : i;
            const left = Math.hypot(next[k].x - next[o].x, next[k].y - next[o].y);
            if (left < minDist - 0.5) {
              // Try both directions along the wall and keep whichever frees it more.
              const base = { x: next[k].x, y: next[k].y };
              let best = null;
              for (const sign of [1, -1]) {
                const side = sign * (minDist - left);
                next[k] = { x: base.x - dir.y * side, y: base.y + dir.x * side };
                clampNode(k);
                const got = Math.hypot(next[k].x - next[o].x, next[k].y - next[o].y);
                if (!best || got > best.got + 1e-9) best = { got, p: { ...next[k] } };
              }
              next[k] = best.p;
            }
          }
          changed = true;
        }
      }
      if (!changed) break;
    }
    return next;
  }

  /**
   * New homes after the dragged node is let go at positions[dragged].
   * The dropped node's home becomes where it was dropped. Any node whose home is now
   * within push range of a settled home can't go back, so it settles where it was
   * pushed to, plus a little further (settleGap) away from the node that displaced it.
   * That can displace the next node in turn, so it cascades. Everyone else keeps
   * their home and eases back to it.
   */
  function settleHomes(positions, homes, dragged, r, bounds, params = PUSH_DEFAULTS) {
    const range = (1 + params.zone) * r;
    const gap = params.settleGap * r;
    const out = homes.map((h) => ({ x: h.x, y: h.y }));
    const held = [...heldSet(dragged)];
    if (!held.length) return out;
    for (const d of held) out[d] = { x: positions[d].x, y: positions[d].y };
    const done = new Set(held);
    const queue = [...held];
    while (queue.length) {
      const s = queue.shift();
      for (let i = 0; i < out.length; i++) {
        if (done.has(i)) continue;
        if (Math.hypot(out[i].x - out[s].x, out[i].y - out[s].y) >= range) continue;
        const away = { x: positions[i].x - out[s].x, y: positions[i].y - out[s].y };
        const d = len(away);
        const dir = d < 1e-6 ? tieBreak(s, i) : { x: away.x / d, y: away.y / d };
        const target = Math.max(d, range) + gap;
        out[i] = {
          ...clampInto(bounds, r, { x: out[s].x + dir.x * target, y: out[s].y + dir.y * target }),
        };
        done.add(i);
        queue.push(i);
      }
    }
    return out;
  }

  /** True when every node (except `skip`) is within `tolerance` px of home. */
  function atRest(positions, homes, skip = -1, tolerance = 0.25) {
    return positions.every((p, i) => i === skip || Math.hypot(p.x - homes[i].x, p.y - homes[i].y) <= tolerance);
  }

  // ---------- species (groups), links and stepping through time ----------
  //
  // A chain can optionally be split into groups ("species"), each a small chain of
  // its own whose states are listed from lowest to highest level:
  //   groups: [{ name: "Rabbits", states: ["Rabbits Low", "Rabbits Medium", "Rabbits High"] }, ...]
  // Arrows may only connect states of the same group. Groups influence each other
  // through links, which tilt a group's odds for one turn:
  //   links:  [{ if: "Foxes High", then: "Rabbits", shift: -0.4 }, ...]
  // shift > 0 pushes the "then" group up a level, < 0 pushes it down (see shiftRow).
  //   start:  ["Grass High", "Rabbits Low", "Foxes High"]   (one state per group)
  // Without groups, the whole chain is one group that starts in its first state
  // (or chain.start[0]).

  /**
   * Check the optional groups / links / start of a chain and turn them into indices.
   * Assumes validateChain(chain) already passed. Returns { errors, model } where
   * model = { grouped, groups: [{ name, states: [stateIndex...] }], groupOf: [groupIndex per state],
   *           links: [{ ifState, group, shift }], start: [stateIndex per group] }.
   */
  function parseModel(chain) {
    const errors = [];
    const index = new Map(chain.states.map((s, i) => [s, i]));
    const n = chain.states.length;
    const grouped = chain.groups !== undefined;
    if (n === 0) {
      if (grouped && Array.isArray(chain.groups) && chain.groups.length) return { errors: ["An empty chain can't have groups."], model: null };
      return { errors: [], model: { grouped: false, groups: [], groupOf: [], links: [], start: [] } };
    }
    let groups;
    if (!grouped) {
      groups = [{ name: "", states: chain.states.map((_, i) => i) }];
    } else if (!Array.isArray(chain.groups) || chain.groups.length === 0) {
      return { errors: ["'groups' must be a non-empty list of { name, states }."], model: null };
    } else {
      groups = [];
      const names = new Set();
      chain.groups.forEach((g, gi) => {
        if (!g || typeof g.name !== "string" || g.name.trim() === "") errors.push(`Group ${gi + 1} needs a name.`);
        else if (names.has(g.name)) errors.push(`Group name "${g.name}" is used more than once.`);
        else names.add(g.name);
        if (!g || !Array.isArray(g.states) || g.states.length === 0) {
          errors.push(`Group "${g && g.name}" needs a non-empty list of states.`);
          return;
        }
        const ids = [];
        g.states.forEach((s) => {
          if (!index.has(s)) errors.push(`Group "${g.name}" lists "${s}", which is not a state.`);
          else ids.push(index.get(s));
        });
        groups.push({ name: g.name, states: ids, color: typeof g.color === "string" ? g.color : undefined });
      });
      if (errors.length) return { errors, model: null };
    }

    const groupOf = new Array(n).fill(-1);
    groups.forEach((g, gi) =>
      g.states.forEach((i) => {
        if (groupOf[i] !== -1) errors.push(`State "${chain.states[i]}" is in more than one group.`);
        groupOf[i] = gi;
      })
    );
    if (errors.length) return { errors, model: null };
    // States that no group lists are "not in a system". Together they behave like a plain
    // chain: one more group with no name (and no label), always last.
    const loose = groupOf.map((g, i) => (g === -1 ? i : -1)).filter((i) => i >= 0);
    if (loose.length) {
      groups.push({ name: "", states: loose, implicit: true });
      loose.forEach((i) => (groupOf[i] = groups.length - 1));
    }

    chain.matrix.forEach((row, i) =>
      row.forEach((p, j) => {
        if (p > 0 && groupOf[i] !== groupOf[j]) {
          errors.push(`"${chain.states[i]}" has an arrow to "${chain.states[j]}", which belongs to another group. Groups affect each other through links instead.`);
        }
      })
    );

    const groupIndex = new Map(groups.filter((g) => !g.implicit).map((g) => [g.name, groups.indexOf(g)]));
    const links = [];
    if (chain.links !== undefined) {
      if (!Array.isArray(chain.links)) errors.push("'links' must be a list.");
      else
        chain.links.forEach((l, li) => {
          const where = `Link ${li + 1}`;
          if (!l || !index.has(l.if)) errors.push(`${where}: "if" must be a state name.`);
          else if (!groupIndex.has(l.then)) errors.push(`${where}: "then" must be a group name.`);
          else if (typeof l.shift !== "number" || !Number.isFinite(l.shift) || l.shift < -1 || l.shift > 1)
            errors.push(`${where}: "shift" must be a number from -1 to 1.`);
          else links.push({ ifState: index.get(l.if), group: groupIndex.get(l.then), shift: l.shift });
        });
    }

    // start: state names, at most one per group (in any order); a group not listed starts at its lowest level.
    const start = groups.map((g) => g.states[0]);
    if (chain.start !== undefined) {
      if (!Array.isArray(chain.start)) {
        errors.push("'start' must be a list of state names, at most one per group.");
      } else {
        const seen = new Set();
        chain.start.forEach((s) => {
          if (!index.has(s)) {
            errors.push(`Start state "${s}" is not a state.`);
            return;
          }
          const gi = groupOf[index.get(s)];
          if (seen.has(gi)) errors.push(`Two start states are in ${groups[gi].implicit ? "the states that aren't in a group" : `group "${groups[gi].name}"`}.`);
          seen.add(gi);
          start[gi] = index.get(s);
        });
      }
    }
    if (errors.length) return { errors, model: null };
    return { errors: [], model: { grouped, groups, groupOf, links, start } };
  }

  /** validateChain plus the optional groups / links / start. */
  function validateModel(chain) {
    const errors = validateChain(chain);
    if (errors.length) return errors;
    return parseModel(chain).errors;
  }

  /** Chain JSON (names) for a model held as indices: the inverse of parseModel. */
  function modelToJson(states, matrix, model) {
    const out = { states: [...states], matrix: matrix.map((r) => [...r]) };
    // A plain chain only records its start when it isn't the first state.
    if (model && !model.grouped && model.start.length === 1 && model.start[0] !== 0) out.start = [states[model.start[0]]];
    if (model && model.grouped) {
      out.groups = model.groups.filter((g) => !g.implicit).map((g) => {
        const json = { name: g.name, states: g.states.map((i) => states[i]) };
        if (g.color) json.color = g.color;
        return json;
      });
      out.links = model.links.map((l) => ({ if: states[l.ifState], then: model.groups[l.group].name, shift: l.shift }));
      out.start = model.start.map((i) => states[i]);
    }
    return out;
  }

  /**
   * Tilt a row of probabilities (ordered lowest -> highest level) up or down.
   * The result is a blend of the row with a copy shifted one level:
   *   (1 - |delta|) * row + |delta| * row moved one level up (delta > 0) or down (delta < 0),
   * where the top (or bottom) level keeps its own share. It stays a valid row
   * (non-negative, sums to 1) for any delta in [-1, 1].
   */
  function shiftRow(row, delta) {
    const d = Math.max(-1, Math.min(1, delta));
    const n = row.length;
    if (d === 0 || n < 2) return [...row];
    const moved = new Array(n).fill(0);
    for (let k = 0; k < n; k++) {
      const to = d > 0 ? Math.min(n - 1, k + 1) : Math.max(0, k - 1);
      moved[to] += row[k];
    }
    const a = Math.abs(d);
    return row.map((p, k) => (1 - a) * p + a * moved[k]);
  }

  /**
   * This turn's odds for group g, given every group's current state.
   * Returns { from, states, base, probs, delta, reasons }: `states` are the group's
   * state indices (low -> high), `base` the plain row, `probs` after links, and
   * `reasons` the links that applied ({ ifState, shift }).
   */
  function groupOdds(chain, model, current, g) {
    const states = model.groups[g].states;
    const from = current[g];
    const base = states.map((j) => chain.matrix[from][j]);
    const reasons = model.links.filter((l) => l.group === g && current[model.groupOf[l.ifState]] === l.ifState);
    const delta = Math.max(-1, Math.min(1, reasons.reduce((acc, l) => acc + l.shift, 0)));
    return { from, states, base, probs: shiftRow(base, delta), delta, reasons };
  }

  /** Pick an index from probabilities using u in [0, 1). Never picks a 0-probability entry. */
  function sampleIndex(probs, u) {
    let acc = 0;
    let last = -1;
    for (let k = 0; k < probs.length; k++) {
      if (probs[k] <= 0) continue;
      last = k;
      acc += probs[k];
      if (u < acc) return k;
    }
    return last; // u landed in floating-point slack at the very end
  }

  /**
   * One turn: every group's odds are worked out from the CURRENT states first,
   * then every group moves at once (a simultaneous update).
   * rng() returns numbers in [0, 1). Returns the new current states (one per group).
   */
  function stepModel(chain, model, current, rng = Math.random) {
    const odds = model.groups.map((_, g) => groupOdds(chain, model, current, g));
    return odds.map((o) => o.states[sampleIndex(o.probs, rng())]);
  }

  /** Small seeded random number generator (mulberry32), for repeatable runs and tests. */
  function seededRandom(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Lay groups out side by side, each as a triangle: highest level on top,
   * lowest bottom-left, the rest along the bottom. Returns positions per state.
   */
  function groupLayout(model, n, width, height) {
    const out = circleLayout(n, width, height);
    const G = model.groups.length;
    model.groups.forEach((g, gi) => {
      const cx = (width * (gi + 0.5)) / G;
      const k = g.states.length;
      // Half-width of the triangle. Its height is 3x that, so the bottom corners'
      // self-loops point out at 45 degrees, down and away from the neighbours.
      const half = Math.max(40, Math.min(70, width / G / 2 - 80));
      const top = height / 2 - 1.6 * half;
      const bottomY = top + 3 * half;
      if (k === 1) out[g.states[0]] = { x: cx, y: height / 2 };
      else {
        out[g.states[k - 1]] = { x: cx, y: top }; // highest level on top
        const bottom = g.states.slice(0, k - 1); // the rest, lowest on the left
        bottom.forEach((s, b) => {
          const t = bottom.length === 1 ? 0.5 : b / (bottom.length - 1);
          out[s] = { x: cx - half + 2 * half * t, y: bottomY };
        });
      }
    });
    return out;
  }

  // ---------- adding and removing states ----------
  // These work on chain JSON (names, as getChain gives it) and return a new chain;
  // the input is never changed. Groups, links and start are kept consistent.

  /** A name not yet used: base, then "base 2", "base 3", ... */
  function uniqueName(states, base) {
    if (!states.includes(base)) return base;
    for (let k = 2; ; k++) if (!states.includes(`${base} ${k}`)) return `${base} ${k}`;
  }

  const copyChain = (chain) => JSON.parse(JSON.stringify(chain));

  /**
   * Add a state that, until you connect it, just stays put (a self-loop at 1.0).
   * With groups, `group` (a group name) is required and the state becomes that
   * group's new highest level. Returns { chain, name } or { error }.
   */
  function addState(chain, group, base = "New state") {
    const grouped = Array.isArray(chain.groups);
    let g = -1;
    if (grouped && group) {
      g = chain.groups.findIndex((x) => x.name === group);
      if (g < 0) return { error: `There is no system "${group}".` };
      base = `${chain.groups[g].name} new`;
    }
    const name = uniqueName(chain.states, base);
    const out = copyChain(chain);
    out.states.push(name);
    out.matrix.forEach((row) => row.push(0));
    out.matrix.push(out.states.map((_, j) => (j === out.states.length - 1 ? 1 : 0)));
    if (g >= 0) out.groups[g].states.push(name); // otherwise it isn't in any system
    return { chain: out, name };
  }

  /**
   * Remove a state, every arrow into it and every arrow out of it.
   * - Each other state that had an arrow into it: the rest of its row is scaled
   *   up so it still sums to 1; if that was its only arrow, it now stays put (self-loop 1.0).
   * - Links triggered by the removed state are dropped.
   * - If it was a start state, the next state down in its group (or up, if it was
   *   the lowest) takes over; `replacement` names that state so the caller can do the
   *   same for the simulation's current state.
   * Refused (returns { error }) for the last state of the chain or of a group.
   * Returns { chain, replacement, removedLinks, fallbacks: [states now stuck on a self-loop] }.
   */
  function removeState(chain, name) {
    const i = chain.states.indexOf(name);
    if (i < 0) return { error: `There is no state "${name}".` };
    if (chain.states.length === 1) return { error: "A chain needs at least one state." };
    const grouped = Array.isArray(chain.groups);
    const group = grouped ? chain.groups.find((g) => g.states.includes(name)) : null;
    if (group && group.states.length === 1) return { error: `"${name}" is the only state left in ${group.name}, so it can't be removed.` };

    // Who takes over its role: the next state down in its group, else the next up.
    // (States that aren't in a system count as one group, in chain order.)
    const listed = new Set(grouped ? chain.groups.flatMap((x) => x.states) : []);
    const order = group ? group.states : chain.states.filter((s) => !listed.has(s));
    const k = order.indexOf(name);
    const replacement = k > 0 ? order[k - 1] : order[k + 1];

    const out = copyChain(chain);
    const fallbacks = [];
    out.states.splice(i, 1);
    out.matrix.splice(i, 1);
    out.matrix = out.matrix.map((row, r) => {
      const lost = row[i];
      const rest = row.filter((_, j) => j !== i);
      if (!(lost > 0)) return rest;
      const left = rest.reduce((a, b) => a + b, 0);
      if (left <= 1e-12) {
        fallbacks.push(out.states[r]);
        return rest.map((_, j) => (j === r ? 1 : 0));
      }
      const scaled = rest.map((p) => Math.round((p / left) * 1e9) / 1e9);
      const drift = 1 - scaled.reduce((a, b) => a + b, 0);
      if (drift !== 0) {
        const big = scaled.indexOf(Math.max(...scaled));
        scaled[big] = Math.round((scaled[big] + drift) * 1e9) / 1e9;
      }
      return scaled;
    });

    let removedLinks = [];
    if (grouped) {
      out.groups.forEach((g) => (g.states = g.states.filter((s) => s !== name)));
      if (Array.isArray(out.links)) {
        removedLinks = out.links.filter((l) => l.if === name);
        out.links = out.links.filter((l) => l.if !== name);
      }
    }
    if (Array.isArray(out.start)) out.start = out.start.map((s) => (s === name ? replacement : s)).filter((s) => s !== undefined);
    return { chain: out, replacement, removedLinks, fallbacks };
  }

  // ---------- systems (groups): making, renaming and removing them ----------
  const SYSTEM_COLORS = ["#3c8d4f", "#9a7b4f", "#c0562b", "#3d6fb6", "#8e4fa8", "#c49a1a", "#2a9d9b", "#b5485d"];

  /** Scale a row so it sums to 1 again (to 9 decimals), or a self-loop at i when nothing is left. */
  function renormalize(row, i) {
    const left = row.reduce((a, b) => a + b, 0);
    if (left <= 1e-12) return row.map((_, j) => (j === i ? 1 : 0));
    const scaled = row.map((p) => Math.round((p / left) * 1e9) / 1e9);
    const drift = 1 - scaled.reduce((a, b) => a + b, 0);
    if (drift !== 0) {
      const big = scaled.indexOf(Math.max(...scaled));
      scaled[big] = Math.round((scaled[big] + drift) * 1e9) / 1e9;
    }
    return scaled;
  }

  /**
   * Give `chain` the named systems `groups` ([{ name, states, color? }]); every state no
   * system lists is "not in a system". Then tidy up everything that depends on them:
   * - arrows between different systems (or between a system and the states outside every
   *   system) are removed, rows rescaled; a state left with no arrows stays put on a
   *   self-loop. Systems affect each other through links only.
   * - links into a system that no longer exists, or from a state inside the system they
   *   affect, are dropped (keepLinks can drop more);
   * - each group starts at a state that was a start before, else its lowest level.
   * No systems at all turns it back into a plain chain (and drops every link).
   */
  function applySystems(chain, groups, keepLinks = () => true) {
    const out = copyChain(chain);
    const of = new Map(); // state -> system index; -1 = not in a system
    out.states.forEach((s) => of.set(s, -1));
    groups.forEach((g, gi) => g.states.forEach((s) => of.set(s, gi)));
    const removedArrows = [];
    const fallbacks = [];
    out.matrix = out.matrix.map((row, i) => {
      let cut = false;
      const kept = row.map((p, j) => {
        if (p > 0 && of.get(out.states[i]) !== of.get(out.states[j])) {
          removedArrows.push([out.states[i], out.states[j]]);
          cut = true;
          return 0;
        }
        return p;
      });
      if (!cut) return row;
      if (kept.every((p) => p <= 0)) fallbacks.push(out.states[i]);
      return renormalize(kept, i);
    });

    const oldStarts = new Set(Array.isArray(chain.start) ? chain.start : [chain.states[0]]);
    // Before, any group (or the plain chain) without a listed start began at its lowest level.
    if (Array.isArray(chain.start) || Array.isArray(chain.groups)) {
      const parsed = parseModel(chain);
      if (parsed.model) parsed.model.start.forEach((i) => oldStarts.add(chain.states[i]));
    }
    delete out.groups;
    delete out.links;
    delete out.start;
    const links = Array.isArray(chain.links) ? chain.links : [];
    const loose = out.states.filter((s) => of.get(s) === -1);
    const pickStart = (members) => members.find((s) => oldStarts.has(s)) || members[0];
    if (!groups.length) {
      const st = pickStart(out.states);
      if (st !== undefined && st !== out.states[0]) out.start = [st];
      return { chain: out, removedArrows, removedLinks: links, fallbacks };
    }
    out.groups = groups.map((g) => {
      const json = { name: g.name, states: [...g.states] };
      if (g.color) json.color = g.color;
      return json;
    });
    const names = new Map(groups.map((g, gi) => [g.name, gi]));
    out.links = [];
    const removedLinks = [];
    for (const l of links) {
      const ok = keepLinks(l) && names.has(l.then) && of.has(l.if) && of.get(l.if) !== names.get(l.then);
      (ok ? out.links : removedLinks).push(l);
    }
    out.start = groups.map((g) => pickStart(g.states));
    if (loose.length) out.start.push(pickStart(loose));
    return { chain: out, removedArrows, removedLinks, fallbacks };
  }

  /** A colour no other system uses yet. */
  function freeColor(groups) {
    const used = new Set(groups.map((g) => g.color));
    return SYSTEM_COLORS.find((c) => !used.has(c)) || SYSTEM_COLORS[groups.length % SYSTEM_COLORS.length];
  }

  /** Why `name` can't be a system name ("" if it can). `except` is a system that may keep it. */
  function checkSystemName(groups, name, except) {
    const n = typeof name === "string" ? name.trim() : "";
    if (!n) return "A system needs a name.";
    if (groups.some((g) => g.name === n && g.name !== except)) return `There is already a system called "${n}".`;
    return "";
  }

  /**
   * Make the states in `members` (listed lowest level first) one system called `name`.
   * They leave any system they were in; a system left with no states disappears.
   * States that weren't picked keep their system, or stay outside every system.
   * Returns { chain, removedArrows, removedLinks, fallbacks, emptied } or { error }.
   */
  function makeSystem(chain, members, name) {
    if (!Array.isArray(members) || members.length === 0) return { error: "Pick at least one state." };
    const missing = members.find((s) => !chain.states.includes(s));
    if (missing !== undefined) return { error: `There is no state "${missing}".` };
    if (new Set(members).size !== members.length) return { error: "A state is picked twice." };
    const picked = new Set(members);
    const old = Array.isArray(chain.groups) ? chain.groups : [];
    const left = old.map((g) => ({ ...g, states: g.states.filter((s) => !picked.has(s)) }));
    const emptied = left.filter((g) => g.states.length === 0).map((g) => g.name);
    const groups = left.filter((g) => g.states.length > 0);
    const nameError = checkSystemName(groups, name);
    if (nameError) return { error: nameError };
    groups.push({ name: name.trim(), states: [...members], color: freeColor(groups) });
    // Links into a system that the box swallowed whole go with it, even if the new system reuses its name.
    const res = applySystems(chain, groups, (l) => !emptied.includes(l.then));
    return { ...res, emptied };
  }

  /** Rename a system; links that point at it follow. */
  function renameSystem(chain, oldName, newName) {
    if (!Array.isArray(chain.groups) || !chain.groups.some((g) => g.name === oldName)) return { error: `There is no system "${oldName}".` };
    const error = checkSystemName(chain.groups, newName, oldName);
    if (error) return { error };
    const n = newName.trim();
    const out = copyChain(chain);
    out.groups.forEach((g) => g.name === oldName && (g.name = n));
    if (Array.isArray(out.links)) out.links.forEach((l) => l.then === oldName && (l.then = n));
    return { chain: out };
  }

  /**
   * Remove a system: its name and label go, and its states stay where they are, outside
   * every system (with their arrows). Links into it are dropped; links from its states
   * to other systems stay. Without any systems left, the chain is a plain chain again.
   */
  function removeSystem(chain, name) {
    if (!Array.isArray(chain.groups)) return { error: "This chain has no systems." };
    if (!chain.groups.some((x) => x.name === name)) return { error: `There is no system "${name}".` };
    const rest = chain.groups.filter((x) => x.name !== name);
    // States already outside every system and the removed system's states now share one
    // group, so arrows between them would be allowed; none exist yet, so nothing is cut.
    const res = applySystems(chain, rest, (l) => l.then !== name);
    return { ...res, joined: chain.groups.find((x) => x.name === name).states };
  }

  // ---------- effects between systems (links, edited a system pair at a time) ----------
  /** Named system `name` in chain JSON, or undefined. */
  const systemNamed = (chain, name) => (Array.isArray(chain.groups) ? chain.groups.find((g) => g.name === name) : undefined);

  /** How each state of system `from` shifts system `to`: { state: shift } (only states with an effect). */
  function effectsBetween(chain, from, to) {
    const src = systemNamed(chain, from);
    const out = {};
    if (!src || !Array.isArray(chain.links)) return out;
    for (const l of chain.links) if (l.then === to && src.states.includes(l.if)) out[l.if] = l.shift;
    return out;
  }

  /**
   * Set how system `from` affects system `to`: `shifts` maps each of from's states to a
   * shift from -1 to 1 (0, blank or missing = no effect). Replaces every earlier effect of
   * from on to; effects from other states or on other systems are untouched.
   * Returns { chain, count } (count = effects now set) or { error }.
   */
  function setEffects(chain, from, to, shifts) {
    const src = systemNamed(chain, from);
    if (!src) return { error: `There is no system "${from}".` };
    if (!systemNamed(chain, to)) return { error: `There is no system "${to}".` };
    if (from === to) return { error: "A system can't have an effect on itself; its own arrows already do that." };
    const add = [];
    for (const [state, raw] of Object.entries(shifts || {})) {
      if (!src.states.includes(state)) return { error: `"${state}" is not in ${from}.` };
      if (raw === "" || raw === null || raw === undefined) continue;
      const v = typeof raw === "number" ? raw : Number(String(raw).trim().replace("−", "-"));
      if (!Number.isFinite(v) || v < -1 || v > 1) return { error: `The effect of ${state} must be a number from -1 to 1.` };
      if (v !== 0) add.push({ state, shift: Math.round(v * 1000) / 1000 });
    }
    const out = copyChain(chain);
    const links = Array.isArray(out.links) ? out.links : [];
    const kept = links.filter((l) => !(l.then === to && src.states.includes(l.if)));
    // In the order of from's levels (lowest first), after the other links.
    add.sort((a, b) => src.states.indexOf(a.state) - src.states.indexOf(b.state));
    out.links = [...kept, ...add.map((a) => ({ if: a.state, then: to, shift: a.shift }))];
    return { chain: out, count: add.length };
  }

  // ---------- placing labels on effect arrows ----------
  /**
   * Where to put the labels of a set of arrows so that no two labels overlap.
   * `items` are { start, end, w, h } (a straight arrow and its label's size), in the order
   * they should get the best spots. `obstacles` are boxes { x, y, w, h } (centre and size)
   * that labels should avoid if they can, such as states and other numbers. Each label is
   * tried along its own arrow (middle first, then towards the ends), then a little to
   * either side of it, further and further out. A spot that touches another label is never
   * used; one that touches an obstacle only when nothing better turns up.
   * Returns the centre { x, y } of each label, in the same order.
   */
  const LABEL_SPOTS = [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78];
  function placeLabels(items, obstacles = [], pad = 3) {
    const hits = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 2 * pad && Math.abs(a.y - b.y) * 2 < a.h + b.h + 2 * pad;
    const placed = [];
    return items.map((it) => {
      const d = { x: it.end.x - it.start.x, y: it.end.y - it.start.y };
      const len = Math.hypot(d.x, d.y) || 1;
      const n = { x: -d.y / len, y: d.x / len };
      // Sideways steps: enough to clear a label of the same size lying across the arrow.
      const step = Math.abs(n.x) * it.w + Math.abs(n.y) * it.h + pad;
      let fallback = null;
      for (let k = 0; k <= 40; k++) {
        const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
        for (const t of LABEL_SPOTS) {
          const box = { x: it.start.x + d.x * t + n.x * off, y: it.start.y + d.y * t + n.y * off, w: it.w, h: it.h };
          if (placed.some((q) => hits(box, q))) continue;
          if (!obstacles.some((q) => hits(box, q))) {
            placed.push(box);
            return { x: box.x, y: box.y };
          }
          if (!fallback) fallback = box;
        }
        // Once there's a free-of-labels spot, don't wander more than a couple of steps away for a perfect one.
        if (fallback && k >= 4) break;
      }
      const box = fallback || { x: it.start.x + d.x / 2, y: it.start.y + d.y / 2 - (placed.length + 1) * (it.h + pad) * 41, w: it.w, h: it.h };
      placed.push(box);
      return { x: box.x, y: box.y };
    });
  }

  // ---------- copy, paste and delete a set of states (the Edit menu) ----------
  /**
   * What gets copied for the states `names`: the states, the arrows between them
   * (each row rescaled to sum to 1; a state with no copied arrows stays put), the
   * systems they belong to (only their copied states), the copied states' effects, and starts.
   * Arrows to states that weren't copied are left behind. Effects on systems that weren't
   * copied are marked `outside`: a paste keeps them where a system with that name exists.
   * `positions` maps names to {x, y}, so a paste keeps the same arrangement.
   */
  function copyStates(chain, names, positions = {}) {
    const pick = new Set(names);
    const idx = chain.states.map((s, i) => (pick.has(s) ? i : -1)).filter((i) => i >= 0);
    const states = idx.map((i) => chain.states[i]);
    const matrix = idx.map((i, r) => renormalize(idx.map((j) => chain.matrix[i][j]), r));
    const groups = (Array.isArray(chain.groups) ? chain.groups : [])
      .map((g) => ({ name: g.name, color: g.color, states: g.states.filter((s) => pick.has(s)) }))
      .filter((g) => g.states.length);
    const names2 = new Set(groups.map((g) => g.name));
    // Effects from copied states: on copied systems, and on systems left behind (a paste keeps
    // those only where a system of that name exists, e.g. pasting back into the same tab).
    const links = (Array.isArray(chain.links) ? chain.links : []).filter((l) => pick.has(l.if)).map((l) => ({ ...l, ...(names2.has(l.then) ? {} : { outside: true }) }));
    const parsed = parseModel(chain).model;
    const start = parsed ? parsed.start.map((i) => chain.states[i]).filter((s) => pick.has(s)) : [];
    const pos = {};
    for (const s of states) if (positions[s]) pos[s] = { x: positions[s].x, y: positions[s].y };
    return { kind: "markov-states", states, matrix, groups, links, start, positions: pos };
  }

  /**
   * Paste a copy (from copyStates) into `chain`. Names that are taken get a number
   * ("Rabbits" -> "Rabbits 2"); a renamed system's states follow ("Rabbits Low" ->
   * "Rabbits 2 Low"). Pasted systems stay systems; pasted states that weren't in one join
   * the states outside every system. Returns { chain, names: {copied: pasted}, systems: {copied: pasted} }.
   */
  function pasteStates(chain, clip) {
    if (!clip || clip.kind !== "markov-states" || !Array.isArray(clip.states) || !clip.states.length) return { error: "Nothing to paste." };
    const out = copyChain(chain);
    const groupsIn = Array.isArray(out.groups) ? out.groups : [];
    const takenSystems = groupsIn.map((g) => g.name);
    const systems = {};
    for (const g of clip.groups || []) {
      const name = uniqueName(takenSystems, g.name);
      takenSystems.push(name);
      systems[g.name] = name;
    }
    const sysOf = new Map();
    for (const g of clip.groups || []) for (const s of g.states) sysOf.set(s, g.name);
    const taken = [...out.states];
    const names = {};
    for (const s of clip.states) {
      let base = s;
      const g = sysOf.get(s);
      if (g && systems[g] !== g && s.startsWith(g + " ")) base = systems[g] + s.slice(g.length);
      const name = uniqueName(taken, base);
      taken.push(name);
      names[s] = name;
    }
    const n0 = out.states.length;
    const k = clip.states.length;
    out.states.push(...clip.states.map((s) => names[s]));
    out.matrix = out.matrix.map((row) => [...row, ...new Array(k).fill(0)]);
    clip.matrix.forEach((row) => out.matrix.push([...new Array(n0).fill(0), ...row]));
    const pastedGroups = [];
    for (const g of clip.groups || []) {
      // Keep its colour unless another system already uses it.
      const all = [...groupsIn, ...pastedGroups];
      const color = g.color && !all.some((x) => x.color === g.color) ? g.color : freeColor(all);
      pastedGroups.push({ name: systems[g.name], states: g.states.map((s) => names[s]), color });
    }
    if (pastedGroups.length || groupsIn.length) {
      // Starts of every group already there (including the loose states), then the pasted systems'.
      const parsed = parseModel(chain).model;
      const before = parsed && parsed.grouped ? parsed.start.map((i) => chain.states[i]) : Array.isArray(chain.start) ? chain.start : chain.states.length ? [chain.states[0]] : [];
      out.groups = [...groupsIn, ...pastedGroups];
      const here = new Set(groupsIn.map((g) => g.name));
      const pastedLinks = (clip.links || [])
        .map((l) => ({ if: names[l.if], then: l.outside ? (here.has(l.then) ? l.then : undefined) : systems[l.then], shift: l.shift }))
        .filter((l) => l.if !== undefined && l.then !== undefined);
      out.links = [...(Array.isArray(out.links) ? out.links : []), ...pastedLinks];
      const pastedStarts = (clip.start || []).filter((s) => sysOf.has(s)).map((s) => names[s]);
      // A plain chain's states become "not in a system": keep their start too.
      out.start = [...before.filter((s) => out.states.includes(s)), ...pastedStarts];
    }
    const errors = validateModel(out);
    if (errors.length) return { error: errors[0] };
    return { chain: out, names, systems };
  }

  /**
   * Delete the states `names` with every arrow into or out of them. Rows that lose
   * arrows are rescaled (a state left with none stays put). A system that loses all its
   * states disappears, with the effects on it; effects from deleted states go too.
   * Deleting everything leaves an empty chain. Returns { chain, removedSystems } or { error }.
   */
  function deleteStates(chain, names) {
    const del = new Set(names.filter((s) => chain.states.includes(s)));
    if (!del.size) return { error: "Nothing selected to delete." };
    const keep = chain.states.map((s, i) => (del.has(s) ? -1 : i)).filter((i) => i >= 0);
    if (!keep.length) return { chain: { states: [], matrix: [] }, removedSystems: (chain.groups || []).map((g) => g.name) };
    const sub = {
      states: keep.map((i) => chain.states[i]),
      matrix: keep.map((i, r) => {
        const row = keep.map((j) => chain.matrix[i][j]);
        const lost = chain.matrix[i].some((p, j) => p > 0 && del.has(chain.states[j]));
        return lost ? renormalize(row, r) : row;
      }),
    };
    let removedSystems = [];
    if (Array.isArray(chain.groups)) {
      const groups = chain.groups.map((g) => ({ ...g, states: g.states.filter((s) => !del.has(s)) }));
      removedSystems = groups.filter((g) => !g.states.length).map((g) => g.name);
      // Starts that survive are kept; a group whose start went begins at its lowest level.
      const parsed = parseModel(chain).model;
      if (parsed) sub.start = parsed.start.map((i) => chain.states[i]).filter((s) => !del.has(s));
      sub.links = (chain.links || []).filter((l) => !del.has(l.if));
      const res = applySystems(sub, groups.filter((g) => g.states.length));
      return { chain: res.chain, removedSystems };
    }
    if (Array.isArray(chain.start) && !del.has(chain.start[0]) && chain.start[0] !== sub.states[0]) sub.start = [chain.start[0]];
    return { chain: sub, removedSystems };
  }

  /**
   * A free spot for a new node near `near`: at least `gap` from every other node and
   * inside the bounds. Searches outward in rings; falls back to `near` (clamped).
   */
  function freeSpot(positions, near, r, bounds, gap = 2.5 * r + 10) {
    const a = area(bounds);
    const inside = (p) => p.x >= a.x0 + r && p.x <= a.x1 - r && p.y >= a.y0 + r && p.y <= a.y1 - r;
    const clear = (p) => positions.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= gap);
    if (inside(near) && clear(near)) return { ...near };
    for (let ring = 1; ring <= 40; ring++) {
      const dist = ring * r;
      const steps = 8 * ring;
      for (let s = 0; s < steps; s++) {
        const t = (2 * Math.PI * s) / steps + ring * 0.37;
        const p = { x: near.x + dist * Math.cos(t), y: near.y + dist * Math.sin(t) };
        if (inside(p) && clear(p)) return p;
      }
    }
    return clampInto(bounds, r, near);
  }

  /** Spread n nodes evenly on a circle inside a width × height area. */
  function circleLayout(n, width, height, margin = 110) {
    const cx = width / 2;
    const cy = height / 2;
    if (n === 1) return [{ x: cx, y: cy }];
    const radius = Math.max(40, Math.min(width, height) / 2 - margin);
    return Array.from({ length: n }, (_, i) => {
      const t = -Math.PI / 2 + (2 * Math.PI * i) / n;
      return { x: cx + radius * Math.cos(t), y: cy + radius * Math.sin(t) };
    });
  }

  /** Format probabilities for labels: 0.5 -> "0.5", 0.3333 -> "0.33". */
  function formatProbability(p) {
    return String(Math.round(p * 100) / 100);
  }

  function f(v) {
    return Math.round(v * 100) / 100;
  }

  return {
    ROW_TOLERANCE,
    validateChain,
    validateModel,
    parseModel,
    modelToJson,
    shiftRow,
    groupOdds,
    sampleIndex,
    stepModel,
    seededRandom,
    edgesOf,
    edgeStyle,
    edgeGeometry,
    selfLoopGeometry,
    circleLayout,
    groupLayout,
    uniqueName,
    addState,
    removeState,
    freeSpot,
    formatProbability,
    setTransition,
    NEW_CONNECTION_P,
    addTransition,
    removeTransition,
    PUSH_DEFAULTS,
    clampInto,
    pushStep,
    settleHomes,
    atRest,
    checkStateName,
    unit,
    placeLabels,
    SYSTEM_COLORS,
    makeSystem,
    renameSystem,
    removeSystem,
    checkSystemName,
    effectsBetween,
    setEffects,
    copyStates,
    pasteStates,
    deleteStates,
  };
});
