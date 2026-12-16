# Ecology Markov Chain Game: Design Notes

Living context document for the game. Update it as ideas firm up, so it always reflects current thinking.

## Big picture

> A game prototype where a dynamic natural system is described using Markov chains. The game starts with an unbalanced ecosystem. The player's goal is to alter the probabilities (or connections) to stabilize the system. This could be done in different ways I'm still experimenting with. This could be by altering connections or probabilities.

*(From the repository description.)*

In short:

- **The world:** an ecosystem modeled as a Markov chain, where states and the transition probabilities between them describe how the system evolves.
- **The starting point:** the ecosystem begins out of balance.
- **The player's goal:** restore stability.
- **The player's tools:** change the system's *probabilities* (how likely one state leads to another), its *connections* (which transitions exist at all), or both. Which of these works best is still being explored.

## Scope right now

Focus is on the **underlying mechanics**. Narrative and GUI are set aside for now.

## Core model (current thinking)

- The Markov chain describes **population dynamics** and **resources**: food (tied to populations, e.g. prey are food for predators), space, nutrients, and whatever else turns out to be useful.
- **Player actions are cards.** A card can:
  - change the **strength** of a connection,
  - **add or remove** a connection, and/or
  - change **transition probabilities** directly.

### Proposed state model (suggestion, not decided)

- Each species or resource is a small chain of its own, e.g. `Extinct / Low / Medium / High` (resources: `Depleted / Scarce / Adequate / Abundant`).
- **Connections** are couplings between these chains: the state of one node changes the transition probabilities of another. For example, *Wolves = High* makes *Deer: Medium → Low* more likely; *Deer = High* makes *Grass: Adequate → Scarce* more likely.
- The food web (who eats whom, who needs which resource) is therefore the **connection graph**, and the numbers on it are **connection strengths**.
- This keeps each piece readable (a 4×4 matrix) while the whole ecosystem still behaves as one large Markov chain.

## Starting scenario: grass, rabbits, foxes

The first concrete model, also built into the viewer as the example **"Grass, rabbits, foxes"**.

### Time and levels

- **Discrete time:** the world changes only on turns (one turn = one season), and each arrow carries a probability. This fits a card game naturally: play cards, then step.
- **Continuous time** (the alternative) uses *rates*, and changes happen at random moments. It feels more real-time, but it's harder to read and to balance.
- **Discrete levels** (Low / Medium / High) are clearer for players than raw population counts.
- **Recommendation:** start with discrete time and discrete levels.

### The model

- A habitat with three species: **Grass, Rabbits, Foxes**. Each has its own small chain with three states, **Low / Medium / High**.
- Each turn, every species moves to a new level (or stays), chosen at random from its current state's row. All three species move **at the same time**.
- **Unbalanced start:** Grass High, **Rabbits Low, Foxes High**: too many foxes for too few rabbits, so a crash is coming.
- **Stable** means the long-run mix of levels settles into a healthy range.

Base transition rows (from → Low, Medium, High). Rabbits come from the original sketch. Grass and Foxes are first guesses, open to tuning:

| From | Grass | Rabbits | Foxes |
|---|---|---|---|
| Low | 0.40, 0.50, 0.10 | 0.50, 0.40, 0.10 | 0.60, 0.30, 0.10 |
| Medium | 0.10, 0.60, 0.30 | 0.20, 0.50, 0.30 | 0.30, 0.50, 0.20 |
| High | 0.05, 0.35, 0.60 | 0.10, 0.50, 0.40 | 0.20, 0.40, 0.40 |

Grass tends to regrow on its own. Foxes tend to decline unless they're fed.

### Links between species

Species affect each other through **links**. A link doesn't change any arrow permanently; it tilts a species' odds for one turn, based on where another species is *right now*.

| If | Then | Shift |
|---|---|---|
| Grass High | Rabbits | +0.3 |
| Grass Low | Rabbits | −0.3 |
| Foxes High | Rabbits | −0.4 |
| Foxes Low | Rabbits | +0.2 |
| Rabbits High | Foxes | +0.3 |
| Rabbits Low | Foxes | −0.4 |
| Rabbits High | Grass | −0.3 |
| Rabbits Low | Grass | +0.2 |

