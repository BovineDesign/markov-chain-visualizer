# Ecology Chain (working title)

A game prototype about keeping an ecosystem in balance. The ecosystem is modelled as a set of **Markov chains**: each species (or resource) moves between levels such as Low, Medium and High, with a probability for every move. The game starts out of balance, and the player's goal is to stabilize it by changing those probabilities and the connections between them.

**Status:** early prototype. What exists today is an interactive **Markov chain viewer and editor**, which is the base the game will be built on. It runs in any modern web browser, or as a desktop app. The game rules themselves are still being designed; see [GAME_DESIGN.md](GAME_DESIGN.md).

![The viewer showing the grass, rabbits and foxes example: three species, each a small chain of Low, Medium and High states, with dashed arrows showing how one species affects another](docs/images/viewer.png)

## Contents

- [Features](#features)
- [Quick start: open it in a browser (no install)](#quick-start-open-it-in-a-browser-no-install)
- [Run the desktop app](#run-the-desktop-app)
- [Build a Windows installer](#build-a-windows-installer)
- [Run the tests](#run-the-tests)
- [Using the viewer](#using-the-viewer)
- [Troubleshooting](#troubleshooting)
- [Project layout](#project-layout)
- [More documentation](#more-documentation)
- [License](#license)

## Features

**Seeing a chain**
- States are circles and transitions are arrows. Thicker arrows mean more likely moves, and every arrow is labelled with its probability.
- Arrows in both directions bend apart, and self-loops point away from the middle, so nothing overlaps.
- Five built-in examples: population levels, weather, a cycle, grass/rabbits/foxes (three species), and a simple rabbits and foxes model.

**Editing**
- Drag states anywhere. Nearby states are pushed out of the way, then settle back.
- Click a state to rename it, or an arrow to change its probability. The other arrows from that state rescale, so each row always adds up to 1.
- Add and remove states and connections. A state's last way out can't be removed, and the box says why.
- Edit the chain as text (JSON) in the panel and apply it. Invalid input is explained and never breaks the diagram.

**Systems and effects**
- Group states into named **systems**, such as a species, by drawing a box around them. You can rename or remove a system at any time.
- Draw **effect arrows** between systems, such as "when foxes are High, rabbits are pushed down". You set one value per level, from −1 to +1.
- Effects show on the diagram as semi-transparent dashed arrows. Their labels never overlap, and effects that don't apply this turn can be shown faded.

**Simulation**
- **Step** runs one turn: every system moves at random using its odds, tilted by the effects of the others.
- Choose a starting state for each system, see each system's odds for the next turn, and go back to the start.

**Working with it**
- Select states by clicking, Shift/Ctrl-clicking, drawing a box or clicking a system's name. Dragging any selected state moves the whole selection.
- **Undo and redo** every change. **Cut, copy, paste and delete** states with their arrows, systems and effects, even between tabs.
- **Tabs** in a file-explorer list: new, rename, duplicate, clear, reset and delete from a right-click menu.
- **Zoom** with the mouse wheel and **pan** with the wheel button over a large canvas. System names stay readable when zoomed out.
- **Save as PDF or SVG** in US Letter, A5, A4, A3 or 16:9, landscape or portrait, fitted with a margin. Both are vector, with real text.
- The panel on the right can be resized.
- Everything is saved automatically: each tab's chain, layout, zoom and simulation, and your settings.

**Desktop app**
- Runs in its own window, with File (Save As…) and Edit (Undo, Redo, Cut, Copy, Paste, Delete, Select All) menus and a normal save dialog.
- Locked down for safety: the page can't reach your files except where you choose to save.
- Builds into a Windows installer.

## Quick start: open it in a browser (no install)

The viewer is plain HTML and JavaScript, so it needs no install and no build step.

1. Get the code. Either:
   - on GitHub, click **Code → Download ZIP** and unzip it, or
   - clone it with Git: `git clone https://github.com/BovineDesign/ecology-chain-game.git`
2. Open the `viz` folder and double-click **`index.html`**. It opens in your default browser.

That's it. Your work is saved in that browser, so it's still there next time you open the file in the same browser. Chrome, Edge, Firefox and Safari all work.

## Run the desktop app

The desktop app is the same viewer in its own window (using [Electron](https://www.electronjs.org/)). It adds a proper **File** and **Edit** menu, and a save dialog for PDF and SVG files.

### 1. Install the tools (once)

| Tool | Why | Where to get it |
|---|---|---|
| **Node.js 22 LTS** or newer (includes **npm**) | Runs the app and its tools | [nodejs.org](https://nodejs.org/). Choose the "LTS" version. |
| **Git** (optional) | Downloads the code and keeps it up to date | [git-scm.com](https://git-scm.com/). You can use **Download ZIP** instead. |

To check that they're installed, open a terminal and run:

```sh
node --version   # should print v22.x.x or higher
npm --version
git --version
```

> **Which terminal?** On Windows, use **PowerShell** or **Command Prompt**: press the Windows key, type "PowerShell" and press Enter. On macOS, use **Terminal** (in Applications → Utilities). On Linux, use your usual terminal. If you installed Node.js while a terminal was open, close it and open a new one so it can find `node` and `npm`.

### 2. Get the code

```sh
git clone https://github.com/BovineDesign/ecology-chain-game.git
cd ecology-chain-game
```

If you downloaded the ZIP instead, unzip it. Then, in the terminal, `cd` into the unzipped folder: the one that contains `package.json`.

### 3. Install the dependencies (once)

```sh
npm install
```

This downloads the tools the project uses into a `node_modules` folder inside the project. Nothing is installed anywhere else on your computer. Run it again only after you get a newer version of the code.

### 4. Start the app

```sh
npm start
```

The **first** time, this also downloads Electron itself (about 100 MB; you'll see "Downloading Electron binary..."), so it takes a minute or two. After that it starts in a few seconds.

The app opens in its own window. To stop it, close the window (or press `Ctrl+C` in the terminal).

Your tabs and settings are saved by the app and come back the next time you start it. The app and the browser version keep separate copies.

## Build a Windows installer

```sh
npm run dist:win
```

This makes an installer (`.exe`) in the `dist` folder. Run it on a Windows PC; on macOS or Linux it needs [Wine](https://www.winehq.org/).

- The installer isn't code-signed yet. When you run it, Windows shows a blue **"Windows protected your PC"** screen. Click **More info → Run anyway**. That's expected for unsigned apps; see [DESKTOP_PLAN.md](DESKTOP_PLAN.md#7-packaging-signing-and-distribution-windows) for the plan to sign it.
- `npm run dist:dir` builds the app unpacked into `dist` (no installer) for your current system. It's quicker, and useful to check that packaging works.
- Every pull request on GitHub also builds the Windows installer automatically (see `.github/workflows/desktop-build.yml`). The `.exe` is attached to the run under **Artifacts**.

## Run the tests

```sh
npm test
```

This runs the unit tests in `test/` with Node's built-in test runner. They cover the chain logic: validation, stepping, effects between systems, editing, copy and paste, and label placement. No browser is needed.

## Using the viewer

The panel on the right lists the tabs, the simulation controls and the chain as text. The big area on the left is the **canvas**.

| To do this | Do this |
|---|---|
| Move a state | Drag it. Other states are pushed out of the way. |
| Rename a state | Click it, type a name, press Enter |
| Change a probability | Click the arrow or its number, type a value, press Enter |
| Add a connection | Click a state → **+ Add connection** → click the target state |
| Add a state | **+ Add state** in the panel, or right-click empty canvas |
| Select several states | Shift- or Ctrl-click them, drag a box around them, or click a system's name |
| Make a system (e.g. a species) | Drag a box around its states, then type a name |
| Draw an effect between systems | Right-click a system's name → **Draw effect arrow to another system** |
| Run the simulation | **Step ▶** in the panel (one turn); **Back to start** resets |
| Zoom / pan | Mouse wheel / hold the wheel button and move |
| Undo / redo | `Ctrl+Z` / `Ctrl+Y` (or `Ctrl+Shift+Z`) |
| Cut / copy / paste / delete | `Ctrl+X` / `Ctrl+C` / `Ctrl+V` / `Delete` |
| Select everything | `Ctrl+A` |
| Save as PDF or SVG | `Ctrl+P`, or **File → Save As…** in the desktop app |
| Tab options (rename, duplicate, delete, …) | Right-click the tab in the list |
| Resize the panel | Drag the thin bar between the canvas and the panel (double-click resets it) |
| Cancel / deselect | `Esc` |

On a Mac, use `Cmd` wherever it says `Ctrl`. **How to use** in the panel has a short summary, and [GAME_DESIGN.md](GAME_DESIGN.md#visualization-tool-prototype) describes every feature in detail.

You can also edit the chain as text (JSON) in the panel and press **Apply**. The format is:

```json
{
  "states": ["Sunny", "Rainy"],
  "matrix": [[0.8, 0.2],
             [0.4, 0.6]]
}
```

Here `matrix[i][j]` is the chance of going from state *i* to state *j*, and each row must add up to 1. Systems, effects and starting states are optional extras (`groups`, `links`, `start`), described in [GAME_DESIGN.md](GAME_DESIGN.md#visualization-tool-prototype).

## Troubleshooting

**`node` or `npm` is "not recognized" / "command not found".** Node.js isn't installed, or the terminal was open while you installed it. Close the terminal, open a new one, and try `node --version` again.

**Windows PowerShell says "running scripts is disabled on this system".** PowerShell is blocking npm's helper script. Either use **Command Prompt** instead, or allow scripts for your user only, once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

**`npm install` or the first `npm start` fails while downloading Electron** (often behind a company proxy or firewall). Try again on another network. If your company has a mirror, Electron's [installation guide](https://www.electronjs.org/docs/latest/tutorial/installation) explains how to point to it.

**On Linux, `npm start` stops with an error about the "SUID sandbox".** Some Linux setups block Chromium's sandbox. Try:

```sh
npm start -- --no-sandbox
```

Only use this for running the code locally, not as a fix for a shared build.

**My work disappeared.** It's saved separately in each browser, and separately in the desktop app. Check that you're using the same browser (or the app) as before. Clearing the browser's site data also clears it.

**The page looks broken when opened from GitHub's website.** GitHub shows the file's code rather than running it. Download the code and open `viz/index.html` from your computer instead.

## Project layout

```
viz/                 The viewer: works on its own in a browser
  index.html         Page, panel, menus and styles
  view.js            Drawing and interaction (SVG): dragging, editing, zoom, export
  markov.js          The chain logic, with no drawing (validation, stepping, edits); unit-tested
  examples.js        The built-in example chains
desktop/             The desktop app shell (Electron)
  main.js            Window, menus, save dialogs, PDF output
  preload.js         The narrow, safe bridge between the page and the app
test/                Unit tests (npm test)
docs/images/         Pictures used in this README
.github/workflows/   Automatic Windows build for pull requests
GAME_DESIGN.md       The game plan: ideas, mechanics, open questions, decisions
DESKTOP_PLAN.md      How the prototype becomes a polished desktop game
```

The viewer is plain JavaScript and SVG, with no framework and no build step. `viz/markov.js` works both in the browser and in Node, which is how the tests use it.

## More documentation

- **[GAME_DESIGN.md](GAME_DESIGN.md)** is the game plan. It covers the big picture, the ecosystem model, the example scenarios with their numbers, mechanic ideas, open questions and a log of decisions. It also has the detailed reference for every viewer feature.
- **[DESKTOP_PLAN.md](DESKTOP_PLAN.md)** covers the desktop app: what exists, the chosen technology, the plans for graphics and animation, packaging and signing, and what's still to decide.

## License

No license has been chosen yet. Until one is added, the code is shared for viewing, and the usual copyright rules apply to reusing it.
