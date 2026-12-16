# Desktop App: Foundation and Plan

Companion to `GAME_DESIGN.md`. That file covers *what the game is*; this one covers *how it becomes a polished desktop game*, mainly on Windows.

Status (Dec 2026): only the foundation exists. The viewer opens in its own desktop window. None of the GUI features below are built yet; this is the plan for them.

---

## 1. What exists now

- **`npm start`** opens the Markov chain viewer (`viz/index.html`) in its own native window, using **Electron**.
- **`desktop/main.js`** is the whole shell (about 100 lines). It:
  - serves the game from a private `app://game/` address instead of `file://`, so saving (localStorage) works and stays separate from any browser, and the page can't read other files on the player's disk;
  - locks the page down (no Node.js access from the page, sandboxed, content security policy, links open in the normal browser);
  - allows one copy of the game at a time (launching again focuses the open window);
  - has its own window menu (File, Edit, View, Window). *File → Save As…* asks the page for a format, a page size (Letter, A5, A4, A3, 16:9) and orientation, shows a save dialog, and writes the PDF with Electron's `webContents.printToPDF` (custom page size in inches, vector); the page lays itself out for print first. For SVG the page builds the file and the app just writes it to the chosen path. The Edit items (Undo, Redo, Cut, Copy, Paste, Delete, Select All) are sent to the page, which applies them to the selected states, or to the focused text box. In packaged builds the menu bar hides until Alt is pressed, and the developer items (`Ctrl+R` reload, `Ctrl+Shift+I` DevTools) are only there while developing.
- **`desktop/preload.js`** is the one safe bridge between the game page and the computer. It exposes only `window.desktop.isDesktop`, `window.desktop.platform` the Edit menu bridge (`onEditCommand`, `nativeEdit`) and Save as PDF or SVG (`choosePdfPath`, `writePdf`, `writeSvg`) for now. Save files, settings and Steam calls will go through here later.
- **`npm run dist:win`** builds an (unsigned) Windows installer into `dist/` with electron-builder. Run it on a Windows PC; on Linux it needs Wine.
- **GitHub Actions (`.github/workflows/desktop-build.yml`)** builds that installer on a Windows machine for every pull request, runs the tests first, and attaches the `.exe` to the run.
- The viewer code in `viz/` is untouched and still works by double-clicking `viz/index.html` in a browser. The shell knows nothing about the viewer except where it lives.

### Running it on Windows

1. Install **Node.js LTS** (nodejs.org, v22 or newer) and **Git**.
2. `git clone https://github.com/BovineDesign/ecology-chain-game.git`, then `cd ecology-chain-game`.
3. `npm install` (downloads Electron, about 100 MB, once).
4. `npm start` opens the window. `npm run dist:win` makes an installer in `dist/`.

Windows will show a blue "Windows protected your PC" screen for the unsigned installer. That's expected until signing is set up (section 7).

---

## 2. Reading of the goals

What Ben asked for later, and how this plan reads each one:

| Ask | Read as |
|---|---|
| "A really nice GUI that requires more than basic JS" | A GPU-rendered game scene plus a proper UI framework and animation library, not hand-written SVG and DOM code. |
| "Liquid-like graphics that make windows appear as if coming out of the elements… and return via a flowing animation" | When a state/species circle is clicked, its detail panel *grows out of the circle* like liquid (a blob stretching and settling into a panel), and *flows back into it* when closed. "Windows" here means in-game panels, not separate OS windows. "Elements" means the states/nodes in a chain (and later species, resources, layers). |
| "Toggles that result in smooth visual and GUI transitions" | Switching layers, modes or settings animates between the two looks instead of jumping. |
| "A GUI that changes based on the value of elements or the health of the ecosystem" | Colour, motion, lighting, music, etc. are driven by numbers computed from the Markov chain (per-species state, overall health score). |
| "Professional looking desktop game for Windows (maybe Linux/Mac later)" | Installer, signed executable, settings, save files, likely Steam. Keep Mac/Linux possible but don't spend effort on them yet. |

---

## 3. Stack decision

