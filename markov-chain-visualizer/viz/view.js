/*
 * SVG renderer for a Markov chain with draggable states.
 * Depends on window.Markov (markov.js).
 *
 *   const view = new MarkovView(svgElement, { radius: 30 });
 *   view.setChain({ states: ["A", "B"], matrix: [[0.9, 0.1], [0.5, 0.5]] });
 */
(function (root) {
  "use strict";
  const M = root.Markov;
  const SVG_NS = "http://www.w3.org/2000/svg";
  const CLICK_SLOP = 4; // pixels a pointer may move and still count as a click
  const CANVAS_SCALE = 4; // the canvas is 4x as wide and 4x as tall as the home view
  const ZOOM_MIN = 0.2; // far enough out to see the whole canvas (it needs 1/CANVAS_SCALE)
  const ZOOM_MAX = 4;
  const PALETTE = ["#2a7ab0", "#c0562b", "#3c8d4f", "#8a4fb3", "#b08a1e", "#1f8a8a", "#b0406f", "#5a6b7a"];

  function el(name, attrs = {}, parent) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  }

  class MarkovView {
    constructor(svg, options = {}) {
      this.svg = svg;
      this.radius = options.radius ?? 30;
      this.width = options.width ?? 900;
      this.height = options.height ?? 600;
      // width × height is the home view (what Reset view shows, and where examples are laid out).
      // The canvas itself is CANVAS_SCALE times as wide and as tall, centred on the home view.
      const scale = options.canvasScale ?? CANVAS_SCALE;
      const padX = (this.width * (scale - 1)) / 2;
      const padY = (this.height * (scale - 1)) / 2;
      this.bounds = { minX: -padX, minY: -padY, maxX: this.width + padX, maxY: this.height + padY };
      svg.classList.add("markov-view");
      // Edge of the canvas: states can't go past it. Only visible when zoomed out or panned near it.
      const b = this.bounds;
      this.worldRect = el("rect", { class: "world", x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY }, svg);
      this.onViewChange = options.onViewChange || null; // called after zooming or panning
      this.viewport = { x: 0, y: 0, zoom: 1 }; // the part of the canvas on screen (see setViewport)
      this.applyViewport();
      // Mouse wheel zooms toward the pointer; holding the middle button pans.
      svg.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
      svg.addEventListener("pointerdown", (e) => this.startPan(e));
      // Stop the browser's middle-click autoscroll (and middle-click paste on Linux) over the canvas.
      svg.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault());
      svg.addEventListener("auxclick", (e) => e.button === 1 && e.preventDefault());
      this.linkLayer = el("g", { class: "links" }, svg); // dashed arrows for links that apply right now
      this.edgeLayer = el("g", { class: "edges" }, svg);
      this.labelLayer = el("g", { class: "edge-labels" }, svg);
      // Dashed arrow that follows the pointer while picking a target for a new connection.
      const defs = el("defs", {}, svg);
      const marker = el("marker", { id: "rubber-head", viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, defs);
      el("path", { d: "M0,0 L10,5 L0,10 z", fill: "#333" }, marker);
      const linkHead = el("marker", { id: "link-head", viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "6", markerHeight: "6", orient: "auto" }, defs);
      el("path", { d: "M0,0 L10,5 L0,10 z", fill: "#555" }, linkHead);
      this.rubber = el("path", { class: "rubber", "marker-end": "url(#rubber-head)", fill: "none", stroke: "#333" }, svg);
      this.rubber.style.display = "none";
      // Dashed arrows from one system's name to another's, for every pair with effects (click to edit).
      this.systemEffectLayer = el("g", { class: "system-effects" }, svg);
      this.systemEffectLayer.addEventListener("pointerdown", (e) => {
        const g = e.target.closest("g[data-from]");
        if (!g || e.button !== 0 || this.connect) return;
        e.preventDefault();
        e.stopPropagation();
        this.openEffectEditor(Number(g.dataset.from), Number(g.dataset.to));
      });
      this.groupLabelLayer = el("g", { class: "group-labels" }, svg);
      this.nodeLayer = el("g", { class: "nodes" }, svg);
      // Dashed box drawn while you drag on empty canvas to pick states for a system.
      this.selectBox = el("rect", { class: "select-box" }, svg);
      this.selectBox.style.display = "none";
      this.boxing = null; // { start, pointerId, moved, caught } while drawing that box
      svg.addEventListener("pointerdown", (e) => this.startBox(e));
      // Click a system's name to rename it or remove it.
      this.groupLabelLayer.addEventListener("pointerdown", (e) => {
        const t = e.target.closest("text[data-group]");
        if (!t || e.button !== 0) return;
        if (this.connect && this.connect.kind === "effect") {
          this.pickEffectTarget(e, Number(t.dataset.group));
          return;
        }
        if (this.connect) return;
        e.preventDefault();
        e.stopPropagation();
        const gi = Number(t.dataset.group);
        this.setSelection(this.model.groups[gi].states); // clicking a system's name selects all of it
        this.openSystemEditor(gi);
      });
      this.chain = null;
      this.positions = [];
      this.drag = null;
      this.connect = null; // { from, pointer } while choosing a target for a new connection
      this.homes = [];
      this.anim = null; // requestAnimationFrame id while the push simulation is running
      this.onChange = options.onChange || null; // called with the chain after an edit
      this.onLayoutChange = options.onLayoutChange || null; // called when states settle in new places
      this.onPlayChange = options.onPlayChange || null; // called after a step or a reset of the simulation
      this.model = null; // groups, links and start state(s); see Markov.parseModel
      // Display options for links between groups (dashed "effect" arrows).
      this.showEffects = options.showEffects ?? true; // draw the effects that apply this turn
      this.showAllEffects = options.showAllEffects ?? false; // also draw the ones that don't apply now (faded)
      this.current = []; // current state index for each group
      this.selected = new Set(); // selected state indices (click, Shift/Ctrl-click, box, or a system's name)
      this.onSelectionChange = options.onSelectionChange || null;
      this.effectEditor = null; // the box for one system's effect on another, while open
      this.turn = 0;
      this.createEditor();
      this.createConnectUi();
    }

    /** Show a chain. Nodes keep their position if a state with the same name was already on screen. */
    /**
     * Show a chain (optionally with groups / links / start; see markov.js).
     * layout: saved { positions, homes } by state name. play: saved { turn, current: [state names] }.
     */
    setChain(chain, layout, play) {
      const errors = M.validateModel(chain);
      if (errors.length) throw new Error(errors.join("\n"));
      const model = M.parseModel(chain).model;

      const keepSelected = this.chain ? this.getSelection() : [];
      const old = new Map();
      if (this.chain) this.chain.states.forEach((s, i) => old.set(s, this.positions[i]));
      const fresh = model.grouped
        ? M.groupLayout(model, chain.states.length, this.width, this.height)
        : M.circleLayout(chain.states.length, this.width, this.height);
      const oldHome = new Map();
      if (this.chain) this.chain.states.forEach((s, i) => oldHome.set(s, this.homes[i]));
      this.positions = chain.states.map((s, i) => (old.has(s) ? { ...old.get(s) } : fresh[i]));
      // Where each state "wants" to be: its start position, or where it was last dragged to.
      this.homes = chain.states.map((s, i) => (oldHome.has(s) ? { ...oldHome.get(s) } : { ...this.positions[i] }));
      // A saved layout ({ positions: {name: {x, y}}, homes: {...} }) wins over everything else.
      if (layout) {
        const ok = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
        chain.states.forEach((s, i) => {
          const p = layout.positions && layout.positions[s];
          const h = layout.homes && layout.homes[s];
          if (ok(p)) this.positions[i] = this.clamp(p);
          if (ok(h)) this.homes[i] = this.clamp(h);
          else if (ok(p)) this.homes[i] = { ...this.positions[i] };
        });
      }
      this.chain = { states: [...chain.states], matrix: chain.matrix.map((r) => [...r]) };
      this.model = model;
      this.current = [...model.start];
      this.turn = 0;
      if (play && Array.isArray(play.current) && play.current.length === model.groups.length) {
        const ids = play.current.map((s) => chain.states.indexOf(s));
        if (ids.every((id, g) => id >= 0 && model.groupOf[id] === g)) {
          this.current = ids;
          this.turn = Number.isInteger(play.turn) && play.turn >= 0 ? play.turn : 0;
        }
      }

      this.closeEditor();
      this.closeEffectEditor();
      this.cancelConnect();
      this.buildNodes();
      // Keep the same states selected (by name) across rebuilds; a new tab starts with none.
      const keep = new Set(keepSelected);
      this.selected = new Set(chain.states.map((s, i) => (keep.has(s) ? i : -1)).filter((i) => i >= 0));
      this.render();
      if (this.onSelectionChange && keepSelected.length !== this.selected.size) this.onSelectionChange(this.getSelection());
    }

    /** Remove every state, link and group: an empty canvas, ready for new states. */
    clear() {
      this.forgetLayout();
      this.setChain({ states: [], matrix: [] });
      this.changed();
      this.layoutChanged();
      this.playChanged();
    }

    /** Make the next setChain place every state fresh instead of reusing positions by name. */
    forgetLayout() {
      this.chain = null;
      this.positions = [];
      this.homes = [];
    }

    clamp(p) {
      return M.clampInto(this.bounds, this.radius, p);
    }

    /** Where every state is, keyed by name, for saving. Homes are what matter once things settle. */
    getLayout() {
      const positions = {};
      const homes = {};
      this.chain.states.forEach((s, i) => {
        positions[s] = { x: this.positions[i].x, y: this.positions[i].y };
        homes[s] = { x: this.homes[i].x, y: this.homes[i].y };
      });
      return { positions, homes };
    }

    getChain() {
      return M.modelToJson(this.chain.states, this.chain.matrix, this.model);
    }

    // ---------- simulation: stepping through turns ----------
    /** Where the simulation is: { turn, current: [state name per group] }. */
    getPlay() {
      return { turn: this.turn, current: this.current.map((i) => this.chain.states[i]) };
    }

    /** Advance one turn. rng() gives numbers in [0, 1); defaults to Math.random. */
    step(rng) {
      if (!this.chain.states.length) return; // an empty tab has nothing to step
      this.current = M.stepModel(this.chain, this.model, this.current, rng);
      this.turn += 1;
      this.render();
      this.playChanged();
    }

    /** Go back to turn 0 and the start state(s). */
    resetPlay() {
      this.current = [...this.model.start];
      this.turn = 0;
      this.render();
      this.playChanged();
    }

    /** Next-turn odds for every group, with readable names (for the side panel). */
    getOdds() {
      const name = (i) => this.chain.states[i];
      return this.model.groups.map((g, gi) => {
        const o = M.groupOdds(this.chain, this.model, this.current, gi);
        return {
          group: g.name,
          now: name(o.from),
          states: o.states.map(name),
          base: o.base,
          probs: o.probs,
          delta: o.delta,
          reasons: o.reasons.map((l) => ({ if: name(l.ifState), shift: l.shift })),
        };
      });
    }

    /** Links with readable names (for the side panel). */
    getLinks() {
      return this.model.links.map((l) => ({ if: this.chain.states[l.ifState], then: this.model.groups[l.group].name, shift: l.shift }));
    }

    /** Show or hide the dashed effect arrows; `all` also shows effects that don't apply this turn. */
    setEffectDisplay(show, all) {
      this.showEffects = !!show;
      this.showAllEffects = !!all;
      if (this.chain) this.render(); // may be called before any chain is shown
    }

    /** Make state i the starting state of its group. Before the first step it also becomes the current state. */
    setStart(i) {
      const g = this.model.groupOf[i];
      if (g === undefined) return;
      this.model.start[g] = i;
      if (this.turn === 0) this.current[g] = i;
      this.render();
      this.changed();
      this.playChanged();
    }

    playChanged() {
      if (this.onPlayChange) this.onPlayChange(this.getPlay());
    }

    /** Colour for a state: its group's colour if it has one, else the palette. */
    colorOf(i) {
      if (this.model && this.model.grouped) {
        const g = this.model.groupOf[i];
        // States outside every system are coloured one by one, as in a plain chain.
        if (this.model.groups[g].implicit) return PALETTE[i % PALETTE.length];
        return this.model.groups[g].color || PALETTE[g % PALETTE.length];
      }
      return PALETTE[i % PALETTE.length];
    }

    /** Text shown inside a state's circle: "Low" for "Rabbits Low" when grouped (the group name is shown above). */
    shortName(i) {
      const name = this.chain.states[i];
      if (this.model && this.model.grouped) {
        const prefix = this.model.groups[this.model.groupOf[i]].name + " ";
        if (name.startsWith(prefix) && name.length > prefix.length) return name.slice(prefix.length);
      }
      return name;
    }

    buildNodes() {
      this.nodeLayer.replaceChildren();
      this.nodeEls = this.chain.states.map((name, i) => {
        const g = el("g", { class: "node", "data-state": name, tabindex: "0" }, this.nodeLayer);
        el("circle", { r: this.radius, fill: this.colorOf(i) }, g);
        const text = el("text", { "text-anchor": "middle", "dominant-baseline": "central" }, g);
        text.textContent = this.shortName(i);
        el("title", {}, g).textContent = name;
        g.addEventListener("pointerdown", (e) => {
          if (this.connect) this.pickConnectTarget(e, i);
          else this.startDrag(e, i);
        });
        return g;
      });
    }

    /** Re-draw node positions and every edge. Called on every drag move; cheap for small and medium chains. */
    render() {
      const r = this.radius;
      const { states, matrix } = this.chain;
      this.nodeEls.forEach((g, i) => g.setAttribute("transform", `translate(${this.positions[i].x} ${this.positions[i].y})`));

      const centroids = this.groupCentroids();

      // Current state of each group: bold text and a bold outline.
      const now = new Set(this.current);
      this.nodeEls.forEach((g, i) => g.classList.toggle("current", now.has(i)));

      // Group names above each group (only for grouped chains).
      this.groupLabelLayer.replaceChildren();
      if (this.model.grouped) {
        this.model.groups.forEach((grp, gi) => {
          if (grp.implicit) return; // states outside every system have no label
          const top = Math.min(...grp.states.map((i) => this.positions[i].y));
          // Zoomed out, names grow in canvas units so they stay the same size on screen.
          const grow = 1 / Math.min(1, this.viewport.zoom);
          const t = el("text", { x: centroids[gi].x, y: Math.max(this.bounds.minY + 14, top - r - 88), "text-anchor": "middle", fill: this.colorOf(grp.states[0]), "data-group": gi, "font-size": 16 * grow }, this.groupLabelLayer);
          t.textContent = grp.name;
          el("title", {}, t).textContent = `${grp.name}: click to rename or remove this system`;
        });
      }

      this.showSelection();
      this.edgeLayer.replaceChildren();
      this.labelLayer.replaceChildren();
      const edgeLabels = []; // where the probability numbers are, for the effect labels to avoid
      for (const { from, to, p } of M.edgesOf(this.chain)) {
        const geo = this.edgeGeo(from, to, centroids);
        if (geo.hidden) continue;

        const color = this.colorOf(from);
        const g = el("g", { class: "edge", "data-from": states[from], "data-to": states[to] }, this.edgeLayer);
        // Wide transparent copy of the line so thin arrows are still easy to click.
        el("path", { class: "hit", d: geo.path, stroke: "transparent", "stroke-width": Math.max(16, geo.width + 10), fill: "none" }, g);
        el("path", { d: geo.path, stroke: color, "stroke-width": geo.width, fill: "none" }, g);
        el("polygon", { points: geo.head.map((q) => `${q.x},${q.y}`).join(" "), fill: color }, g);
        el("title", {}, g).textContent = `${states[from]} → ${states[to]}: ${p}`;

        const label = el("text", { x: geo.label.x, y: geo.label.y, "text-anchor": "middle", "dominant-baseline": "central", fill: color }, this.labelLayer);
        label.textContent = M.formatProbability(p);
        edgeLabels.push({ x: geo.label.x, y: geo.label.y, w: 8 + 7 * label.textContent.length, h: 16 });
        // pointerdown, not click: committing an open edit re-draws the edges, and a
        // click whose element was replaced mid-press never fires.
        const open = (e) => {
          if (e.button !== undefined && e.button !== 0) return;
          e.preventDefault(); // keep focus from jumping away from the box we are about to open
          e.stopPropagation();
          this.openEdgeEditor(from, to, geo.label);
        };
        g.addEventListener("pointerdown", open);
        label.addEventListener("pointerdown", open);
      }
      this.drawLinks(centroids, edgeLabels);
      if (this.connect) this.drawRubber();
    }

    /** Geometry of the arrow from -> to as currently laid out. */
    /**
     * For grouped chains, draw a dashed arrow for every link that applies this turn:
     * from the current state that triggers it to the middle of the group it tilts,
     * labelled with that group's name and an up or down arrow.
     */
    /** Where each named system's name sits (null for the states outside every system). */
    labelAnchors(centroids) {
      const r = this.radius;
      return this.model.groups.map((grp, gi) => {
        if (grp.implicit) return null;
        const top = Math.min(...grp.states.map((i) => this.positions[i].y));
        return { x: centroids[gi].x, y: Math.max(this.bounds.minY + 14, top - r - 88) };
      });
    }

    /**
     * One semi-transparent dashed arrow per pair of systems with any effect, arcing from
     * the source's name over to the target's name. Two-way pairs arc at different heights.
     */
    drawSystemEffects(centroids) {
      const layer = this.systemEffectLayer;
      layer.replaceChildren();
      if (!this.model.grouped || !this.showEffects) return;
      const anchors = this.labelAnchors(centroids);
      const grow = 1 / Math.min(1, this.viewport.zoom);
      const pairs = new Map();
      for (const l of this.model.links) {
        const from = this.model.groupOf[l.ifState];
        if (!anchors[from] || !anchors[l.group]) continue;
        const key = `${from}>${l.group}`;
        if (!pairs.has(key)) pairs.set(key, { from, to: l.group, links: [] });
        pairs.get(key).links.push(l);
      }
      for (const { from, to, links } of pairs.values()) {
        const a = anchors[from];
        const b = anchors[to];
        const lift = 22 * grow; // start and end just above the names
        // Leave from just beside the source name on the target's side, and land a little
        // further out on the target, so arrows meeting above one name don't share a point.
        const dir = b.x >= a.x ? 1 : -1;
        const start = { x: a.x + 8 * dir * grow, y: a.y - lift };
        const end = { x: b.x - 24 * dir * grow, y: b.y - lift };
        const dist = Math.hypot(end.x - start.x, end.y - start.y);
        if (dist < 1) continue;
        // Left-to-right arcs a little, right-to-left higher, so a two-way pair doesn't overlap.
        const h = (start.x <= end.x ? 0.18 : 0.32) * dist + 20 * grow;
        const c = { x: (start.x + end.x) / 2, y: Math.min(start.y, end.y) - h };
        // Stop short of the target name so the arrowhead is visible.
        const tail = M.unit({ x: end.x - c.x, y: end.y - c.y });
        const stop = { x: end.x - tail.x * 6 * grow, y: end.y - tail.y * 6 * grow };
        const g = el("g", { class: "system-effect", "data-from": from, "data-to": to }, layer);
        const d = `M ${start.x} ${start.y} Q ${c.x} ${c.y} ${stop.x} ${stop.y}`;
        el("path", { class: "hit", d, stroke: "transparent", "stroke-width": 14 * grow, fill: "none" }, g);
        el("path", { class: "line", d, "marker-end": "url(#link-head)", "stroke-width": 2 * grow }, g);
        const fromName = this.model.groups[from].name;
        const toName = this.model.groups[to].name;
        const parts = links.map((l) => `${this.shortName(l.ifState)} ${l.shift > 0 ? "+" : "−"}${Math.abs(l.shift)}`);
        el("title", {}, g).textContent = `${fromName} affects ${toName}: ${parts.join(", ")}. Click to change.`;
      }
    }

    drawLinks(centroids, edgeLabels = []) {
      this.linkLayer.replaceChildren();
      this.drawSystemEffects(centroids);
      if (!this.model.grouped || !this.showEffects) return;
      const r = this.radius;
      const arrows = [];
      for (const l of this.model.links) {
        const active = this.current[this.model.groupOf[l.ifState]] === l.ifState;
        if (!active && !this.showAllEffects) continue;
        const a = this.positions[l.ifState];
        const b = centroids[l.group];
        const d = { x: b.x - a.x, y: b.y - a.y };
        const len = Math.hypot(d.x, d.y);
        if (len < 2 * r) continue;
        const u = { x: d.x / len, y: d.y / len };
        const start = { x: a.x + u.x * (r + 6), y: a.y + u.y * (r + 6) };
        const end = { x: b.x - u.x * 10, y: b.y - u.y * 10 };
        arrows.push({ l, active, start, end });
      }
      // Draw every arrow first, then lay out the labels so none overlap (the ones that apply
      // this turn get the best spots), keeping clear of states, numbers and system names.
      const items = [];
      for (const { l, active, start, end } of arrows) {
        const up = l.shift > 0;
        const g = el("g", { class: `link ${up ? "up" : "down"}${active ? " active" : " inactive"}` }, this.linkLayer);
        el("path", { d: `M ${start.x} ${start.y} L ${end.x} ${end.y}`, "marker-end": "url(#link-head)" }, g);
        const groupName = this.model.groups[l.group].name;
        const t = el("text", { x: 0, y: 0, "text-anchor": "middle", "dominant-baseline": "central" }, g);
        t.textContent = `${groupName} ${up ? "↑" : "↓"} ${up ? "+" : "−"}${Math.abs(l.shift)}`;
        el("title", {}, g).textContent = `${this.chain.states[l.ifState]} makes ${groupName} more likely to go ${up ? "up" : "down"} next turn (${l.shift > 0 ? "+" : "−"}${Math.abs(l.shift)})${active ? "" : ". Not active this turn"}.`;
        const size = this.textSize(t);
        items.push({ t, active, start, end, w: size.w, h: size.h });
      }
      items.sort((p, q) => Number(q.active) - Number(p.active)); // stable: otherwise in link order
      const obstacles = [
        ...this.positions.map((p) => ({ x: p.x, y: p.y, w: 2 * r, h: 2 * r })),
        ...edgeLabels,
        ...[...this.groupLabelLayer.querySelectorAll("text")].map((t) => {
          const fs = Number(t.getAttribute("font-size")) || 16;
          return { x: Number(t.getAttribute("x")), y: Number(t.getAttribute("y")) - fs * 0.35, w: fs * 0.62 * t.textContent.length + 8, h: fs * 1.3 };
        }),
      ];
      const spots = M.placeLabels(items, obstacles);
      items.forEach((it, k) => {
        it.t.setAttribute("x", spots[k].x);
        it.t.setAttribute("y", spots[k].y);
      });
    }

    /** Size of an SVG text in canvas units (cached by its text, since the style is fixed). */
    textSize(t) {
      if (!this.textSizes) this.textSizes = new Map();
      const key = t.textContent;
      if (!this.textSizes.has(key)) {
        let w = 0;
        let h = 0;
        try {
          const b = t.getBBox();
          w = b.width;
          h = b.height;
        } catch (e) {
          /* not laid out yet */
        }
        // Not measurable (hidden): estimate, and don't cache the guess.
        if (!(w > 0 && h > 0)) return { w: 8 * key.length + 8, h: 17 };
        this.textSizes.set(key, { w: w + 4, h });
      }
      return this.textSizes.get(key);
    }

    /** Middle of each group (the whole chain is one group when there are no groups). */
    groupCentroids() {
      return this.model.groups.map((g) => {
        const k = g.states.length;
        return g.states.reduce((acc, i) => ({ x: acc.x + this.positions[i].x / k, y: acc.y + this.positions[i].y / k }), { x: 0, y: 0 });
      });
    }

    edgeGeo(from, to, centroids) {
      const { matrix } = this.chain;
      if (!centroids) centroids = this.groupCentroids();
      const centroid = centroids[this.model.groupOf[from]];
      const a = this.positions[from];
      const p = matrix[from][to];
      if (from === to) {
        // Loop points away from the middle of its group; straight up if the node is the centre.
        return M.selfLoopGeometry(a, this.radius, p, M.unit({ x: a.x - centroid.x, y: a.y - centroid.y }));
      }
      const curved = matrix[to][from] > 0; // both directions exist: bend them apart
      return M.edgeGeometry(a, this.positions[to], this.radius, p, curved);
    }

    // ---------- zoom and pan ----------
    /**
     * The visible part of the canvas: zoom 1 shows the whole area; x, y is its top-left
     * corner in canvas units. Done with the SVG viewBox, so every pointer position that
     * goes through toSvgPoint (dragging, boxes, right-click, connecting) stays correct.
     */
    getViewport() {
      return { ...this.viewport };
    }

    setViewport(v, quiet) {
      const ok = v && [v.x, v.y, v.zoom].every(Number.isFinite) && v.zoom > 0;
      const zoom = ok ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.zoom)) : 1;
      const w = this.width / zoom;
      const h = this.height / zoom;
      let x = ok ? v.x : 0;
      let y = ok ? v.y : 0;
      // Keep the middle of the screen over the canvas area, so you can't lose it.
      const b = this.bounds;
      x = Math.min(b.maxX - w / 2, Math.max(b.minX - w / 2, x));
      y = Math.min(b.maxY - h / 2, Math.max(b.minY - h / 2, y));
      this.viewport = { x, y, zoom };
      this.applyViewport();
      if (!quiet && this.onViewChange) this.onViewChange(this.getViewport());
    }

    resetViewport() {
      this.setViewport({ x: 0, y: 0, zoom: 1 });
    }

    /** Zoom by `factor` keeping canvas point `at` under the same spot on screen. */
    zoomBy(factor, at) {
      const { x, y, zoom } = this.viewport;
      const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom * factor));
      if (!at) at = { x: x + this.width / zoom / 2, y: y + this.height / zoom / 2 };
      const k = zoom / next; // how much wider the view gets
      this.setViewport({ x: at.x - (at.x - x) * k, y: at.y - (at.y - y) * k, zoom: next });
    }

    applyViewport() {
      if (this.printing) return; // the PDF layout owns the viewBox until endPrint
      const { x, y, zoom } = this.viewport;
      this.svg.setAttribute("viewBox", `${x} ${y} ${this.width / zoom} ${this.height / zoom}`);
      this.svg.style.setProperty("--zoom", zoom);
      if (this.chain) this.render(); // system names are resized to stay readable
      if (this.editor && !this.editor.box.hidden) this.placeEditor();
    }

    // ---------- saving as PDF ----------
    /**
     * Everything that's drawn (states, arrows, numbers, effect arrows and their labels,
     * system names), in canvas units, as { x, y, width, height }; null for an empty tab.
     * getBBox leaves out stroke widths, outlines and arrowheads drawn as markers, so a few
     * units are added all round to be sure nothing is cut off.
     */
    contentBounds(pad = 5) {
      const layers = [this.systemEffectLayer, this.linkLayer, this.edgeLayer, this.labelLayer, this.groupLabelLayer, this.nodeLayer];
      let box = null;
      for (const layer of layers) {
        // The layer's own box: it includes its children's transforms (states are placed with one).
        if (!layer.childElementCount) continue;
        {
          let b;
          try {
            b = layer.getBBox();
          } catch (e) {
            continue;
          }
          if (!(b.width > 0 || b.height > 0)) continue;
          if (!box) box = { minX: b.x, minY: b.y, maxX: b.x + b.width, maxY: b.y + b.height };
          else {
            box.minX = Math.min(box.minX, b.x);
            box.minY = Math.min(box.minY, b.y);
            box.maxX = Math.max(box.maxX, b.x + b.width);
            box.maxY = Math.max(box.maxY, b.y + b.height);
          }
        }
      }
      if (!box) return null;
      return { x: box.minX - pad, y: box.minY - pad, width: box.maxX - box.minX + 2 * pad, height: box.maxY - box.minY + 2 * pad };
    }

    /**
     * Get ready to print: close any box, draw at 100% (so names and effect arrows have their
     * normal size, whatever the zoom), hide the selection, and point the viewBox at exactly
     * the drawing, so the page's print style decides how big it comes out. Returns the
     * drawing's bounds, or null if the tab is empty. endPrint puts everything back.
     */
    beginPrint() {
      this.finishEditor();
      if (this.connect) this.cancelConnect();
      if (this.effectEditor) this.closeEffectEditor();
      this.printSaved = { ...this.viewport };
      this.viewport = { ...this.viewport, zoom: 1 };
      this.printing = true;
      this.render();
      this.showSelection();
      const b = this.contentBounds();
      if (!b) {
        this.endPrint();
        return null;
      }
      this.svg.setAttribute("viewBox", `${b.x} ${b.y} ${b.width} ${b.height}`);
      this.svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
      this.svg.classList.add("printing");
      return b;
    }

    /**
     * The drawing as a standalone SVG file (a string) on a page of `w` × `h` inches, scaled
     * to fit inside `margin` inches all round, like the PDF. Call between beginPrint and
     * endPrint. Every style the page's CSS gives an element is written onto it, so the file
     * looks the same anywhere (browsers, Inkscape, Illustrator) and needs nothing else.
     * Text stays text. Invisible click targets, tooltips and editing aids are left out.
     */
    toSvgFile({ w, h, margin }) {
      const b = this.contentBounds();
      if (!b) return null;
      const PX = 96; // SVG user units per inch
      const k = Math.min(((w - 2 * margin) * PX) / b.width, ((h - 2 * margin) * PX) / b.height);
      const dx = (w * PX - b.width * k) / 2 - b.x * k;
      const dy = (h * PX - b.height * k) / 2 - b.y * k;
      const clone = this.svg.cloneNode(true);
      // Copy the computed styles, walking the original and the clone together.
      const src = [this.svg, ...this.svg.querySelectorAll("*")];
      const dst = [clone, ...clone.querySelectorAll("*")];
      const SHAPE = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity"];
      const TEXT = [...SHAPE, "paint-order", "font-family", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "text-decoration"];
      const FONTS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
      const drop = [];
      const halos = []; // [text, style for its halo copy]
      src.forEach((el0, i) => {
        const el1 = dst[i];
        const tag = el0.tagName.toLowerCase();
        const cs = getComputedStyle(el0);
        const cls = el0.classList;
        if (
          tag === "title" ||
          cs.display === "none" ||
          cls.contains("hit") ||
          cls.contains("world") ||
          cls.contains("rubber") ||
          cls.contains("select-box") ||
          (tag === "marker" && el0.id !== "link-head")
        ) {
          if (el1 !== clone) drop.push(el1);
          return;
        }
        if (el1 === clone || tag === "defs" || tag === "marker") return;
        const props = tag === "text" || tag === "tspan" ? TEXT : tag === "g" ? ["opacity"] : SHAPE;
        const style = [];
        for (const prop of props) {
          let v = cs.getPropertyValue(prop);
          if (!v || v === "normal" || v === "auto") continue;
          if (prop === "opacity" && v === "1") continue;
          if (prop === "text-decoration") v = cs.textDecorationLine;
          if (prop === "text-decoration" && v === "none") continue;
          if (prop === "font-family") v = FONTS;
          style.push(`${prop}: ${v}`);
        }
        for (const a of [...el1.attributes]) if (a.name === "class" || a.name === "style" || a.name === "tabindex" || a.name.startsWith("data-")) el1.removeAttribute(a.name);
        // Text with a light outline drawn under it (paint-order: stroke) keeps numbers readable
        // over lines. Not every program knows paint-order, so draw that outline as a separate
        // copy of the text underneath, and the text itself without an outline.
        const halo = (tag === "text" || tag === "tspan") && cs.stroke !== "none" && /^stroke/.test(cs.paintOrder || "");
        if (halo) {
          const keep = style.filter((x) => !/^(paint-order|fill|stroke):/.test(x));
          halos.push([el1, [...keep, `fill: ${cs.stroke}`, `stroke: ${cs.stroke}`, "stroke-linejoin: round"].join("; ")]);
          el1.setAttribute("style", [...style.filter((x) => !/^(paint-order|stroke|stroke-width|stroke-linejoin|stroke-opacity):/.test(x)), "stroke: none"].join("; "));
        } else if (style.length) el1.setAttribute("style", style.join("; "));
      });
      drop.forEach((n) => n.remove());
      for (const [text, style] of halos) {
        const under = text.cloneNode(true);
        under.setAttribute("style", style);
        under.setAttribute("aria-hidden", "true");
        text.parentNode.insertBefore(under, text);
      }
      // The marker's arrowhead (a path in <defs>): give it its colour too.
      const head = this.svg.querySelector("#link-head path, #link-head polygon");
      const headCopy = clone.querySelector("#link-head path, #link-head polygon");
      if (head && headCopy) {
        const cs = getComputedStyle(head);
        headCopy.removeAttribute("class");
        headCopy.setAttribute("style", `fill: ${cs.fill}; stroke: ${cs.stroke}`);
      }
      // Everything goes in one group that places the drawing on the page.
      const NS = "http://www.w3.org/2000/svg";
      const root = document.createElementNS(NS, "svg");
      root.setAttribute("xmlns", NS);
      root.setAttribute("width", `${+w.toFixed(4)}in`);
      root.setAttribute("height", `${+h.toFixed(4)}in`);
      root.setAttribute("viewBox", `0 0 ${+(w * PX).toFixed(3)} ${+(h * PX).toFixed(3)}`);
      const group = document.createElementNS(NS, "g");
      group.setAttribute("transform", `translate(${+dx.toFixed(3)} ${+dy.toFixed(3)}) scale(${+k.toFixed(6)})`);
      root.appendChild(group);
      for (const child of [...clone.childNodes]) (child.tagName && child.tagName.toLowerCase() === "defs" ? root : group).appendChild(child);
      // Empty groups (layers with nothing in them) only add noise.
      for (const g of [...root.querySelectorAll("g")].reverse()) if (!g.childNodes.length) g.remove();
      return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(root) + "\n";
    }

    endPrint() {
      if (!this.printing) return;
      this.printing = false;
      this.svg.classList.remove("printing");
      this.svg.removeAttribute("preserveAspectRatio");
      this.viewport = this.printSaved || this.viewport;
      this.applyViewport();
      this.showSelection();
    }

    onWheel(e) {
      e.preventDefault(); // don't scroll the page
      // Trackpads send small steps, mouse wheels big ones; the zoom follows how far it scrolled.
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const factor = Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.0015);
      this.zoomBy(factor, this.toSvgPoint(e));
    }

    startPan(e) {
      if (e.button !== 1) return;
      e.preventDefault();
      const start = { x: e.clientX, y: e.clientY, view: this.getViewport() };
      const scale = this.svg.getScreenCTM().a; // screen pixels per canvas unit
      this.svg.setPointerCapture(e.pointerId);
      this.svg.classList.add("panning");
      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        this.setViewport({ x: start.view.x - (ev.clientX - start.x) / scale, y: start.view.y - (ev.clientY - start.y) / scale, zoom: start.view.zoom }, true);
      };
      const end = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        this.svg.removeEventListener("pointermove", move);
        this.svg.removeEventListener("pointerup", end);
        this.svg.removeEventListener("pointercancel", end);
        this.svg.classList.remove("panning");
        if (this.onViewChange) this.onViewChange(this.getViewport());
      };
      this.svg.addEventListener("pointermove", move);
      this.svg.addEventListener("pointerup", end);
      this.svg.addEventListener("pointercancel", end);
    }

    // ---------- dragging (pointer events: works for mouse, pen and touch) ----------
    toSvgPoint(evt) {
      const pt = this.svg.createSVGPoint();
      pt.x = evt.clientX;
      pt.y = evt.clientY;
      return pt.matrixTransform(this.svg.getScreenCTM().inverse());
    }

    startDrag(evt, index) {
      if (evt.button !== undefined && evt.button !== 0) return;
      evt.preventDefault();
      const g = this.nodeEls[index];
      const p = this.toSvgPoint(evt);
      const startClient = { x: evt.clientX, y: evt.clientY };
      const additive = evt.shiftKey || evt.ctrlKey || evt.metaKey;
      // Pressing a state that isn't selected selects it (alone, unless Shift/Ctrl is held).
      // Pressing one that is already selected keeps the selection, so the whole selection drags.
      const wasSelected = this.selected.has(index);
      if (!wasSelected) this.setSelection(additive ? [...this.selected, index] : [index]);
      const held = [...this.selected];
      this.drag = {
        index, held, pointerId: evt.pointerId, moved: false,
        grab: p, // pointer position at the press, in canvas units
        from: held.map((i) => ({ ...this.positions[i] })), // where each held state started
      };
      // Bring to front first: moving an element in the DOM releases pointer capture.
      if (g !== this.nodeLayer.lastChild) this.nodeLayer.appendChild(g);
      g.setPointerCapture(evt.pointerId);

      const move = (e) => {
        if (!this.drag || e.pointerId !== this.drag.pointerId) return;
        // Small jitters still count as a click; only start dragging after a few pixels.
        if (!this.drag.moved && Math.hypot(e.clientX - startClient.x, e.clientY - startClient.y) < CLICK_SLOP) return;
        if (!this.drag.moved) {
          this.drag.moved = true;
          held.forEach((i) => this.nodeEls[i].classList.add("dragging"));
          this.finishEditor();
        }
        const q = this.toSvgPoint(e);
        const r = this.radius;
        // Every held state moves by the same amount, limited so none leaves the canvas.
        let dx = q.x - this.drag.grab.x;
        let dy = q.y - this.drag.grab.y;
        const b = this.bounds;
        for (const f of this.drag.from) {
          dx = Math.min(b.maxX - r - f.x, Math.max(b.minX + r - f.x, dx));
          dy = Math.min(b.maxY - r - f.y, Math.max(b.minY + r - f.y, dy));
        }
        held.forEach((i, k) => (this.positions[i] = { x: this.drag.from[k].x + dx, y: this.drag.from[k].y + dy }));
        // Resolve overlaps right away (a zero-length physics step) so a fast drag never
        // shows the dragged states on top of another, even for one frame.
        this.positions = M.pushStep(this.positions, this.homes, held, r, 0, this.bounds);
        this.render();
        this.startPhysics();
      };
      const end = (e) => {
        if (!this.drag || e.pointerId !== this.drag.pointerId) return;
        const wasClick = !this.drag.moved && e.type === "pointerup";
        if (this.drag.moved) {
          // The dropped states stay where they were let go. Neighbours that can't get back home
          // (because they, or another displaced state, now sit there) settle a little further out.
          this.homes = M.settleHomes(this.positions, this.homes, held, this.radius, this.bounds);
        }
        this.drag = null;
        this.startPhysics(); // let pushed neighbours ease back home
        held.forEach((i) => this.nodeEls[i] && this.nodeEls[i].classList.remove("dragging"));
        g.removeEventListener("pointermove", move);
        g.removeEventListener("pointerup", end);
        g.removeEventListener("pointercancel", end);
        if (wasClick) {
          if (additive) {
            // Shift/Ctrl-click toggles a state in or out of the selection, without the edit box.
            if (wasSelected) this.setSelection([...this.selected].filter((i) => i !== index));
          } else {
            this.setSelection([index]);
            this.openNodeEditor(index);
          }
        }
      };
      g.addEventListener("pointermove", move);
      g.addEventListener("pointerup", end);
      g.addEventListener("pointercancel", end);
    }

    // ---------- selection ----------
    /** Select exactly these state indices (shown with a blue dashed outline). */
    setSelection(indices) {
      const next = new Set(indices.filter((i) => i >= 0 && i < (this.chain ? this.chain.states.length : 0)));
      const same = next.size === this.selected.size && [...next].every((i) => this.selected.has(i));
      this.selected = next;
      this.showSelection();
      if (!same && this.onSelectionChange) this.onSelectionChange(this.getSelection());
    }

    clearSelection() {
      this.setSelection([]);
    }

    /** Selected state names, in chain order. */
    getSelection() {
      return this.chain ? this.chain.states.filter((_, i) => this.selected.has(i)) : [];
    }

    /** Select states by name (names that don't exist are ignored). */
    selectNames(names) {
      const set = new Set(names);
      this.setSelection(this.chain.states.map((s, i) => (set.has(s) ? i : -1)).filter((i) => i >= 0));
    }

    /** Systems whose every state is selected (their names get a selected look). */
    selectedSystems() {
      if (!this.model || !this.model.grouped) return [];
      return this.model.groups.map((g, gi) => gi).filter((gi) => {
        const g = this.model.groups[gi];
        return g.name && g.states.length && g.states.every((i) => this.selected.has(i));
      });
    }

    showSelection() {
      const sel = this.printing ? new Set() : this.selected; // a PDF shows no selection
      (this.nodeEls || []).forEach((g, i) => g.classList.toggle("selected", sel.has(i)));
      const whole = new Set(this.printing ? [] : this.selectedSystems());
      this.groupLabelLayer.querySelectorAll("text[data-group]").forEach((t) => t.classList.toggle("selected", whole.has(Number(t.dataset.group))));
    }

    // ---------- pushing neighbours ("hitbox") ----------
    /** Run the push/spring-back simulation until everything is at rest and nothing is being dragged. */
    startPhysics() {
      if (this.anim !== null) return;
      let last = performance.now();
      let frames = 0;
      const tick = (now) => {
        // Cap the step if the tab was in the background; never negative (rAF time can lag performance.now()).
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = Math.max(last, now);
        frames++;
        const holding = !!(this.drag && this.drag.moved);
        const dragged = holding ? this.drag.held : -1;
        const prev = this.positions;
        this.positions = M.pushStep(prev, this.homes, dragged, this.radius, dt, this.bounds);
        const moved = Math.max(0, ...this.positions.map((p, i) => Math.hypot(p.x - prev[i].x, p.y - prev[i].y)));
        // Stop once nothing is being dragged and nothing is visibly moving any more.
        if (!holding && (M.atRest(this.positions, this.homes) || (frames > 2 && dt > 0 && moved < 0.01))) {
          // Snap the last fraction of a pixel onto home.
          this.positions = this.positions.map((p, i) => (Math.hypot(p.x - this.homes[i].x, p.y - this.homes[i].y) < 0.5 ? { ...this.homes[i] } : p));
          this.anim = null;
          this.layoutChanged();
        } else {
          this.anim = requestAnimationFrame(tick);
        }
        this.render();
      };
      this.anim = requestAnimationFrame(tick);
    }

    // ---------- click-to-edit box ----------
    createEditor() {
      // The box is ordinary HTML laid over the SVG, so it needs a positioned parent.
      const host = this.svg.parentElement;
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      const box = document.createElement("form");
      box.className = "markov-editor";
      box.hidden = true;
      box.innerHTML = '<label></label><input autocomplete="off" spellcheck="false"><div class="hint"></div>' +
        '<div class="actions"><button type="button" class="add-connection">+ Add connection</button>' +
        '<button type="button" class="remove-connection">Remove connection</button>' +
        '<button type="button" class="remove-state">Remove state</button>' +
        '<button type="button" class="remove-system">Remove system</button></div>';
      host.appendChild(box);
      this.editor = {
        box, label: box.querySelector("label"), input: box.querySelector("input"), hint: box.querySelector(".hint"),
        actions: box.querySelector(".actions"), commit: null, nodeIndex: -1, edge: null,
        addBtn: box.querySelector(".add-connection"), removeBtn: box.querySelector(".remove-connection"),
        removeStateBtn: box.querySelector(".remove-state"), confirmRemove: false,
        removeSystemBtn: box.querySelector(".remove-system"), group: -1,
        mode: "", // "system-new": naming a box selection (Enter makes it; anything else cancels)
        onClose: null,
      };
      const removeSystemBtn = this.editor.removeSystemBtn;
      removeSystemBtn.addEventListener("pointerdown", (e) => e.preventDefault());
      removeSystemBtn.addEventListener("click", () => {
        const gi = this.editor.group;
        if (gi < 0) return;
        if (!this.editor.confirmRemove) {
          const grp = this.model.groups[gi];
          const named = this.model.groups.filter((g) => !g.implicit).length;
          const into = this.model.links.filter((l) => l.group === gi).length;
          this.editor.confirmRemove = true;
          removeSystemBtn.textContent = named === 1
            ? "Click again: back to a plain chain (its states stay)"
            : `Click again: remove the name; its ${grp.states.length} state${grp.states.length === 1 ? "" : "s"} stay${into ? `, ${into} effect${into === 1 ? "" : "s"} on it go` : ""}`;
          removeSystemBtn.classList.add("confirm");
          return;
        }
        this.editor.commit = null;
        this.closeEditor();
        this.removeSystemAt(gi);
      });
      const addBtn = this.editor.addBtn;
      const removeBtn = this.editor.removeBtn;
      // Keep focus in the text box when a button is pressed, so its blur doesn't close the box first.
      addBtn.addEventListener("pointerdown", (e) => e.preventDefault());
      removeBtn.addEventListener("pointerdown", (e) => e.preventDefault());
      const removeStateBtn = this.editor.removeStateBtn;
      removeStateBtn.addEventListener("pointerdown", (e) => e.preventDefault());
      // Two clicks: the first says exactly what will go, the second does it.
      removeStateBtn.addEventListener("click", () => {
        const i = this.editor.nodeIndex;
        if (i < 0) return;
        if (!this.editor.confirmRemove) {
          const arrows = this.chain.matrix[i].filter((p) => p > 0).length +
            this.chain.matrix.filter((row, r) => r !== i && row[i] > 0).length;
          this.editor.confirmRemove = true;
          removeStateBtn.textContent = `Click again to remove it and its ${arrows} arrow${arrows === 1 ? "" : "s"}`;
          removeStateBtn.classList.add("confirm");
          return;
        }
        this.editor.commit = null; // drop any rename typed in the box
        this.closeEditor();
        this.removeStateAt(i);
      });
      removeBtn.addEventListener("click", () => {
        const edge = this.editor.edge;
        if (!edge) return;
        const { matrix, removed, reason } = M.removeTransition(this.chain.matrix, edge.from, edge.to);
        if (!removed) {
          this.editor.hint.textContent = reason;
          box.classList.add("error");
          return;
        }
        this.editor.commit = null; // the typed probability no longer applies
        this.closeEditor();
        this.chain.matrix = matrix;
        this.render();
        this.changed();
      });
      addBtn.addEventListener("click", () => {
        const from = this.editor.nodeIndex;
        if (from < 0) return;
        this.finishEditor(); // keep any rename typed so far
        this.startConnect(from);
      });

      box.addEventListener("submit", (e) => {
        e.preventDefault();
        const error = this.commitEditor();
        if (error) {
          this.editor.hint.textContent = error;
          box.classList.add("error");
        } else this.closeEditor();
      });
      box.addEventListener("keydown", (e) => {
        if (e.key === "Escape") this.closeEditor(); // the only way to throw an edit away
      });
      // Clicking anywhere else saves the edit (or drops it if it isn't valid) and closes the box.
      document.addEventListener("pointerdown", (e) => {
        if (!box.hidden && !box.contains(e.target)) this.finishEditor();
      }, true);
      // Leaving the box any other way (switching tabs or windows, Tab key) saves it too.
      this.editor.input.addEventListener("blur", (e) => {
        if (!box.hidden && !box.contains(e.relatedTarget)) this.finishEditor();
      });
      window.addEventListener("resize", () => this.finishEditor());
    }

    /** Apply what is typed in the box. Returns an error message, or "" on success. */
    commitEditor() {
      const { commit, input } = this.editor;
      if (!commit) return "";
      if (input.value === this.editor.original && this.editor.mode !== "system-new") return ""; // nothing changed
      return commit(input.value);
    }

    /** Save if valid, otherwise discard; then close. */
    finishEditor() {
      if (!this.editor || this.editor.box.hidden) return;
      // Making a system can cut arrows, so it only happens on Enter; leaving the box cancels it.
      if (this.editor.mode !== "system-new") this.commitEditor();
      this.closeEditor();
    }

    closeEditor() {
      if (!this.editor || this.editor.box.hidden) return;
      this.editor.commit = null;
      this.editor.box.hidden = true;
      // A hidden box must not keep the keyboard, or the next Esc/shortcut would go to it.
      if (this.editor.box.contains(document.activeElement)) document.activeElement.blur();
      const done = this.editor.onClose;
      this.editor.onClose = null;
      this.editor.mode = "";
      if (done) done();
    }

    /** Show the edit box next to SVG point `at` (offset to the right, kept inside the view). */
    showEditor(at, offset, labelText, value, hint, commit, nodeIndex = -1, edge = null, opts = {}) {
      const { box, label, input } = this.editor;
      this.closeEditor(); // runs the previous box's clean-up, if any
      this.editor.mode = opts.mode || "";
      this.editor.onClose = opts.onClose || null;
      this.editor.group = opts.group ?? -1;
      const sysBtn = this.editor.removeSystemBtn;
      sysBtn.hidden = this.editor.group < 0;
      sysBtn.textContent = "Remove system";
      sysBtn.classList.remove("confirm");
      sysBtn.disabled = false;
      this.editor.nodeIndex = nodeIndex;
      this.editor.edge = edge;
      // States get "Add connection"; arrows get "Remove connection".
      this.editor.addBtn.hidden = nodeIndex < 0;
      this.editor.removeBtn.hidden = !edge;
      const rs = this.editor.removeStateBtn;
      rs.hidden = nodeIndex < 0;
      this.editor.confirmRemove = false;
      rs.textContent = "Remove state";
      rs.classList.remove("confirm");
      if (nodeIndex >= 0) {
        const why = this.cantRemoveReason(nodeIndex);
        rs.disabled = !!why;
        rs.title = why;
      }
      if (edge) {
        const only = !this.chain.matrix[edge.from].some((v, k) => k !== edge.to && v > 0);
        this.editor.removeBtn.disabled = only;
        this.editor.removeBtn.title = only ? "This is the only arrow leaving this state, so it can't be removed. Add another connection first." : "";
        if (only) hint = `This is the only arrow leaving "${this.chain.states[edge.from]}", so it can't be removed. Add another connection first.`;
      }
      this.editor.actions.hidden = nodeIndex < 0 && !edge && this.editor.group < 0;
      label.textContent = labelText;
      input.value = value;
      this.editor.original = value;
      this.editor.hint.textContent = hint;
      box.classList.remove("error");
      this.editor.commit = commit;
      box.hidden = false;

      this.editor.at = { ...at };
      this.editor.offset = offset;
      this.placeEditor();
      input.focus();
      input.select();
    }

    /** Put the open box beside its state, arrow or selection (again after zooming or panning). */
    placeEditor() {
      const { box, at, offset } = this.editor;
      const host = this.svg.parentElement.getBoundingClientRect();
      const ctm = this.svg.getScreenCTM();
      const pt = this.svg.createSVGPoint();
      pt.x = at.x;
      pt.y = at.y;
      const screen = pt.matrixTransform(ctm);
      const scale = ctm.a; // SVG units -> screen pixels
      let left = screen.x - host.left + offset * scale + 8;
      let top = screen.y - host.top - box.offsetHeight / 2;
      // Flip to the left side if it would run off the right edge; clamp vertically.
      if (left + box.offsetWidth > host.width - 4) left = screen.x - host.left - offset * scale - 8 - box.offsetWidth;
      left = Math.max(4, left);
      top = Math.min(Math.max(4, top), host.height - box.offsetHeight - 4);
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
    }

    // ---------- systems: drag a box on empty canvas, then name it ----------
    startBox(e) {
      if (e.button !== 0 || this.connect || this.drag || !this.chain || !this.chain.states.length) return;
      if (e.target.closest(".node, .edge, .edge-labels text, .group-labels text")) return;
      const start = this.toSvgPoint(e);
      this.boxing = { start, client: { x: e.clientX, y: e.clientY }, pointerId: e.pointerId, moved: false, caught: [], additive: e.shiftKey || e.ctrlKey || e.metaKey };
      this.svg.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const b = this.boxing;
        if (!b || ev.pointerId !== b.pointerId) return;
        if (!b.moved && Math.hypot(ev.clientX - b.client.x, ev.clientY - b.client.y) < CLICK_SLOP) return;
        b.moved = true;
        const q = this.toSvgPoint(ev);
        b.rect = { x1: Math.min(start.x, q.x), y1: Math.min(start.y, q.y), x2: Math.max(start.x, q.x), y2: Math.max(start.y, q.y) };
        const box = this.selectBox;
        box.setAttribute("x", b.rect.x1);
        box.setAttribute("y", b.rect.y1);
        box.setAttribute("width", b.rect.x2 - b.rect.x1);
        box.setAttribute("height", b.rect.y2 - b.rect.y1);
        box.style.display = "";
        // A state is caught when its centre is inside the box.
        b.caught = [];
        this.positions.forEach((p, i) => {
          const inside = p.x >= b.rect.x1 && p.x <= b.rect.x2 && p.y >= b.rect.y1 && p.y <= b.rect.y2;
          if (inside) b.caught.push(i);
          this.nodeEls[i].classList.toggle("boxed", inside);
        });
      };
      const end = (ev) => {
        const b = this.boxing;
        if (!b || ev.pointerId !== b.pointerId) return;
        this.svg.removeEventListener("pointermove", move);
        this.svg.removeEventListener("pointerup", end);
        this.svg.removeEventListener("pointercancel", end);
        this.boxing = null;
        this.selectBox.style.display = "none";
        this.clearBoxed();
        if (ev.type !== "pointerup") return;
        if (!b.moved) {
          if (!b.additive) this.clearSelection(); // a plain click on empty canvas deselects
          return;
        }
        if (!b.caught.length) return;
        const caught = b.additive ? [...new Set([...this.selected, ...b.caught])] : b.caught;
        this.setSelection(caught);
        // A box around exactly one whole system just selects it; anything else can be named as a new system.
        const whole = this.selectedSystems();
        const exact = whole.length === 1 && this.model.groups[whole[0]].states.length === caught.length;
        if (!exact) this.openSystemNamer(caught, b.rect);
      };
      this.svg.addEventListener("pointermove", move);
      this.svg.addEventListener("pointerup", end);
      this.svg.addEventListener("pointercancel", end);
    }

    clearBoxed() {
      (this.nodeEls || []).forEach((g) => g.classList.remove("boxed"));
    }

    /** The name box for a new system made of the states at `indices` (caught by the box `rect`). */
    openSystemNamer(indices, rect) {
      // Lowest level first: states lower on screen are lower levels (as in the examples).
      const order = [...indices].sort((a, b) => this.positions[b].y - this.positions[a].y || this.positions[a].x - this.positions[b].x);
      const names = order.map((i) => this.chain.states[i]);
      const chain = this.getChain();
      const taken = (chain.groups || []).map((g) => g.name);
      let k = 1;
      while (taken.includes(`System ${k}`)) k++;
      const suggestion = `System ${k}`;
      const preview = M.makeSystem(chain, names, suggestion);
      const parts = [`${names.length} state${names.length === 1 ? "" : "s"}, lowest level first: ${names.join(", ")}.`];
      if (!preview.error) {
        const cut = preview.removedArrows.length;
        if (cut) parts.push(`${cut} arrow${cut === 1 ? "" : "s"} to or from states outside it will be removed (systems affect each other through links, not arrows).`);
        if (preview.removedLinks.length) parts.push(`${preview.removedLinks.length} link${preview.removedLinks.length === 1 ? "" : "s"} will be removed.`);
        if (preview.emptied.length) parts.push(`${preview.emptied.join(", ")} will be used up and disappear.`);
      }
      parts.push("Enter to make it, Esc or click away to cancel.");
      this.showEditor({ x: rect.x2, y: (rect.y1 + rect.y2) / 2 }, 0, "Name this system", suggestion, parts.join(" "), (text) => {
        const res = M.makeSystem(this.getChain(), names, text);
        if (res.error) return res.error;
        this.rebuild(res.chain); // new systems: the simulation starts again at turn 0
        this.lastSystem = res;
        return "";
      }, -1, null, { mode: "system-new", onClose: () => this.clearBoxed() });
    }

    /** Rename or remove system gi (opened by clicking its name). */
    openSystemEditor(gi) {
      const grp = this.model.groups[gi];
      const label = this.groupLabelLayer.querySelector(`text[data-group="${gi}"]`);
      const b = label.getBBox();
      this.showEditor({ x: b.x + b.width, y: b.y + b.height / 2 }, 0, "System name", grp.name, "Enter or click away to save, Esc to cancel", (text) => {
        const res = M.renameSystem(this.getChain(), grp.name, text);
        if (res.error) return res.error;
        this.rebuild(res.chain, this.getPlay());
        return "";
      }, -1, null, { group: gi });
    }

    removeSystemAt(gi) {
      const res = M.removeSystem(this.getChain(), this.model.groups[gi].name);
      if (res.error) return res;
      this.rebuild(res.chain);
      return res;
    }

    // ---------- adding and removing states ----------
    /** Why state i can't be removed ("" if it can). */
    cantRemoveReason(i) {
      if (this.chain.states.length === 1) return "A chain needs at least one state.";
      if (this.model.grouped) {
        const g = this.model.groups[this.model.groupOf[i]];
        if (!g.implicit && g.states.length === 1) return `This is the only state left in ${g.name}. Remove the system first (click its name).`;
      }
      return "";
    }

    /**
     * Rebuild from new chain JSON after adding or removing a state, keeping
     * everyone's position and home, and the simulation's turn and current states.
     */
    rebuild(json, play) {
      const layout = this.getLayout();
      this.setChain(json, layout, play);
      this.changed();
      this.playChanged();
    }

    /**
     * Show an edited chain (from the Edit menu: paste, delete, undo...), keeping every
     * state's place and the simulation where possible. `positions` places new states by
     * name; `select` (names) becomes the selection.
     */
    applyEdit(json, positions = {}, select) {
      const layout = this.getLayout();
      for (const [name, p] of Object.entries(positions)) {
        const q = this.clamp(p);
        layout.positions[name] = { ...q };
        layout.homes[name] = { ...q };
      }
      this.setChain(json, layout, this.getPlay());
      if (select) this.selectNames(select);
      this.changed();
      this.layoutChanged();
      this.playChanged();
    }

    /** Every state's resting place by name (homes, not mid-push positions), for undo history. */
    getRestingLayout() {
      const homes = {};
      this.chain.states.forEach((s, i) => (homes[s] = { x: this.homes[i].x, y: this.homes[i].y }));
      return { positions: homes, homes: JSON.parse(JSON.stringify(homes)) };
    }

    removeStateAt(i) {
      const name = this.chain.states[i];
      const res = M.removeState(this.getChain(), name);
      if (res.error) return res;
      // If it was a current (bold) state, the same state that replaces it as a start takes over.
      const play = this.getPlay();
      play.current = play.current.map((s) => (s === name ? res.replacement : s));
      this.rebuild(res.chain, play);
      return res;
    }

    /** Add a state (to `group` when the chain has groups), in a free spot, and open its name box. */
    addStateTo(group, at) {
      const res = M.addState(this.getChain(), group);
      if (res.error) return res;
      let near = { x: this.width / 2, y: this.height / 2 };
      if (at) {
        near = { x: at.x, y: at.y }; // e.g. where you right-clicked
      } else if (this.model.grouped) {
        // Next to its system (or next to the other states outside every system).
        const gi = this.model.groups.findIndex((g) => (group ? g.name === group : g.implicit));
        if (gi >= 0) {
          const c = this.groupCentroids()[gi];
          near = { x: c.x + 4 * this.radius, y: c.y }; // just to the right of its group
        }
      }
      // At a clicked point: right there unless it would overlap the push zone of another
      // state, then the nearest clear spot. Otherwise leave room for loops and labels.
      const spot = M.freeSpot(this.positions, near, this.radius, this.bounds, at ? 2.5 * this.radius : 4 * this.radius);
      this.rebuild(res.chain, this.getPlay());
      const i = this.chain.states.indexOf(res.name);
      this.positions[i] = { ...spot };
      this.homes[i] = { ...spot };
      this.render();
      this.layoutChanged();
      this.setSelection([i]);
      this.openNodeEditor(i);
      this.editor.hint.textContent = "New state: type a name. It only points to itself until you add connections.";
      return res;
    }

    openNodeEditor(i) {
      this.showEditor(this.positions[i], this.radius, "State name", this.chain.states[i], "Enter or click away to save, Esc to cancel", (text) => {
        const error = M.checkStateName(this.chain.states, i, text);
        if (error) return error;
        const name = text.trim();
        this.chain.states[i] = name;
        const g = this.nodeEls[i];
        g.setAttribute("data-state", name);
        g.querySelector("text").textContent = this.shortName(i);
        g.querySelector("title").textContent = name;
        this.render();
        this.changed();
        return "";
      }, i);
    }

    openEdgeEditor(from, to, at, hint = "0 to 1. Other arrows from this state rebalance to keep the total at 1.") {
      const { states, matrix } = this.chain;
      this.showEditor(at, 6, `${states[from]} → ${states[to]}`, String(matrix[from][to]), hint, (text) => {
        const p = Number(text.trim());
        if (text.trim() === "" || !Number.isFinite(p) || p < 0 || p > 1) return "Enter a number from 0 to 1.";
        if (p === 0) {
          // Same rules as the Remove button.
          const { matrix, removed, reason } = M.removeTransition(this.chain.matrix, from, to);
          if (!removed) return reason;
          this.chain.matrix = matrix;
          this.render();
          this.changed();
          return "";
        }
        this.chain.matrix = M.setTransition(this.chain.matrix, from, to, p);
        this.render();
        this.changed();
        return "";
      }, -1, { from, to });
    }

    // ---------- adding a connection ----------
    createConnectUi() {
      const host = this.svg.parentElement;
      const banner = document.createElement("div");
      banner.className = "markov-connect-banner";
      banner.hidden = true;
      host.appendChild(banner);
      this.connectBanner = banner;

      this.svg.addEventListener("pointermove", (e) => {
        if (!this.connect) return;
        this.connect.pointer = this.toSvgPoint(e);
        this.drawRubber();
      });
      // Anything other than a state cancels: empty space, an arrow, the side panel.
      document.addEventListener("pointerdown", (e) => {
        if (!this.connect) return;
        if (e.target.closest && e.target.closest(".node") && this.svg.contains(e.target)) return;
        if (this.connect.kind === "effect" && e.target.closest && e.target.closest(".group-labels text")) return;
        const inSvg = this.svg.contains(e.target);
        this.cancelConnect();
        if (inSvg) e.stopPropagation(); // don't also open an arrow's box with the same press
      }, true);
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (this.connect) this.cancelConnect();
        // Esc in an edit box only closes the box; otherwise it clears the selection.
        else if (!this.editor.box.contains(e.target) && this.editor.box.hidden) this.clearSelection();
      });
    }

    startConnect(from) {
      this.connect = { from, pointer: null };
      this.svg.classList.add("connecting");
      this.nodeEls[from].classList.add("connect-source");
      const name = this.chain.states[from];
      this.connectBanner.textContent = `Click the state "${name}" should connect to (click "${name}" itself for a loop). Esc or click empty space to cancel.`;
      this.connectBanner.hidden = false;
      this.drawRubber();
    }

    cancelConnect() {
      if (!this.connect) return;
      this.svg.classList.remove("connecting-effect");
      const src = this.connect.kind !== "effect" && this.nodeEls && this.nodeEls[this.connect.from];
      if (src) src.classList.remove("connect-source");
      this.rubber.classList.remove("effect");
      this.connect = null;
      this.svg.classList.remove("connecting");
      this.connectBanner.hidden = true;
      this.rubber.style.display = "none";
    }

    drawRubber() {
      const c = this.connect;
      if (!c || !c.pointer) {
        this.rubber.style.display = "none";
        return;
      }
      // An effect arrow starts at the middle of its system; a connection at its state.
      const a = c.kind === "effect" ? this.groupCentroids()[c.fromGroup] : this.positions[c.from];
      const d = { x: c.pointer.x - a.x, y: c.pointer.y - a.y };
      const dist = Math.hypot(d.x, d.y);
      if (dist <= this.radius + 4) {
        this.rubber.style.display = "none"; // pointer is over the source itself
        return;
      }
      const start = { x: a.x + (d.x / dist) * this.radius, y: a.y + (d.y / dist) * this.radius };
      this.rubber.setAttribute("d", `M ${start.x} ${start.y} L ${c.pointer.x} ${c.pointer.y}`);
      this.rubber.style.display = "";
    }

    // ---------- effect arrows between systems ----------
    /** Start drawing an effect arrow from system gi: the next system clicked is its target. */
    startEffectConnect(gi) {
      this.finishEditor();
      this.cancelConnect();
      this.connect = { kind: "effect", fromGroup: gi, pointer: null };
      this.svg.classList.add("connecting", "connecting-effect");
      this.rubber.classList.add("effect");
      this.connectBanner.textContent = `Click the system that ${this.model.groups[gi].name} affects (its name or one of its states). Esc or click empty space to cancel.`;
      this.connectBanner.hidden = false;
    }

    pickEffectTarget(evt, to) {
      evt.preventDefault();
      evt.stopPropagation();
      const from = this.connect.fromGroup;
      const target = this.model.groups[to];
      if (to === from || !target || target.implicit) {
        // Keep drawing; say why that one doesn't work.
        this.connectBanner.textContent = to === from
          ? `Pick a different system: ${this.model.groups[from].name} can't affect itself (its own arrows do that). Esc cancels.`
          : "Those states aren't in a system. Pick a named system, or make one first (drag a box around states). Esc cancels.";
        return;
      }
      this.cancelConnect();
      this.svg.classList.remove("connecting-effect");
      this.openEffectEditor(from, to);
    }

    /**
     * The box for how system `fromGi` affects system `toGi`: one number per level of fromGi,
     * from -1 to 1. Enter or Save keeps it (so does clicking away); Esc or Cancel drops it.
     */
    openEffectEditor(fromGi, toGi) {
      this.finishEditor();
      this.closeEffectEditor();
      const from = this.model.groups[fromGi];
      const to = this.model.groups[toGi];
      const now = M.effectsBetween(this.getChain(), from.name, to.name);
      const host = this.svg.parentElement;
      const box = document.createElement("form");
      box.className = "markov-editor markov-effects";
      const title = document.createElement("label");
      title.textContent = `Effect of ${from.name} on ${to.name}`;
      box.appendChild(title);
      const table = document.createElement("div");
      table.className = "effect-rows";
      const inputs = [];
      // Highest level first, like the diagram (High on top).
      for (const i of [...from.states].reverse()) {
        const state = this.chain.states[i];
        const row = document.createElement("label");
        row.className = "effect-row";
        const name = document.createElement("span");
        name.textContent = `When ${this.shortName(i)}`;
        const input = document.createElement("input");
        input.type = "text";
        input.inputMode = "decimal";
        input.placeholder = "0";
        input.dataset.state = state;
        input.value = now[state] !== undefined ? String(now[state]) : "";
        input.setAttribute("aria-label", `Effect on ${to.name} when ${from.name} is ${this.shortName(i)}`);
        row.append(name, input);
        table.appendChild(row);
        inputs.push(input);
      }
      box.appendChild(table);
      const hint = document.createElement("div");
      hint.className = "hint";
      hint.textContent = `Each turn, ${from.name}'s current level pushes ${to.name}: + makes ${to.name} more likely to go up a level next turn, − down (−1 to 1). Blank or 0 = no effect.`;
      box.appendChild(hint);
      const buttons = document.createElement("div");
      buttons.className = "effect-buttons";
      const save = document.createElement("button");
      save.type = "submit";
      save.textContent = "Save";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.textContent = "Cancel";
      buttons.append(save, cancel);
      box.appendChild(buttons);
      host.appendChild(box);

      const commit = () => {
        const shifts = Object.fromEntries(inputs.map((x) => [x.dataset.state, x.value]));
        const res = M.setEffects(this.getChain(), from.name, to.name, shifts);
        if (res.error) {
          hint.textContent = res.error;
          box.classList.add("error");
          return false;
        }
        this.closeEffectEditor();
        this.rebuild(res.chain, this.getPlay());
        return true;
      };
      this.effectEditor = { box, commit, from: from.name, to: to.name };
      box.addEventListener("submit", (e) => {
        e.preventDefault();
        commit();
      });
      cancel.addEventListener("click", () => this.closeEffectEditor());
      box.addEventListener("keydown", (e) => {
        e.stopPropagation(); // typing here never reaches canvas shortcuts
        if (e.key === "Escape") this.closeEffectEditor();
      });
      // Clicking anywhere else keeps the numbers if they're valid (like the other edit boxes).
      this.effectAway = (e) => {
        if (this.effectEditor && !box.contains(e.target)) {
          if (!commit()) this.closeEffectEditor();
        }
      };
      document.addEventListener("pointerdown", this.effectAway, true);

      // Beside the target system's name.
      const label = this.groupLabelLayer.querySelector(`text[data-group="${toGi}"]`);
      const b = label ? label.getBBox() : { x: this.groupCentroids()[toGi].x, y: this.groupCentroids()[toGi].y, width: 0, height: 0 };
      const ctm = this.svg.getScreenCTM();
      const pt = this.svg.createSVGPoint();
      pt.x = b.x + b.width;
      pt.y = b.y + b.height / 2;
      const scr = pt.matrixTransform(ctm);
      const hb = host.getBoundingClientRect();
      let left = scr.x - hb.left + 10;
      if (left + box.offsetWidth > hb.width - 4) left = Math.max(4, scr.x - hb.left - box.offsetWidth - b.width * ctm.a - 10);
      const top = Math.min(Math.max(4, scr.y - hb.top - 20), hb.height - box.offsetHeight - 4);
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      inputs[inputs.length - 1].focus();
      inputs[inputs.length - 1].select();
    }

    closeEffectEditor() {
      if (!this.effectEditor) return;
      document.removeEventListener("pointerdown", this.effectAway, true);
      this.effectEditor.box.remove();
      this.effectEditor = null;
    }

    pickConnectTarget(evt, to) {
      evt.preventDefault(); // no drag, and keep focus for the box that opens next
      evt.stopPropagation();
      if (this.connect.kind === "effect") {
        this.pickEffectTarget(evt, this.model.groupOf[to]);
        return;
      }
      const from = this.connect.from;
      this.cancelConnect();
      const g = this.model.groupOf[from];
      if (this.model.grouped && this.model.groupOf[to] !== g) {
        // Arrows stay inside a group; groups influence each other through links.
        this.openNodeEditor(from);
        this.editor.hint.textContent = `Arrows can only connect states within ${this.model.groups[g].name}. Groups affect each other through links instead.`;
        this.editor.box.classList.add("error");
        return;
      }
      const { matrix, added } = M.addTransition(this.chain.matrix, from, to);
      if (added) {
        this.chain.matrix = matrix;
        this.render();
        this.changed();
      }
      const hint = added
        ? `New connection at ${M.NEW_CONNECTION_P}. Type the probability you want; other arrows from this state rebalance.`
        : "This connection already exists. Change its probability here.";
      this.openEdgeEditor(from, to, this.edgeGeo(from, to).label, hint);
    }

    changed() {
      if (this.onChange) this.onChange(this.getChain());
    }

    layoutChanged() {
      if (this.onLayoutChange) this.onLayoutChange(this.getLayout());
    }
  }

  root.MarkovView = MarkovView;
})(window);
