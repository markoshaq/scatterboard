<img src="docs/banner.png" alt="scatterboard: a note on the dot grid, labeled vanilla TypeScript and Vite" width="100%">

<p align="center">
A local-first planning board on an infinite canvas: notes,
to-dos, tables, documents, drawings, embeds, files, and boards
inside boards. No accounts, no servers, no tracking.
</p>

<p align="center">
<a href="https://markoshaq.github.io/scatterboard/"><strong>Try the live demo</strong></a>
or
<a href="https://www.npmjs.com/package/scatterboard-mcp">check out scatterboard-mcp</a>!
</p>

## What it does

- Paste tasks and they become to-do cards; drop a CSV and it
  becomes a table; drop screenshots and they become image cards
- Links unfurl, videos embed, maps pin; connectors show
  dependencies; board cards nest plans inside plans
- Export to PNG, PDF, Markdown, CSV, or JSON. Agents can drive
  the board over MCP too
- 17 card types on an infinite canvas: notes, to-dos, tables
  with formulas, documents, sketches, annotations, embeds,
  files, comments, swatches, and boards inside boards
- Private by default: everything lives in browser storage and
  works offline; the only network calls are opt-in link
  previews and embed iframes. Optional AES-GCM encryption
  seals the workspace, media, and backups
- Agents can read and edit a live board through the
  `scatterboard-mcp` bridge or command links, with every
  change in normal undo history
- Backups you control: named snapshots, a daily automatic
  one, per-board restore, and an optional folder mirror for
  cross-device sync

<p align="center">
<img src="docs/screenshot.png" alt="Scatterboard: cards, columns, and drawings on the dot grid" width="85%">
</p>

<p align="center">
<img src="docs/demo.gif" alt="Scatterboard demo: zooming out from notes to the full board, diving into a nested board, and selecting a card" width="720">
</p>

## Quick start

```
npm install && npm run dev    # http://localhost:5173 (Node >=20.19)
```

