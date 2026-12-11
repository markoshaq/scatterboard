<img src="docs/banner.png" alt="scatterboard: a note on the dot grid, labeled vanilla TypeScript and Vite" width="100%">

<p align="center">
<a href="https://github.com/markoshaq/scatterboard/actions/workflows/ci.yml"><img src="https://github.com/markoshaq/scatterboard/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<a href="https://www.npmjs.com/package/scatterboard-mcp"><img src="https://img.shields.io/npm/v/scatterboard-mcp" alt="npm version"></a>
<img src="https://img.shields.io/github/license/markoshaq/scatterboard" alt="MIT license">
</p>

<p align="center">
A planning board on an infinite canvas. Notes, to-dos, tables,
documents, drawings, embeds, files, boards inside boards.
No accounts, no servers, no tracking.
</p>

<p align="center">
<a href="https://markoshaq.github.io/scatterboard/"><strong>Try the live demo</strong></a>
or
<a href="https://www.npmjs.com/package/scatterboard-mcp">check out scatterboard-mcp</a>.
If you like it, please <strong>give it a star!</strong></a> ⭐
</p>

<p align="center">
<img src="docs/demo.gif" alt="Scatterboard demo: zooming out from notes to the full board, diving into a nested board, and selecting a card" width="760">
</p>

## What it does

- 17 card types on one infinite canvas
- Paste or drop files onto the canvas: a CSV becomes a
  table, screenshots become image cards; links unfurl,
  videos embed, maps pin
- Export to PNG, PDF, Word, Markdown, text, or JSON;
  agents can drive the board over MCP
- Private by default: browser storage, offline, optional
  AES-GCM encryption, snapshots, folder mirror sync;
  link previews go through a public proxy

## Quick start

```
npm install && npm run dev    # http://localhost:5173 (Node >=20.19)
```

Or open the [live demo](https://markoshaq.github.io/scatterboard/),
the same app. It installs as a PWA, and sharing text or a
link to it from any app files a note in Unsorted. First
steps: double-click the canvas for a note, drag cards in
from the left rail, press `/` for every shortcut.

## Cards

| Category | Card types |
|---|---|
| Writing & tasks | Note (rich text), Heading, To-do (due dates, repeats), Document, Comment threads |
| Data & structure | Table (typed cells + formulas), Board (nested boards), Column |
| Media & embeds | Link (link previews), Video / Audio / Map, Image (crop, rotate, flip, background removal), File |
| Ink & color | Sketch, Annotation (SVG export), Color swatch |

- Connector lines with end markers, midpoint labels,
  dashes, and elbow routes
- One toolbox (or right-click) for color, labels,
  reactions, comments, rename, lock, z-order, conversions

<details>
<summary>Canvas, editing, tables, and drawing</summary>

- Boards nest inside boards; double-click to enter,
  breadcrumbs to come back
- Unsorted inbox for quick captures and set-aside cards;
  Trash keeps deletes around for restore
- Search the board or the whole workspace; minimap in
  the corner
- Tables: typed cells, six formulas, CSV in and out,
  sorting, locale-aware formatting
- Optional pressure-sensitive ink on sketches, image
  draw-on, and board draw mode
- Image editor: crop, rotate, flip, background removal

</details>

<details>
<summary>Organizing, export, and presenting</summary>

- Labels, reactions, and comment threads
- Board templates and snapshots; icon picker
- Due panel gathers dated to-dos across boards
- Dark mode, UI scale, presentation mode
- Five languages: English, Deutsch, Español, Français,
  Português
- Export: PNG, PDF, Word, Markdown, text, media zip,
  or JSON; table cards export CSV too

</details>

<details>
<summary>Keyboard shortcuts</summary>

Press `/` in the app for the full map. Essentials:

| Do this | Keys |
|---|---|
| New note / chain another | double-click canvas / Cmd/Ctrl+Return |
| Pan / zoom / fit | Space+drag / Cmd/Ctrl+wheel / `Z` |
| Step through cards / edit | Tab or Shift+Tab / Enter |
| Search / present | Cmd/Ctrl+F / Cmd/Ctrl+Alt+P |
| Command palette | Cmd/Ctrl+K |
| Cut, copy, paste, paste styles | Cmd/Ctrl+X / C / V / Alt+V |
| Undo, redo | Cmd/Ctrl+Z / Cmd/Ctrl+Shift+Z |
| Duplicate / file to Unsorted | Cmd/Ctrl+D or Alt+drag / Alt+` |
| Eyedropper color | `I` |
| Board draw mode | Shift+D |
| Dark mode / UI scale | Cmd/Ctrl+Shift+D / Cmd/Ctrl+Shift+,/. |
| Parent board / history | Cmd/Ctrl+U / Cmd/Ctrl+[ and ] |

</details>

<details>
<summary>Privacy and security</summary>

- The app makes no network calls on its own; storage,
  editing and export are all local
- Link cards fetch titles, descriptions and images
  through the public api.allorigins.win proxy (on by
  default; Settings turns it off); embed cards load
  provider iframes and fetch titles the same way
- Offline, cards fall back to manual titles
- Optional encryption seals the workspace, media,
  snapshots and folder mirror with a passphrase; the
  key never leaves your device
- Local agent bridge for MCP, off by default and
  localhost-only

</details>

<details>
<summary>Agents and MCP</summary>

Agents can read and edit a live board over MCP or command
links, and every change lands in normal undo history. Two
opt-in ways in:

- Command links: `?do=<base64url JSON>` runs a command
  list once at boot; mutating lists ask first
- MCP bridge: `npx -y scatterboard-mcp install` registers
  it with Devin, Windsurf, Cursor, Claude, Gemini, or any
  stdio MCP client; pairing is a one-click confirm in the
  app

</details>

## Why it exists

Most canvas apps have some kind of paywalls and limits,
which is unacceptable for a simple productivity app, so I
decided to make one I can use myself and have full control
over my data.

## Develop

```
npm install        # Node 22 pinned (.nvmrc); >=20.19 required
npm run dev        # Vite dev server
npm run build      # prebuild runs typecheck + tests first
npm test           # vitest suite in test/
npm run typecheck  # tsc --noEmit
npm run lint       # biome ci (lint + format + import order)
npm run coverage   # vitest with coverage thresholds
npm run preview    # serve the build
npm run agent:setup  # install the local MCP bridge for repo dev
```

`window.__app` exposes the App on the dev server:
`__app.selection.selectOnly(id)`, `__app.store.doc`,
`__app.vp`. Deploy `dist/` anywhere static;
`SCATTERBOARD_BASE` sets the base path.

## Architecture

- Vanilla TypeScript + Vite, zero runtime dependencies; the
  largest chunk is ~130 KB gzipped
- Canvas2D draws the grid, connectors, marquee, and selection
  chrome; DOM renders cards and editing so text stays crisp
  at any zoom
- Every mutation is a typed action through one store with an
  auto-inverse, which is what makes batched undo groups
  possible
- Persistence sits behind a storage adapter: SQLite WASM on
  the OPFS sync-access-handle pool in a worker, localStorage
  as migration source and fallback, media blobs in IndexedDB
- The service worker precaches the shell; the app works
  offline after one visit

Docs: [AGENTS.md](AGENTS.md), [MCP bridge](bridge/README.md),
[CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md),
[SECURITY.md](SECURITY.md), [NOTICE.md](NOTICE.md)

MIT, see [LICENSE](LICENSE). Scatterboard is an original
work and is not affiliated with any commercial product.
