# Markov Chain Visualizer

A small, self-contained app for building, editing and exporting **Markov chain diagrams**. Draw states and transitions, set the probabilities, group states into systems that influence each other, step through a simulation, and save the result as a clean vector PDF or SVG.

It runs in any modern browser with no install or build step, and can also run as a desktop app.

![A Markov chain diagram with three systems of Low, Medium and High states, with dashed arrows showing how each system affects the others](markov-chain-visualizer/docs/images/viewer.png)

## Contents

- [Features](#features)
- [Quick start (browser, no install)](#quick-start-browser-no-install)
- [Desktop app](#desktop-app)
- [Using the visualizer](#using-the-visualizer)
- [Chain format (JSON)](#chain-format-json)
- [Running the tests](#running-the-tests)
- [Troubleshooting](#troubleshooting)
- [Project layout](#project-layout)
- [License](#license)

## Features

**Diagrams**
- States are circles and transitions are arrows. Arrow thickness follows probability, and every arrow is labelled with its value.
- Arrows in both directions bend apart and self-loops point outward, so nothing overlaps.
- Five built-in examples: population levels, weather, a cycle, and two multi-system examples.

**Editing**
- Drag states anywhere; nearby states are pushed aside and settle back.
- Click a state to rename it, or an arrow to change its probability. The other arrows leaving that state rescale so each row always sums to 1.
- Add and remove states and transitions. A state's last outgoing arrow can't be removed, and the editor says why.
- Edit the whole chain as JSON in the side panel. Invalid input is explained and never breaks the diagram.

**Systems and effects**
- Group states into named **systems** by drawing a box around them.
- Draw **effect arrows** between systems: when one system is in a given state, it pushes another system's odds up or down (a value from −1 to +1 per state).
- Effects appear as dashed arrows with labels that never overlap.

**Simulation**
- **Step** advances one turn: each system moves at random according to its probabilities, tilted by any active effects.
- Pick a starting state for each system, see the odds for the next turn, and reset to the start at any time.

**Workflow**
- Multi-select by Shift/Ctrl-click, box select, or clicking a system's name.
- Undo and redo for every change; cut, copy, paste and delete, including between tabs.
- Multiple tabs, with rename, duplicate, clear, reset and delete.
- Zoom with the mouse wheel and pan with the middle button.
- **Export to PDF or SVG** in US Letter, A5, A4, A3 or 16:9, portrait or landscape. Output is vector with real text.
- Everything (chains, layout, zoom, simulation state and settings) is saved automatically.

## Quick start (browser, no install)

The visualizer is plain HTML and JavaScript.

1. Download the code: on GitHub click **Code → Download ZIP** and unzip it, or clone it:

   ```bash
   git clone https://github.com/BovineDesign/markov-chain-visualizer.git
   ```

2. Open `markov-chain-visualizer/viz/index.html` in your browser.

Your work is stored in that browser's local storage, so it's still there next time you open the file in the same browser. Chrome, Edge, Firefox and Safari all work.

## Desktop app

The same visualizer can run in its own window using [Electron](https://www.electronjs.org/). The desktop version adds native **File** and **Edit** menus and a save dialog for PDF and SVG export. It is sandboxed: the page can only write files where you choose to save.

Requires [Node.js](https://nodejs.org/) 22 LTS or newer. From the folder containing `package.json`:

```bash
cd markov-chain-visualizer/markov-chain-visualizer
```

```bash
npm install
```

```bash
npm start
```

The first `npm start` downloads Electron (about 100 MB), so it may take a minute.

To package it:

```bash
npm run dist:win
```

builds a Windows installer into `dist/` (not code-signed, so Windows will show a "Windows protected your PC" prompt; choose **More info → Run anyway**).

```bash
npm run dist:dir
```

builds an unpacked app for your current platform into `dist/`.

## Using the visualizer

The canvas is on the left; the panel on the right holds tabs, simulation controls and the JSON editor. **How to use** in the panel has a short summary.

| To do this | Do this |
|---|---|
| Move a state | Drag it |
| Rename a state | Click it, type a name, press Enter |
| Change a probability | Click the arrow or its label, type a value, press Enter |
| Add a transition | Click a state → **+ Add connection** → click the target state |
| Add a state | **+ Add state** in the panel, or right-click empty canvas |
| Select several states | Shift/Ctrl-click, drag a box, or click a system's name |
| Create a system | Drag a box around its states, then type a name |
| Add an effect between systems | Right-click a system's name → **Draw effect arrow to another system** |
| Run the simulation | **Step ▶** (one turn); **Back to start** resets |
| Zoom / pan | Mouse wheel / hold the middle button and drag |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` (or `Ctrl+Shift+Z`) |
| Cut / copy / paste / delete | `Ctrl+X` / `Ctrl+C` / `Ctrl+V` / `Delete` |
| Select all | `Ctrl+A` |
| Export PDF or SVG | `Ctrl+P`, or **File → Save As…** in the desktop app |
| Tab options | Right-click the tab |
| Resize the panel | Drag the divider (double-click to reset) |
| Cancel / deselect | `Esc` |

On macOS, use `Cmd` in place of `Ctrl`. In a plain browser, PDF export opens the print dialog with the page already laid out; choose **Save as PDF**.

## Chain format (JSON)

A minimal chain is a list of states and a transition matrix, where `matrix[i][j]` is the probability of moving from state *i* to state *j*. Every row must sum to 1.

```json
{
  "states": ["Sunny", "Rainy"],
  "matrix": [[0.8, 0.2],
             [0.4, 0.6]]
}
```

Three optional fields add systems, effects and starting states:

```json
{
  "states": ["A Low", "A High", "B Low", "B High"],
  "matrix": [[0.7, 0.3, 0, 0],
             [0.4, 0.6, 0, 0],
             [0, 0, 0.5, 0.5],
             [0, 0, 0.3, 0.7]],
  "groups": [
    { "name": "A", "states": ["A Low", "A High"] },
    { "name": "B", "states": ["B Low", "B High"], "color": "#c0562b" }
  ],
  "links": [
    { "if": "A High", "then": "B", "shift": 0.3 },
    { "if": "B High", "then": "A", "shift": -0.2 }
  ],
  "start": ["A Low", "B High"]
}
```

- **`groups`**: named systems, each listing its states from lowest to highest. `color` is optional.
- **`links`**: effects. When state `if` is current, the odds of group `then` are pushed up (positive `shift`) or down (negative), from −1 to 1.
- **`start`**: the starting state for each group, at most one per group. A group not listed starts at its first state.

## Running the tests

From the project folder:

```bash
npm test
```

This runs the unit tests in `test/` with Node's built-in test runner (no browser needed). They cover validation, stepping, effects, editing, copy and paste, and label placement.

## Troubleshooting

- **`node` / `npm` not found.** Install Node.js, then open a new terminal.
- **PowerShell says "running scripts is disabled".** Use Command Prompt, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
- **Electron download fails during `npm install` / `npm start`.** Retry on another network, or see Electron's [installation guide](https://www.electronjs.org/docs/latest/tutorial/installation) for mirror settings.
- **Linux: error about the "SUID sandbox".** Run `npm start -- --no-sandbox` for local use.
- **My work disappeared.** Data is saved per browser, and separately in the desktop app. Clearing a browser's site data clears it.
- **The page looks broken on GitHub.** GitHub shows the source rather than running it; open `viz/index.html` from a local copy.

## Project layout

```
markov-chain-visualizer/
  viz/               The visualizer; runs on its own in a browser
    index.html       Page, panel, menus and styles
    view.js          SVG drawing and interaction: dragging, editing, zoom, export
    markov.js        Chain logic with no drawing: validation, stepping, edits (unit-tested)
    examples.js      Built-in example chains
  desktop/           Electron shell
    main.js          Window, menus, save dialogs, PDF output
    preload.js       Minimal bridge between the page and the desktop app
  test/              Unit tests
  docs/images/       README images
```

No framework and no build step: plain JavaScript and SVG. `viz/markov.js` runs in both the browser and Node, which is how the tests load it.

## License

BSD 3-Clause. See [LICENSE](LICENSE).