**How a shift works:** the active shifts on a species are added together (clamped to ±1) into `d`. The row is then blended with a copy of itself moved one level, `(1 − |d|) × row + |d| × row moved one level up (d > 0) or down (d < 0)`. The top or bottom level keeps its own share. The result always stays a valid row. Example: at the start, Rabbits Low feels Grass High (+0.3) and Foxes High (−0.4), so `d = −0.1`, and the row `0.50, 0.40, 0.10` becomes `0.54, 0.37, 0.09`.

**A turn, step by step:**
1. Read every species' current level.
2. For each species, take its current row and apply the shifts from links whose "if" state is current.
3. Roll for every species at once, using those odds.

In a quick simulation of the starting numbers (200,000 turns), the system cycles through booms and crashes rather than sitting still. That gives the player something to stabilize.

## Simplest scenario: rabbits and foxes (High or Low)

An even simpler version for learning how the pieces fit, built into the viewer as **"Rabbits and foxes (simple)"**.

- Two species, **Rabbits** and **Foxes**, each either **Low** or **High**. One turn = one season.
- **Start:** Rabbits Low, Foxes High (too many foxes).

**On its own**, each species follows its row (from → Low, High):

| From | Rabbits | Foxes |
|---|---|---|
| Low | 0.6, 0.4 | 0.7, 0.3 |
| High | 0.3, 0.7 | 0.4, 0.6 |

**Effects on each other** (links; same shift rule as the three-species model):

- **Foxes High:** rabbits more likely to go **down** (−0.5), because lots of foxes eat rabbits.
- **Foxes Low:** rabbits more likely to go **up** (+0.5), because few foxes means rabbits thrive.
- **Rabbits High:** foxes more likely to go **up** (+0.5), because there's lots of food.
- **Rabbits Low:** foxes more likely to go **down** (−0.5), because the foxes go hungry.

With only two levels, a shift of −0.5 moves half of the chance of being High over to Low (and +0.5 does the reverse). This gives the chance of each species being **High next turn**, for every combination of current states:

| Now | Rabbits High next turn | Foxes High next turn |
|---|---|---|
| Rabbits Low, Foxes Low | 70% | 15% |
| Rabbits Low, Foxes High (start) | 20% | 30% |
| Rabbits High, Foxes Low | 85% | 65% |
| Rabbits High, Foxes High | 35% | 80% |

The most likely path is a predator-prey cycle: foxes starve → rabbits recover → foxes recover → rabbits get eaten → foxes starve… In the viewer, the effects that apply this turn are drawn as dashed arrows from the current state to the species it affects, and they're also listed in plain words in the panel.

## Layers

The ecosystem is shown as **several layers of Markov chains** that the player can **toggle and cycle through**. Each layer is its own readable chain; layers influence each other through cross-layer connections. (This is the one visual idea kept in scope, since it shapes the mechanics.)

### Candidate layer sets (suggestions, not decided)

**A. By process (environment → resources → populations)**
1. *Environment:* climate regime, season, disturbance (drought, fire). Changes slowly and sets the conditions for the layers below.
2. *Resources:* nutrients, water, space, plant biomass.
3. *Populations:* animal species and their predator/prey links.

**B. By trophic level (food web stack)**
1. *Producers:* plants and the nutrients/space they need.
2. *Herbivores.*
3. *Predators.*
Energy flows up through the layers; cascades flow down.

**C. By place (habitat patches)**
Each layer is a habitat patch (forest, meadow, river) with the same species. Cross-layer links are migration corridors. Cycling layers means moving around the map.

**D. By timescale**
A *fast* layer (populations, every turn) and a *slow* layer (soil, climate, every N turns). The slow layer's state chooses which matrix the fast layer uses.