### Decision: web technology in an Electron shell (chosen by Ben, Dec 15)

| Option | Good | Bad | Verdict |
|---|---|---|---|
| **Electron** (chosen for the shell) | Ships its own Chromium, so the game looks and performs the same on every Windows PC (and on Mac/Linux later). Full WebGL2 and WebGPU. Huge ecosystem (PixiJS, GSAP, Svelte). Only needs Node.js to develop. Many commercial games ship on Steam this way. Existing viewer code carries straight over. | Download is ~100 to 150 MB and uses more memory than a native app. Neither matters much for a game. | **Use now.** |
| **Tauri** | Tiny download (~10 MB), Rust backend. | Uses the system's browser engine: Chromium (WebView2) on Windows, but Safari's engine on Mac and WebKitGTK on Linux, whose WebGL/WebGPU support and speed differ. That is a real risk for shader-heavy liquid effects. Steam overlay over WebView2 is awkward. Needs a Rust toolchain. | Good fallback. The shell is ~100 lines, so switching later is cheap. |
| **Godot 4** | A real game engine: shader editor, animation editor, particles, good Steam support (GodotSteam), free and open source. Strong if the game becomes very real-time or 3D. | Means rewriting the viewer in GDScript. Text-heavy UI (cards, numbers, panels, forms) is more work than HTML/CSS. Smaller hiring/help pool than web. | Reconsider only if the game turns into a real-time, physics- or 3D-heavy game. |
| **Unity** | Industry standard, big asset store. | Heavy for a 2D card/systems game, C# rewrite, licensing history. | No. |

**Why web suits this game in particular:** it is a systems/card game made of graphs, numbers, panels and text. HTML/CSS is the best tool there is for crisp text and layout, and WebGL covers the liquid and atmospheric effects. The heavy lifting is maths (the Markov chain), which is plain code either way.

**What locks us in** is the *rendering library* choice (section 4), not the shell. Electron vs Tauri can be revisited at any time.

---

## 4. Rendering approach

### Layered scene

```
┌──────────────────────────────────────────┐
│ DOM / UI layer   panels, cards, text,     │  ← UI framework (Svelte)
│                  buttons, settings        │
├──────────────────────────────────────────┤
│ Effects layer    liquid panel shapes,     │  ← GPU shaders
│                  transitions, glow        │
├──────────────────────────────────────────┤
│ World layer      nodes, arrows, flow      │  ← PixiJS (WebGL/WebGPU)
│                  particles, background    │
└──────────────────────────────────────────┘
```

- **World layer: PixiJS** (v8, WebGL2 with WebGPU support). Draws states, arrows, particles flowing along arrows (more particles = higher probability), and the background. Handles thousands of moving objects at 60+ fps, which SVG can't. The geometry in `viz/markov.js` (edge curves, self-loops, push physics) is already renderer-independent and is reused as-is.
- **UI layer: HTML/CSS** on top of the canvas, for anything with text or inputs. Crisp at any resolution, accessible, easy to lay out, easy to translate later.
- **Effects layer: shaders** for things neither can do alone, mainly the liquid panels.

### How the liquid panels work

The standard technique is **signed distance fields (SDFs) with a smooth union** ("metaballs"):

1. The node is a circle shape and the panel is a rounded rectangle shape, both described as distance fields in a fragment shader.
2. A "smooth minimum" blends them, so where they are close they merge like two drops of water.
3. Opening: the panel shape starts as a small blob at the node, is animated outward along a spring/ease curve, stretches with a neck connecting it to the node, the neck thins and snaps, and the blob settles into the panel rectangle with a little wobble.
4. Once the shape has settled, the panel's HTML content fades in on top, aligned to the shape.
5. Closing plays it in reverse: content fades out, the panel melts and flows back into the node.

**Prototype first, cheaply:** the same look can be faked with an SVG "goo" filter (blur + contrast) on the existing viewer in an afternoon. That's the fastest way to tune the *feel* (timing, wobble, stretch) before writing the shader version. It won't be fast enough at full-screen sizes, which is why the shader is the production path.

### Toggles and transitions