Or open the [live demo](https://markoshaq.github.io/scatterboard/),
it is the same app. First steps: double-click the canvas for a
note, drag cards in from the left rail, press `/` for every
shortcut.

## Cards

| Category | Card types |
|---|---|
| Writing & tasks | Note (rich text), Heading (2 levels), To-do (due dates, times, repeats), Document (long-form editor), Comment (pinned or free threads) |
| Data & structure | Table (typed cells + 6 formulas), Board (nested, live member count), Column (stacking container) |
| Media & embeds | Link (optional OG preview), Video / Audio / Map (provider iframes), Image (crop, rotate, flip, background removal), File (any attachment) |
| Ink & color | Sketch (pressure-sensitive pen), Annotation (freehand overlay, SVG export), Color swatch (hex, auto-name, caption) |

- Connector lines have per-end markers, midpoint labels,
  dashes, and elbow routes
- One toolbox covers color, labels, reactions, comments,
  rename, lock, z-order, and conversions; right-click for the
  same menu

<details>
<summary>Canvas, editing, tables, and drawing</summary>

- Boards nest through board cards; double-click to enter,
  breadcrumbs or Cmd/Ctrl+U to come back
- Routes: `#/b/<id>` for boards, `#/e/<id>` for editors
- Unsorted inbox for unfiled cards (Alt+` files the
  selection); Trash groups deletes by day
- Search (Cmd/Ctrl+F) scans the board or the whole
  workspace; corner minimap pans on click or drag
- Tables: typed cells (number, currency, percent, date,
  text, checkbox)
- Six formula functions (`SUM`, `IF`, `MIN`, `MAX`, `COUNT`,
  `AVERAGE`) over A1 references with `=` autocomplete
- Resize/reorder grips, CSV in and out, per-column sort,
  locale-aware formatting from Settings
- Pressure-sensitive pen in three places: sketch cards,
  draw-on-image annotation, board draw mode (Shift+D)
- Strokes select, erase, and undo; annotations download as
  SVG
- Image editor: crop, rotate, flip, background removal, all
  client-side

</details>

<details>
<summary>Organizing, export, and presenting</summary>

- Labels, reactions, comment threads
- Four builtin board templates plus saved snapshots
- Icon picker, quick capture, synced note copies
- Due panel gathers dated to-dos across boards; overlap
  prevention
- Dot-grid toggle, dark mode (Cmd/Ctrl+Shift+D), UI scale
  (Cmd/Ctrl+Shift+,/.), presentation mode (Cmd/Ctrl+Alt+P)
  with focus and edit-lock options
- Five languages: English, Deutsch, Español, Français,
  Português

Export:

- Board PNG and PDF (standard/high quality)
- Linear reading order as Word, Markdown, or plain text, with
  sub-board toggle
- Table CSV, zip of all media, full-board JSON (doubles as
  device-to-device sync)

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

- Default path makes no network calls
- "Enrich link cards" (on by default) fetches titles/OG tags
  through the public `api.allorigins.win` CORS proxy, which
  sees the pasted URL
- Video/audio/map embeds load provider iframes (YouTube,
  Vimeo, Spotify, SoundCloud, Google Maps)
- Offline, both fall back to manual titles and placeholders
- Encryption (Settings > Privacy): AES-GCM over the stored
  workspace, media, snapshots, and folder mirror, keyed by a
  passphrase through PBKDF2; the key never leaves the device
- "Local agent" (off by default): bridge over
  `ws://127.0.0.1` only, paired by a one-time rotating token;
  agent sockets use a separate key

</details>

<details>
<summary>Agents and MCP</summary>

Agents can drive a live board: create, patch, connect, and
remove cards, upload files, read boards and elements, search,
select, pan/zoom, present, undo/redo, import/export, and take
PNG snapshots, all as normal undoable history. Two opt-in
entry points:

- Command links: `?do=<base64url JSON>` runs a command list
  once at boot inside one undo entry; bad commands leave the
  board untouched, mutations ask for confirmation first
- Local bridge + MCP: `npx -y scatterboard-mcp install`
  registers the bridge (Node >=20) with Devin, Windsurf,
  Cursor, Claude Desktop/Code, Gemini CLI, or any stdio MCP
  client. `sb_status` prints the pairing URL, `sb_open` opens
  the app tab to pair; the app confirms in a dialog. Pairing
  enables Local agent and stores a key, so later sessions
  reconnect without the URL

The `sb_*` tools cover the whole board: `sb_boards`,
`sb_state`, `sb_labels`, `sb_search`, `sb_openboard`,
`sb_elements`, `sb_get`, `sb_create`, `sb_patch`, `sb_remove`,
`sb_connect`, `sb_trash`, `sb_restore`, `sb_emptytrash`,
`sb_select`, `sb_view`, `sb_present`, `sb_snapshot`,
`sb_templates`, `sb_instantiate`, `sb_savetemplate`,
`sb_upload`, `sb_export`, `sb_import`, `sb_unfurl`,
`sb_duplicate`, `sb_undo`, `sb_redo`, `sb_batch`,
`sb_dispatch`. The same JSON-RPC works directly on the
WebSocket for non-MCP agents (`agentKey` from `sb_status`).
For repo development, `npm run agent:setup` registers the
checked-out `bridge/agent.mjs`.

Every mutating command lands in the undo history and is
refused while presenting with editing locked.

</details>

## Why it exists

Most canvas apps are sticky notes with ambitions or suites
that want your data on their servers. I wanted the middle:
a real planning surface (formulas, embeds, nested boards,
undo groups) that treats the workspace as yours.
Local-first, offline-capable, encryptable, agent-drivable,
small enough to audit in an afternoon. MIT.

If it earns a place in your workflow, a star helps.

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
```

`window.__app` exposes the App on the dev server:
`__app.selection.selectOnly(id)`, `__app.store.doc`,
`__app.vp`. Deploy `dist/` anywhere static;
`SCATTERBOARD_BASE` sets the base path.

<details>
<summary>Cutting a release</summary>

Version lives in `package.json`, baked into the build, shown
under Help > About.

1. Update `CHANGELOG.md`: rename `Unreleased` to the new
   version with the date, open a fresh `Unreleased`.
2. `npm version patch|minor|major`: bumps `package.json`,
   commits, tags `v*`; the `version` script keeps
   `bridge/package.json` in sync.
3. `git push --follow-tags`

The tag runs `release.yml`: checks the tag matches
`package.json`, builds, writes the CHANGELOG section into
release notes, deploys `dist/` to Pages. Publish the bridge
by hand after: `cd bridge && npm publish`.

</details>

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

- [AGENTS.md](AGENTS.md): source layout and conventions
- [CHANGELOG.md](CHANGELOG.md): release history
- [CONTRIBUTING.md](CONTRIBUTING.md): ground rules and PR
  checklist
- [SECURITY.md](SECURITY.md): reporting vulnerabilities
- [NOTICE.md](NOTICE.md): vendored third-party components

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.
MIT, see [LICENSE](LICENSE). Scatterboard is an original
work and is not affiliated with any commercial product.