Recommended starting point: **A, run on two timescales like D** (the environment layer updates slowly, resources and populations every turn). It keeps the layer count at three and maps cleanly onto "population dynamics + resources" from the core model.

### How layers interact
- **Coupling:** a node's state in one layer shifts transition probabilities in another (e.g. *Water = Scarce* raises *Grass: Adequate → Scarce*).
- **Direction:** bottom-up links (resources limit populations) and top-down links (predators control prey, grazers deplete plants). Showing both directions on the layer view makes cascades visible.
- **Regime selection:** a higher, slower layer can swap the whole matrix of the layer below rather than nudging single probabilities.

### How cards relate to layers
- Most cards **target one layer** (cheap, local).
- **Cross-layer cards** change the couplings between layers (more expensive, bigger ripple effects).
- Toggling to a layer could **reveal information**: some layers stay hidden or noisy until surveyed (ties in with hidden states, idea 14).
- Event cards usually hit the environment layer, and the player watches the effect propagate down.

## Visualization tool (prototype)

A simple, generic Markov chain viewer lives in `viz/`. It knows nothing about the game mechanics yet; it is the base the game's layer views will build on.

- **Open it:** double-click `viz/index.html` (no install or build step). Pick an example or paste a chain as JSON: `{"states": [...], "matrix": [[...]]}`, where `matrix[i][j]` is the probability of going from state *i* to state *j*.
- **What it shows:** states are circles you can drag independently; transitions are arrows whose thickness grows with probability and that follow the states as they move. Probabilities are labelled on each arrow. Two-way transitions bend apart so they don't overlap, self-loops point away from the middle of the graph, and zero-probability transitions aren't drawn.
- **Click to edit:** clicking a state opens a small box right next to it to rename it. Clicking an arrow (or its number) opens a box next to the arrow to change its probability; the other arrows leaving that state rebalance proportionally so the row still sums to 1 (if there are none, the remainder goes to staying put). A press only counts as a click if the pointer moves less than 4 px, so dragging never opens the box. Enter, clicking elsewhere or switching away (another tab or window) all save the edit; only Esc throws it away. Invalid input shows an error on Enter and is dropped on click-away. Edits update the JSON panel.
- **Adding connections:** a state's box has a **+ Add connection** button. After you press it, a banner explains what to do and a dashed arrow follows the pointer; click the target state, or the same state for a self-loop. A new connection starts at probability 0.1, the source's other arrows scale down so the row still sums to 1, and the new arrow's box opens right away so you can type the real value. If the connection already exists, its box opens and nothing changes. Esc, clicking empty space or clicking an arrow cancels. A rename typed before pressing the button is kept.
- **Removing connections:** an arrow's box has a **Remove connection** button (typing 0 does the same). The source's remaining arrows scale up in proportion so the row still sums to 1. A state's only outgoing arrow can't be removed, since every state needs somewhere to go next: the button is greyed out and the box explains why.
- **Adding and removing states:** **+ Add state** in the panel adds a state that only points to itself (a self-loop at 1.0) until you connect it. It's placed in a free spot clear of other states, and its name box opens right away. For chains with species groups, a picker chooses the species, and the new state becomes that species' new highest level. **Remove state** is in a state's box and needs a second, confirming click that says how many arrows will go with it. Removing a state also removes every arrow into or out of it:
  - Other states that pointed to it have their remaining arrows scaled up so each row still adds up to 1. A state whose only arrow went to it now stays put (a self-loop at 1.0).
  - Links triggered by the removed state are dropped.
  - If it was a start state or the current (bold) state, the next level down in its species (or up, if it was the lowest) takes over. The turn count is kept.
  - The last state of a chain, or of a species, can't be removed; the button is greyed out and says why.
  - Changes are saved like other edits, and **Reset example** undoes them all.