- **UI state changes** (opening a menu, switching tabs): the browser's View Transitions API plus the UI framework's built-in transitions animate layout between states.
- **Switching chain layers** (environment, resources, populations): a full-screen shader transition (ripple, dissolve, liquid wipe) between two renders, plus nodes tweening from their old to new positions.
- **Reduced motion setting:** every big animation needs a short or instant version for players who get motion sick. Plan for this from the start; retrofitting is painful.

---

## 5. Animation tooling

| Tool | Use | Cost |
|---|---|---|
| **GSAP** | Timelines and easing for anything sequenced (panel open: blob → stretch → snap → content in). Flip plugin animates layout changes. | Free for commercial use since Webflow bought it (2025). |
| **Springs** (own code or a small library) | Anything that should feel physical: nodes being pushed, panels wobbling, values easing to new health levels. The viewer already has spring-back. | Free. |
| **Svelte transitions** | Panel content, lists, toggles in the UI layer. | Free. |
| **Rive** | Hand-authored vector animations with built-in state machines: animated icons, species illustrations, toggle switches, menu flourishes. An artist animates in the Rive editor; the game plays them and sets inputs (e.g. `health = 0.3`). | Free tier; paid plans for teams/advanced export. |
| **Shader prototyping** (Shadertoy, Pixi filters) | Liquid panels, water, glow, layer transitions. | Free. |
| **Figma** | Mockups of screens and the UI style before coding. | Free tier is enough to start. |

---

## 6. How the GUI ties to the chain values and ecosystem health

Rule: **the simulation never touches the screen, and the screen never does chain maths.** They meet in one place, the game state.

```
 Simulation core (pure JS/TS, no DOM, unit-tested)
   chains, layers, couplings, cards, turn step
        │  after every turn / edit
        ▼
 Metrics (derived numbers)
   per species: current state, extinction risk (absorption probability),
                expected time to extinction (hitting time)
   ecosystem:   distance from healthy stationary distribution,
                biodiversity (entropy), resilience (mixing time),
                overall health 0..1
        │
        ▼
 Visual parameters (one mapping file, tuned by eye)
   health → colour saturation, light warmth, fog, water level,
            particle speed, music intensity, UI accent colour
   species risk → node pulse, crack overlay, warning glow
        │  each frame, eased toward targets (springs)
        ▼
 Renderers: PixiJS world, Svelte UI, audio
```

- **Store:** a small reactive store (Svelte stores, or signals) holds the game state and metrics. The UI and renderer subscribe to it.
- **Smoothing:** metrics jump when a card is played, but visuals glide to their new targets with springs, so the world "breathes" into its new state rather than snapping.
- **One mapping file** (`visual-mapping.ts`, say) turns metrics into visual parameters. Tuning the look of "sick" vs "thriving" then means editing one file, not hunting through rendering code.
- **Heavy maths off the main thread:** stationary distributions and hitting times for big coupled chains can be computed in a Web Worker so animations never stutter.
- **Seeded randomness** so a turn can be replayed exactly: needed for testing, bug reports and possibly daily-challenge modes.

The metric definitions themselves come from the open questions in `GAME_DESIGN.md` (what "stable" means). The plumbing above works whatever they turn out to be.

---

## 7. Packaging, signing and distribution (Windows)

### Installer and updates
- **electron-builder** (set up now) makes a standard Windows installer (NSIS). Later: app icon, installer artwork, version numbers.
- **Auto-update** for non-Steam builds via `electron-updater` and GitHub Releases. Steam updates its own builds.
- **Save data** moves from localStorage to real files in the player's app-data folder via the preload bridge. That makes saves easy to back up and lets Steam Cloud sync them.

### Code signing (to avoid "Windows protected your PC")
- Unsigned installers trigger a SmartScreen warning that looks unprofessional and scares players off.
- **Microsoft Artifact Signing** (formerly Trusted Signing): Microsoft's own cloud signing service, roughly US$10/month. Requires identity verification; availability for individuals (vs registered businesses) and by country has been limited, so check eligibility first.
- **Alternative:** an OV certificate from a certificate authority (roughly US$200 to 500/year). Since 2023 these must live on a hardware token or cloud key store, so CI signing needs the cloud option.
- Note: EV certificates no longer give instant SmartScreen trust; reputation builds with downloads either way.
- **On Steam**, signing matters less (Steam installs the files, no SmartScreen prompt) but still helps with antivirus false positives.

### Stores
- **Steam:** Steam Direct fee US$100 per game (recoupable after sales). Achievements, cloud saves and overlay via a Steamworks binding for Node (`steamworks.js` is the common one but hasn't been updated since 2024, so evaluate alternatives such as `steamworks-ffi-node` when we get there). The Steam overlay inside Electron needs known workarounds; test early.
- **itch.io:** free, good for early playtests and demos.
- **Microsoft Store:** possible later via MSIX; also removes the signing cost for that channel.

---

## 8. Project structure going forward

```
desktop/        Electron shell (main process + preload)        ← exists
viz/            current viewer, kept as a dev tool until replaced ← exists
src/sim/        simulation core: chains, layers, cards, metrics (pure, tested)
src/render/     PixiJS world + shaders
src/ui/         Svelte components (panels, cards, HUD, menus)
src/state/      store + visual mapping
assets/         art, Rive files, fonts, audio
```

Adding `src/` brings in a build step: **Vite + TypeScript**. Vite gives instant reload while developing and bundles for release; TypeScript catches mistakes in a growing codebase (the chain and card data structures in particular).

---

## 9. Suggested order of work

1. **Foundation (done):** viewer in its own window, installer build, CI.
2. **Build tooling:** Vite + TypeScript, move `markov.js` into `src/sim/` with its tests, keep the viewer working.
3. **Simulation core and metrics:** layers, couplings, turn step, health score. (Depends on mechanics decisions in `GAME_DESIGN.md`.)
4. **Feel prototype:** SVG goo-filter version of the liquid panel in the current viewer, to agree on timing and look.
5. **Renderer:** PixiJS world layer replacing SVG; shader version of the liquid panels.
6. **Art direction:** palette, typography, mood boards for "healthy" vs "collapsing"; the visual mapping file.
7. **Product polish:** settings (resolution, fullscreen, reduced motion, volume), save files, icon, signing, Steam page.

Steps 2 and 3 are worth doing before any visual work, because every GUI feature reads from the simulation and its metrics.

---

## 10. What Ben will need

### Install (free)
- Node.js LTS and Git (to run and build the app).
- VS Code (recommended editor).
- Later, optional: Figma (mockups), Rive editor (animations).

### Buy (later, not now)
| Item | When | Approx. cost |
|---|---|---|
| Code signing (Artifact Signing or OV certificate) | Before sharing installers outside Steam/itch | ~US$120/yr (Artifact Signing) or ~US$200 to 500/yr (certificate) |
| Steam Direct fee | When creating the Steam page | US$100 per game |
| Fonts with a desktop/app licence | Art direction stage | US$0 (open fonts) to a few hundred |
| Rive paid plan | Only if using its team/advanced features | Subscription |
| Art, music, sound | Optional, if not made in-house | Varies widely |

Prices change; check each when the time comes.

### Decide
1. ~~Confirm the stack~~ **Decided (Dec 15): Electron + web tech.**
2. **Game name and app ID.** The shell uses the placeholder "Ecology Chain" (`com.bovinedesign.ecologychain`). The app ID should be settled before the first public release, because changing it later moves players' save data.
3. **UI framework:** Svelte (recommended: small, fast, built-in transitions) vs React vs plain JS.
4. **Art direction:** realistic, painterly, abstract/diagrammatic, or stylised. This drives how much work the liquid and health effects are.
5. **Where it's sold:** Steam, itch.io, Microsoft Store, own website, or a mix. Drives signing and update choices.
6. **Minimum PC:** e.g. "any PC from the last ~8 years with integrated graphics". Drives how heavy the effects can be.
7. **Accessibility baseline:** reduced motion, colour-blind-safe palettes (important when health is shown by colour), UI scaling.