- **Right-click to add:** right-clicking empty canvas (not a state, an arrow or the panel) opens a small menu: *Add state here*, or one *Add <species> state here* per species. The new state goes exactly where you clicked, or to the nearest spot outside other states' push range if that's too close, and its name box opens. The browser's own menu is suppressed only on empty canvas.
- **Tabs list (like a file explorer):** the top of the panel lists every tab in two folders, *Examples* and *Your tabs*; the open tab is highlighted. Click a tab to open it. Right-click a tab (or press the Menu key / Shift+F10) for *New tab*, *Open*, *Rename*, *Duplicate*, *Clear tab*, *Reset example* and *Delete tab*; the ones that throw work away need a second, confirming click. Double-click or F2 renames in place (Enter or clicking away saves, Esc cancels); arrow keys move through the list. Examples can't be renamed or deleted, so their items are greyed out: *Duplicate* makes your own copy ("Weather copy") instead.
- **Your own tabs:** **+ New tab** makes an empty tab ("My tab 1", …) under *Your tabs* with its name ready to type. Example names and names already used are refused. Your tabs are saved like the examples.
- **Clearing a tab:** **Clear tab** in the panel, or *Clear this tab* at the bottom of the right-click menu, removes every state, arrow, system and link from the current tab. Both need a second click to confirm. On an example, **Reset example** brings the original back; your own tabs have no Reset, since they started empty. An empty tab shows a hint on the canvas and turns off Step until a state is added.
- **Selecting:** click a state to select it (its edit box opens too), Shift- or Ctrl-click to add or take away states without the box, drag a box on empty canvas, or click a system's name to select all its states. Selected states get a thick outline, and a system whose states are all selected has its name underlined. Click empty canvas or press Esc to deselect. **Dragging any selected state moves the whole selection** by the same amount (so a selected system moves together), and the group still pushes other states out of the way. Dragging a state that isn't selected selects just it and moves it alone.
- **Systems (box select):** drag on empty canvas with the left button to draw a box; states whose centre is inside are highlighted and selected. If the box holds exactly one whole system, it's just selected. Otherwise, on release a box asks for the system's name (default "System 1") and says what will change. Enter makes it; Esc or clicking away cancels. A press that moves less than 4 px is still a click, and the box never starts on a state, an arrow or a system name, or while adding a connection. The rules:
  - Levels go lowest first by position: states lower on screen are lower levels.
  - Picked states leave whatever system they were in; a system left with no states disappears, along with links into it.
  - Arrows between the new system and other states are removed (rows rescaled; a state left with no arrows stays put), because systems affect each other only through links. The name box says how many arrows will go before you confirm.
  - States you didn't pick stay outside every system. There's no *Other* system any more: states outside every system have no name on the canvas, keep their own colours, and together step like one unnamed species (*Not in a system* in the Simulation panel).
  - Each system starts at a state that was a start before, else its lowest level, and the simulation goes back to turn 0.
  - Click a system's name to rename it (links follow) or **Remove system** (confirming click). Removing takes away only the name: its states and their arrows stay, now outside every system. Effects on the removed system go; its states' effects on other systems stay. If it was the only system, the chain becomes plain again. The code is `makeSystem`, `renameSystem` and `removeSystem` in `viz/markov.js`.
- **Canvas size:** each tab's canvas is 4× as wide and 4× as tall as the window's view (16× the area), centred on it. The examples sit in the middle, where *Reset view* (100%) shows them; a dashed border marks the edge states can't cross.
- **Effect arrows between systems:** right-click a system's name and choose *Draw effect arrow to another system*. A banner explains, and a semi-transparent dashed arrow follows the pointer; click another system's name (Esc or a click elsewhere cancels). A small box then asks for the effect on that system, one number per level of the first system, from −1 (pushes it down) to 1 (pushes it up); blank or 0 means no effect. These are the same links as in tabs 4 and 5. Once saved, a dashed arrow joins the two names; click it, or use *Edit effect on …* in the name's right-click menu, to change it. The right-click menu also has *Rename system*, *Select its states* and *Remove system*. The code is `effectsBetween` and `setEffects` in `viz/markov.js`.
- **Edit menu and shortcuts:** *Undo*, *Redo*, *Cut*, *Copy*, *Paste*, *Delete* and *Select all* work on the selected states, from the desktop app's Edit menu or the keys (Ctrl/Cmd+Z, Ctrl+Y or Ctrl+Shift+Z, Ctrl+X, C, V, Delete or Backspace, Ctrl+A). A short message at the bottom of the canvas says what happened.
  - Undo covers every change to the tab: moves, renames, probabilities, adding and removing, systems, effects, Clear and Reset. Each tab has its own history (up to 200 steps) for as long as the page is open.
  - Copy takes the selected states with the arrows among them (rows rescaled), their systems and their effects. Paste works in any tab, even after a reload. Names already in use get a number ("Rabbits 2", "Rabbits 2 Low"). Pasted states land in the middle of the view, clear of others, and are selected so you can drag them. Effects on systems that weren't copied are kept only if a system with that name is in the tab you paste into.
  - Delete removes the selected states and every arrow into or out of them (rows rescaled), and a system left empty.
  - While you type in a text box, these keys and menu items do the usual text actions there instead.
- **Save as PDF or SVG:** *File → Save As…* in the desktop app (also Ctrl/Cmd+P, which is the way in from a plain browser) opens a box: *Format* has PDF or SVG and Landscape or Portrait as round buttons, then the page size; then it asks where to save. All three choices are remembered. Sizes: US Letter (8.5 × 11 in), A5, A4, A3 (exact millimetre sizes) and 16:9 (7.5 × 13.33 in, the widescreen slide size used by PowerPoint, Keynote and Google Slides, since 16:9 isn't a paper size). Landscape or Portrait applies to any of them; the last choice is remembered. The margin is 1 inch on Letter and keeps that proportion on other sizes (1/8.5 of the short side: A5 0.69 in, 16:9 0.88 in, A4 0.97 in, A3 1.38 in). The PDF shows only the chains: states, arrows, probabilities, effect arrows and their labels, and system names, without the panel, selection or edit boxes, and always drawn as at 100% zoom whatever the current zoom. It's scaled to fit the drawing's real bounds, so the narrowest margin is that margin (the other direction gets more) and nothing is cut off. It's vector: text stays text and lines stay sharp at any size. In a plain browser the same button opens the browser's print dialog with the page already laid out; choose *Save as PDF* there. How it works: the page points the SVG's viewBox at the drawing's bounds and a print style puts it inside the page minus the margin; then Chromium's own PDF output (Electron's `printToPDF`) writes it. The desktop app only writes to the path picked in its save dialog.
  - **SVG** has the same content, page size and margin as the PDF, as one self-contained file: every style is written onto its element (no stylesheet, classes or outside links), text stays text (↑ ↓ − included), and the light outline that keeps numbers readable over lines is a separate copy of the text underneath, since not every program understands `paint-order`. Opens in browsers, Inkscape and Illustrator; the background is transparent. In a plain browser it downloads. The code is `toSvgFile` in `viz/view.js`.
- **Resizing the panel:** drag the thin bar between the canvas and the panel on the right (260 px up to 60% of the window, always leaving the canvas at least 360 px). Arrow keys on the focused bar move it 20 px (Shift: 60 px); double-click or Home puts it back to 352 px. The width is saved and comes back after closing and reopening the app; a window too small for it shows it narrower for now without forgetting your width.
- **Zoom and pan:** the mouse wheel zooms the canvas toward the pointer (20% to 400%, far enough out to see the whole canvas); holding the middle (wheel) button and moving pans it, even when the press starts on a state. The **− / + / Reset view** buttons at the top right of the canvas do the same, and show the zoom level. System names grow in canvas units when zoomed out so they stay readable on screen. When zoomed or panned, a dashed border shows the area states can be in. Zoom works through the SVG viewBox, so dragging, pushing, box select, right-click placement, connecting and the edit boxes all keep working at any zoom. Each tab remembers its own zoom and pan.
- **Starting state:** the Simulation panel has a *Starting state* picker, one per species (or one for a plain chain). **Back to start** goes there. Before the first step, changing it also moves the highlight; mid-run it doesn't. It's saved with the chain (`start` in the JSON), and **Reset example** restores the original.
- **Effect toggles:** *Show effect arrows on the diagram* turns the dashed effect arrows on or off. *Include effects that don't apply this turn* also draws the inactive ones, faded. These only change what's drawn; Step and the odds always use every link. The settings are remembered across examples and reloads.
- **Simulation (Step):** the panel on the right has **Step ▶** (advance one turn), **Back to start**, a turn counter, each species' odds for the next turn (with the links tilting them), and the list of links. The current state of each species is shown with bold text and a bold outline. Step also works on the plain examples, as a single highlighted state moving along the arrows. The turn and current states are saved with the example.
- **Effects on the diagram:** for chains with groups, every link that applies this turn is drawn as a dashed arrow from the current state that causes it to the group it affects, labelled e.g. `Rabbits ↓ −0.5`. Labels never overlap each other: each one is placed along its own arrow (middle first, then towards the ends, then a little to either side), with the effects that apply this turn getting the best spots, and keeping clear of states, probabilities and system names where it can (`placeLabels` in `viz/markov.js`). The panel lists all links in plain words, with the active ones in bold.
- **Groups and links in the JSON:** a chain can have `groups` (each a `name`, an optional `color` and its `states` from lowest to highest), `links` (`{ "if": state, "then": group, "shift": -1..1 }`) and `start` (one state per group). Arrows may only connect states in the same group, so adding a connection across species is refused with an explanation. The code is in `viz/markov.js` (`parseModel`, `shiftRow`, `groupOdds`, `stepModel`).
- **Saved automatically:** the chain, every edit and where each state sits are stored in the browser's localStorage, so they survive switching browser tabs, reloading and closing the page. Each example in the picker keeps its own saved version, so switching between examples and back restores where you left things. "Reset example" starts only the current example fresh.
- **Pushing (hitbox):** every pair of states pushes apart when they get close: within 1.5× the radius of each other's edge (centres closer than 2.5 r). Push speed follows inverse distance, `strength × (1/d − 1/range)`; the `− 1/range` makes it fade to zero at the edge of the zone so states don't jitter there. Because every state pushes, a push passes along a chain: drag 1 into 2 and 2 pushes 3. Circles never overlap (a state pinned against the edge of the view slides along it). The dragged state is never pushed; it stays under the pointer. Every other state has a home (its starting spot, or where you last dropped it) and eases back to it once nothing is pushing it. When you drop a state where others' homes were, those states can't go back, so they settle just outside the push range, a little further out than where they were pushed (`settleGap`, 0.25 r). That can displace the next state in turn. Tuning lives in `PUSH_DEFAULTS` in `viz/markov.js`.
- **Validation:** each row must sum to 1 (within 1e-6), every entry must be a number in [0, 1], the matrix must be square and match the states, and state names must be unique. Invalid input shows an error and keeps the last good diagram.
- **Tech choice:** plain SVG + vanilla JavaScript. SVG gives crisp, resolution-independent arrows, built-in hit-testing for dragging (pointer events, so mouse, pen and touch all work), and easy styling. With game-sized chains (tens of states) redrawing every edge on each drag move is cheap. If a layer ever needs hundreds of nodes, the geometry in `viz/markov.js` is renderer-independent and can be reused with Canvas or WebGL.
- **Code layout:** `viz/markov.js` (validation and edge geometry, no DOM; unit-tested), `viz/view.js` (SVG rendering and dragging), `viz/examples.js` (sample chains).
- **Tests:** `npm test` (Node 18+) runs the unit tests in `test/`.

## Mechanic ideas (brainstorm)

Grouped by the Markov chain concept each one uses. Not yet decided.

### Win and lose conditions
1. **Stationary distribution as the goal.** "Stable" means the long-run distribution sits inside a healthy band (e.g. every species is mostly in Medium). The game can show a forecast of where the system ends up if nothing changes.
2. **Absorbing states as extinction / collapse.** `Extinct` is absorbing: once there, you never leave. The lose condition is hitting one, and the core tension is lowering the probability of ever getting there.
3. **Extinction risk meter.** Show each species' absorption probability (or expected time until extinction, i.e. hitting time) as a live risk gauge.
4. **Biodiversity score from entropy.** The entropy of the stationary distribution, or how many species stay away from Extinct, works as a scoring axis beyond pass/fail.
5. **Resilience score from mixing time.** Two balanced ecosystems can differ in how fast they recover after a disturbance. A faster-converging chain scores higher.

### How cards work
6. **Probability is conserved.** Each row must sum to 1, so a card can't just add probability: it moves probability from one transition to another. This creates natural trade-offs on every card.
7. **Temporary vs. permanent cards.** Some cards change the matrix for N turns, then wear off. Others are permanent but cost more.
8. **Delayed effects.** A card takes effect after k steps (e.g. reintroducing a species takes time to establish), so players have to plan ahead.
9. **Cascades.** Because chains are coupled, changing one link ripples through the web (a trophic cascade). Cards can be cheap but have surprising knock-on effects.
10. **Card economy.** An energy/budget per turn, a hand drawn from a deck, and costs scaled by how big the change is.

### Disturbances and time
11. **Shock / event cards.** Drought, fire, invasive species or disease temporarily replace part of the transition matrix. This tests whether the system the player built is resilient, not just balanced.
12. **Seasons as a cycle of matrices.** Spring, summer, autumn and winter each have their own transition matrix. Stability is judged across a full year (the product of the four), so a fix that works in summer might fail in winter.
13. **Regime switching.** The climate itself is a hidden Markov chain (wet years / dry years) that swaps which ecosystem matrix applies.

### Information
14. **Hidden states (hidden Markov model).** The player doesn't see true populations, only noisy surveys. "Survey" cards reveal the real state, at the cost of a turn or budget.
15. **Forecast vs. reality.** The player sees the expected distribution, but the world actually advances by sampling (dice / RNG). Good play is robust to bad luck.

### Structure of the web
16. **Fragmentation.** Removing connections can split the chain into separate communicating classes (isolated pockets that can't recolonize each other). Keeping the system connected (irreducible) can be a goal or a constraint.
17. **Corridors.** The opposite: cards that add connections between habitat patches so a species can recolonize from a neighbor.

### Modes
18. **Puzzle mode.** Fixed starting matrix and target; reach stability with the fewest cards.
19. **Multiplayer stakeholders.** Each player controls different rows or nodes (farmer, conservationist, developer) with partly conflicting goals.

## Open questions

- **Deterministic or stochastic steps?** Does the game advance the whole probability distribution each turn (deterministic, puzzle-like) or sample one actual outcome (random, more like a board game with dice)? Or show the forecast but sample reality (idea 15)?

- Is the per-species state model above the right one, or should a state be the whole ecosystem's configuration?
- What does "stable" mean in game terms? (e.g. reaching a target stationary distribution, avoiding absorbing "collapse" states, staying in a healthy range for N turns)
- Probabilities vs. connections: one mechanic, both, or different levels that emphasize each?
- What limits the player? (budget, number of edits, time pressure, ripple effects)
- Which layer set (A–D above, or a mix), and how many layers?
- Format: digital prototype, tabletop, or both? Solo or multiplayer?

## Decisions log

- Focus on mechanics first; narrative and GUI are deferred. (Ben)
- The chain covers population dynamics plus resources (food, space, nutrients, ...). (Ben)
- The ecosystem is shown as a couple of different Markov chain layers that can be toggled and cycled through. (Ben)
- The player acts by playing cards that change connection strengths, add/remove connections, and/or change probabilities. (Ben)
- Simplest teaching scenario: Rabbits and Foxes, each only Low or High. (Ben)
- First scenario: Grass, Rabbits, Foxes with Low/Medium/High levels, discrete time (one turn = one season), starting with Foxes High and Rabbits Low. (Ben)
