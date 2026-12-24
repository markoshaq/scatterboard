# Scatterboard

Local-first infinite-canvas planning board in the visual-board
tradition, with original code, copy, art, and name. MIT.
Vanilla TypeScript + Vite. No frameworks, no UI libraries. The app
works fully offline; the only network calls are link/embed preview
fetches through a CORS proxy (see `src/ui/unfurl.ts`).

## Commands

- `npm run dev`: Vite dev server
- `npm run build`: static build to `dist/` (deployable as-is)
- `npm run typecheck`: `tsc --noEmit`; must pass before finishing work
- `npm test`: `vitest run`; unit tests live in `test/`
- `npm run preview`: serve `dist/`
- `npm run agent:setup`: install the scatterboard MCP bridge for repo
  development. Run this when asked to "install the scatterboard/agent
  MCP". It installs `bridge/` deps and writes `mcpServers.scatterboard`
  (node + absolute agent.mjs path) to the Devin user config, the
  Windsurf/Cursor/Gemini/Claude configs when those apps are installed,
  and `.devin/config.local.json` in the project. IDE-embedded
  sessions only read the user config for MCP servers (project
  `mcpServers` is ignored), so registering there is required; the
  entry is picked up live, no restart. Then `sb_status` returns the
  pairing URL and `sb_open` pairs a tab. For users outside this repo
  the bridge is published as `scatterboard-mcp`;
  `npx -y scatterboard-mcp install` registers it from any directory
  (npx form; `--local` writes the node path for repo dev).
- Releases: `npm version patch|minor|major` bumps `package.json`,
  commits and tags `v*`; pushing the tag runs `release.yml` (tag must
  match the package version, CHANGELOG section required) and
  `pages.yml`. `__APP_VERSION__` is injected via vite `define` from
  `package.json` and shown in Help > About. Changelog entries are
  short, compact and user-facing: what the user gains or notices,
  never internals.

`window.__app` exposes the App instance on the dev page for poking
(`__app.selection.selectOnly(id)`, `__app.store.doc`, `__app.vp`).

## Layout

- `src/state/`:
  - `schema.ts`: Doc {boards, elements, labels, trash,
    templates, seq}, Element, Label, Comment, TrashEntry,
    factories, `UNSORTED` sentinel, `migrateDoc` (defaults for
    fields added after persisted v1). Board `presentOpts` holds the
    three presentation toggles (mutated directly, no undo).
    `TodoItem.recur`/`spawned` back repeating dues (see `recur.ts`),
    `LineDoc.route` picks straight/elbow. `ImageDoc` carries
    `natW`/`natH` (stored blob pixel size, written at ingest) and
    optional `strokes` in that space; crop/rotate/flip, background
    removal and replace bake a NEW blob and drop strokes (replace/
    crop) or keep them (background, same dims).
  - `sane.ts`: import/dispatch content validation: `isSafeUrl`,
    `CONTENT_KEY`, `saneContent` (per-type shape check, shared with
    boardio import).
  - `actions.ts`: typed Action union + `applyAction` auto-inverse;
    `ElementPatch`/`BoardPatch` allow explicit `undefined` to clear
    optional fields.
  - `store.ts`: undo/redo stacks, `beginGroup`/`endGroup` for drags
    and edit sessions, patch coalescing.
  - `clipboard.ts`: in-memory element snapshot for cut/copy/paste;
    copy also mirrors plain text to the OS clipboard.
  - `clone.ts`: `remapElements`, the shared fresh-id clone path used
    by paste/duplicate/Opt+drag and template instantiation.
  - `templates.ts`: Template snapshots {id, name, board, elements,
    labels}, builtin presets, `snapshotTemplate`,
    `instantiateActions`.
  - `recur.ts`: `doneWithRecur` checks a repeating to-do item off and
    spawns its next occurrence as a successor item (RecurRule
    {f: day|week|month|year, n}; `spawned` links it back so a
    re-check never stacks a second successor; monthly/yearly clamp
    to month length, unknown freq degrades to daily).
- `src/canvas/`: `viewport` (one board-space transform; button/shortcut
  zooms tween via `animateTo` while wheel/pinch/drag stay instant and
  cancel it, `snapTo`/`fitTarget` serve instant paths like print fit),
  `renderer` (Canvas2D: grid, lines, marquee, selection outlines,
  guides), `input` (pointer gestures), `lines` (resolve/hit/midpoint),
  `snap`, `hit`.
- `src/cards/`: `layer.ts` (view registry, `rectOf`/`heightOf`,
  viewport culling; stamps `.card-in` only on elements new to the doc,
  so creates/pastes pop while boot, undo and remounts stay silent),
  `factory.ts` (type -> CardView), `measure.ts` (pre-mount height
  estimates co-located with the card DOM), `boardindex.ts`
  (rev-keyed member/count index), `caps.ts` (capability interfaces +
  `as*` structural probes so app/ never `instanceof`s a concrete
  card view), one file per card type.
  `CardView`/`CardEvents` live in `note.ts`; `beginEdit(pos?, field?)`
  takes a field name on multi-field cards. Cards may only import the
  leaf ui helpers `theme`/`icons`/`richtext`/`boardicons` (enforced by
  `test/cardisolation.test.ts`); popups and toasts go through
  `CardEvents.chrome`, implemented by `app/cardchrome.ts`. `link.ts`
  covers link and
  embed (audio/map/video). `document.ts` has icon/detail modes;
  `sketch.ts`/`image.ts` render strokes via svg viewBox (`.im-ink`,
  viewBox = ImageDoc.natW/natH). `annotation` has no card view;
  `ui/annotations.ts` renders them as svg paths seated in `.cards` by
  el.z. `table.ts` is the cell-grid card: cell focus lives in the view
  (`cellFocused()` drives the rail via `app.editing.editingEl()`);
  grips in `table/grips.ts`, `=` formula autocomplete in
  `table/fxpop.ts`; `formula.ts` evaluates `=NAME(args)` cell text;
  `table/csv.ts` parses/serializes CSV (size/cell caps,
  `csvToTableDoc` builds a table from a dropped file) and
  `sortTableRows` backs the cell menu's column sort.
- `src/draw/`: `strokes.ts` (path/hit/bbox/serialize + file download),
  `pad.ts` `DrawPad` shared pen/select/eraser session: floating
  toolbar, stroke-level undo/redo, V/E/C/X/1-4 keys. `PadMount.viewBox`
  scales the svg when stroke space is not css pixels.
- `src/editor/`: `shell.ts` scrim (z-40, under tool-pop),
  `doceditor.ts` document editor, `draweditors.ts` sketch editor
  (600x450 pad) and board draw mode, `imgeditor.ts` image editor
  shell: mode chips {Draw on, Edit, Background} at
  `#/e/<id>?editing-drawing|editing|editing-background`; chips swap
  the hash and `setMode` re-mounts the body (`imgmode.ts` maps mode
  <-> hash param). The modes live in `img/`: `drawmode.ts` (DrawPad
  over the bitmap in natural pixel space), `editmode.ts`
  (crop/rotate/flip preview), `bgmode.ts` (background-removal
  checkerboard), `shared.ts` (stage sizing, toolbar builders,
  `bakeAndPatch`), `types.ts` (ctx types); `export.ts` html ->
  markdown/plaintext; `imgops.ts` raster ops shared by the image
  editor and More's Crop Image to Fit Dot Grid. Route `#/e/<id>`
  mounts them via `app.routing.applyRoute`; Esc/back exits, document
  edits live-commit inside one store group, sketch/image saves land
  as one content patch.
- `src/ui/`:
  - `rail.ts` contextual left rail ('create'/'tools'/'edit' modes via
    `toolsFor`); Trash pinned bottom (deletes the card while editing,
    drag target) + board-accent color well. At <=720px (`mobileShell()`)
    it becomes a bottom bar: the palette collapses to a '+' `.pal-grid`
    sheet, pref-gated undo/redo join the idle row, and the bar lifts
    with --vvh above the on-screen keyboard.
  - `toolbar.ts` shared `mkToolbarBtn(bar, icon, label, onClick)` for
    the draw pad and image editor toolbars.
  - `richtext.ts` execCommand ops over the single contenteditable
    surface: block styles, marks, lists, colors, inline code, links,
    markdown autoformat, `richKeydown`, `isBlankSurface`.
  - `popup.ts` anchored tool popups (one open, Esc/outside-down
    close; under `mobileShell()` they dock as `.sheet` bottom sheets);
    `sheetGrab` pull-to-dismiss strip, `outro` the shared exit
    animation. `onClose` fires once on every dismiss path (Esc,
    outside-down, sheet dismiss), so cleanup like deleting empty
    anchored comments cannot be bypassed. `toolpopups.ts`
    color/labels/reactions/menu/text-style/link builders +
    `openViewMenu` (View menu) + `openMobileMenu` (phone
    overflow) + `openColorPicker`, the shared SV-square/hue/RGB/
    hex picker used by card colors, label recolors and the board
    accent well; `duepopup.ts` the due-date picker.
  - `panel.ts` slide-over chrome shared by Unsorted/Trash/Search/
    Boards/Due/Snapshots: `search.ts`, `boardpanel.ts` (board tree via
    `openPanel` + Recently viewed), `duepanel.ts` (dated open to-dos,
    exports `dueSoonCount`), `snapshotpanel.ts` + `snapbrowse.ts`
    (version history, read-only browse, per-row restore).
  - `boardicons.ts` board-icon keyword tags + `mountBoardIcon`
    renders 'g:'/'c:'/'e:'/'b:' values; glyphs are .svg files in
    `boardicons/` imported `?raw`;
    `iconpicker.ts` the icon popup; `newboard.ts` the new-board
    template picker.
  - `minimap.ts` corner minimap (card extents + viewport outline,
    click/drag pans); pref `minimap` + View > Minimap toggle, hidden
    while presenting.
  - `settings.ts` settings popup (theme/language/UI scale/canvas
    prefs/formatting/toolbar palette/templates/folder backup/version
    history/privacy + encryption) + `openAboutPopup` (Help > About);
    `theme.ts` light/dark/system + `canvasColors()`/`cardBg()`/
    `setUiScale`; `toast.ts` `hint()`/`choice()`/`dismissEl` fade-outs;
    `capture.ts` quick-capture popup.
  - `chips.ts` label/reaction chips + `pins.ts` comment pins, both
    seated into `.cards` after their card to honor el.z;
    `shortcutpanel.ts` `/` modal; `topbar.ts` crumbs/zoom/unsorted
    chip/due chip/Export + View + Help menus ('...' overflow <=720px,
    zoombar hides there); `icons/index.ts` exports `ICONS`/`typeIcon`
    over `icons/*.svg` `?raw` imports (same for `boardicons/`); `util.ts`
    `dragGhost`/`mobileShell`; `install.ts` PWA install-prompt
    capture; `tip.ts` shared hover tooltip; `encryptpop.ts`
    passphrase prompt; `lockscreen.ts` `waitForUnlock` boot gate.
  - `shortcuts.ts` global keydown map (modal surfaces own their
    keys): card roots are tabindex -1 role=group, an arrow key with
    no selection runs `app.selection.stepCard(0)`, Tab/Shift+Tab
    steps cards in reading order, Enter begins the edit, and while
    presenting plain arrows run `present.step` (Shift+arrow still
    nudges). `palette.ts` the Cmd+K palette (fuzzy board match with
    crumb-path context, card hits via `searchDoc`, `app/commands.ts`
    registry; mutating commands drop out while presenting with
    'prevent editing' on). `unfurl.ts` link-preview fetch through
    api.allorigins.win, the only fetch in the codebase besides embed
    iframes; embed cards fetch their page title without the unfurl
    pref, link cards only with it.
  - `sanitize.ts` whitelist HTML scrubber applied to richtext fields
    on JSON import (note/heading/document/table cells).
- `src/ingest/files.ts`: file/image ingest + paste parsing + `fmtSize`;
  dropped/pasted .csv files become table cards via `cards/table/csv.ts`.
- `src/net/embeds.ts`: provider URL -> iframe src parsing (YouTube/Vimeo/
  Spotify/SoundCloud/Maps; no fetch) plus `urlTitle` (URL-derived
  titles, no fetch).
- `src/lang/`: lazy locale tables (de/es/fr/pt) loaded by
  `strings.loadLang`; en lives inline in strings.ts.
- `src/export/`: board-level export writers, all client-side:
  `boardpng.ts` raster (offscreen CardsLayer snapshot via svg
  foreignObject data-URL image; blob: svg URLs taint the canvas in
  Chrome/Safari, data: does not; Canvas2D fallback), `pdf.ts`
  one-page JPEG PDF, `linear.ts` reading-order serializer
  (md/txt/word-html), `boardio.ts` subtree export + re-id import,
  `zip.ts` store-only archive, `menu.ts` Export popup, `download.ts`
  blob/slug/dedup helpers. Doc-local export stays in
  `editor/export.ts`.
- `src/persist/`: `storage.ts` `StorageAdapter`/`DocStorage`/
  `PersistedWorkspace` (version 1, additive fields only; `prefs`
  rides the `Saver` save path), `local.ts` localStorage impl,
  `sqlite.ts` sqlite-wasm OPFS-SAHPool adapter (vendored
  `public/jswasm/` worker + wasm, `json.worker.ts` off-thread JSON
  codec, localStorage first-boot migration + fallback), `blobs.ts`
  IndexedDB blob store {blobRef -> Blob} + objectURL cache + orphan
  purge (`blobRefsInDoc` covers elements, trash, board icons,
  template elements), `rekeyBlobs` on passphrase change, `kv.ts`
  IndexedDB kv for non-doc data,
  `syncdir.ts` File System Access mirror of workspace.json + media/
  (Chrome-family only), `snapshots.ts` named workspace snapshots
  outside the doc (`snap:` kv keys, capped, automatic ones prune
  first, `rekeySnapshots` on passphrase change), `crypto.ts`
  passphrase box (PBKDF2 -> AES-GCM `CryptoBox`) and `envelope.ts`
  sealed adapter reads/writes (`locked()` +
  `LockedError` gate boot until `waitForUnlock`), `tabs.ts`
  BroadcastChannel tab-sync so a second tab pulls the newer
  workspace. Storage ids are `scatterboard:*` (`planboard:*` literals
  remain only for the one-time pre-rename copy-forward);
  `scatterboard:lang`/`scatterboard:theme` mirror explicit prefs so
  boot resolves them synchronously; unset means follow the
  browser/OS.
- `src/app.ts`: wiring: selection state (`sel`/`filterIds`), drag
  gesture entry points, canvas overlays (chips/pins/label pills/
  connect handle), render loop, autosave. `.board-empty` (shown while
  a board has no cards) and a `.vh` live region (announces `stepCard`
  landings) sit in `.viewport` beside the canvases; the minimap
  mounts there too. Collaborators in `src/app/`, each reaching App
  internals via an `App` back-reference; outside callers
  (shortcuts, canvas input, agent, boot) call them directly
  (`app.panels.openSearch()`, `app.routing.openBoard(id)`), never
  through App shims. App keeps only its own concerns: selection
  state, the viewport transform, the render loop, and the
  `lockedView`/`scheduleSave` gates.
  `editing.ts` (edit sessions, text commits, sync groups, helper
  offers, link/embed enrich), `deletion.ts` (delete
  cascade/detach/sweep + deleteSelection), `comments.ts` (comment
  threads), `tools.ts` (rail dispatch + context/More menus; the ops
  live in `cardops.ts`/`converts.ts`/`labels.ts`/`boards.ts`),
  `panels.ts` (panel chrome/lifecycle, unsorted/search/due panels,
  route filters, jump-to-hit), `trash.ts` (trash restore/delete
  single+all+bulk, bulk bar, day-grouped rows), `boards.ts` (board
  tree rows/collapse/crumb menu, cascade delete, project + board-card
  placement, shortcuts, templates, icons), `labels.ts` (label +
  reaction ops), `cardops.ts` (lock/z-order/align/distribute/
  connect, line markers/dash/weight/route, preview toggles),
  `converts.ts` (column->board, note<->document, annotation->sketch,
  annotation SVG download), `gestures.ts` (card drag/drop, member
  reorder, trash/column drop hints, resize, pan, overlap push),
  `linegestures.ts` (line drags + connect handle; shares
  `Gestures.trackGesture`), `export.ts` (PNG/PDF/linear/zip/JSON
  export + import + selection raster), `foldersync.ts` (FolderSync:
  handle, post-save mirror, newer-backup restore offer),
  `reminders.ts` (due-item ticker, pref `reminders`), `overlays.ts`
  (pills/chips/pins/anno seating/column spans/connect handle/
  coveredByCard), `persistence.ts` (`Saver`: save queue, debounce,
  save chip, tab-sync, flush, external writes, reset-all),
  `present.ts` (present mode, lockedView, dims, View menu,
  `step`), `prefs.ts` (`Preferences`: applyPrefs, theme/scale,
  Settings/Help/Agent popups, encryption, snapshots, welcomeHint),
  `ingest.ts` (file/drop ingest, columnAt, image replace +
  crop-to-grid, pasteExternal + link repoint), `clipboard.ts`
  (copy/cut/paste, pasteStyles, duplicate, cloneForDrag),
  `commands.ts` (Cmd+K registry + fuzzyScore), `selection.ts`
  (select/toggle/clear/selectAll/marquee, stepCard/nudge nav,
  marquee state), `view.ts` (applyTransform, fitView/fitSelection,
  viewCenter, centerOn, toggleGrid), `creation.ts` (stampBoardColor,
  createNoteAt/createFromRail/chainCreate/fileCaptured,
  quick-capture popup, AUTO_EDIT_TYPES), `routing.ts` (hash routing,
  editor/draw-mode mount/exit, crumbs/navUp/cardDblClick, boardUrl,
  overlay state).
- `src/main.ts` + `src/boot.ts`: entry. main.ts loads the boot locale
  (`strings.loadLang`) before importing boot so module-level label
  tables capture the right strings, then registers `sw.js` in prod
  only (`?v=__BUILD_ID__` busts the runtime cache per deploy). boot.ts
  runs `migrateStorageKeys`, picks the adapter (sqlite OPFS else
  localStorage), loads/seeds/migrates the doc, mounts App, and
  applies the initial `#/b/`/`#/e/` route; a sealed workspace parks
  on the `lockscreen` gate first. `window.__app` is dev-only. Boot
  also writes the daily automatic snapshot and re-attaches the
  folder-backup handle (offering a restore when the mirror is newer).
  Boot entry params: `?share=1` (manifest share_target; url/text/
  title files a note into Unsorted via `app.creation.fileCaptured`),
  `?capture=1` and `?newboard=1` (manifest shortcuts). index.html
  paints a `#boot-load` dot pulse until App mounts, carries a meta
  CSP (self + inline boot script, wasm-unsafe-eval + worker for sqlite,
  https iframes for embeds, blob: card images, allorigins +
  localhost ws connects), and `styles/print.css` hides chrome for
  window.print (App fits the board on `beforeprint`, restores on
  `afterprint`).
- `src/seed.ts`: first-run welcome board + `seedPerfDoc(n)`
  profiling doc (dev-only `?seed=N`).
- `src/agent/` (lazy chunk, loaded by boot on `?do=`/`?agent=`/`?port=`/
  `prefs.agent` or by the settings toggle; `?agent=` carries the
  pairing token and `?port=` a non-default bridge port, both
  confirm-first): `api.ts` `createAgentApi(app)` plans and dispatches
  commands through per-domain handler modules (`cmdread.ts`
  boards/state/labels/search/elements/get, `cmdmutate.ts`
  create/patch/remove/connect/trash/restore, `cmdview.ts`
  select/view/present/prefs, `cmdio.ts`
  snapshot/upload/export/import/unfurl, `cmdworkspace.ts`
  templates/snapshots, `cmdctx.ts` the shared `CmdCtx`, `host.ts` the
  structural `AgentHost` interface). Commands plan-validate first,
  then run inside one store group (abort = endGroup + undo + future
  cleared; nested batches join the outer). `MUTATING` gates the
  presenting lock, `URL_SAFE` the commands a `?do=` link may run
  unconfirmed; anything else asks via a toast choice. Link/embed
  URLs are scheme-checked (`isSafeUrl`), dispatch content is
  shape-checked per type (`saneContent` in state/sane.ts, shared
  with boardio import), create ids may not collide, and column
  parents must live on the element's board. `build.ts` turns the
  friendly create/patch props into elements (`mergeContent`/
  `buildElement`); `vaction.ts` validates raw dispatch payloads
  (`vAction`, the cross-board move fixups and the run-time
  id-collision recheck); `validate.ts` `AgentError {code,message}` +
  field/ref/shape checks; `cmdurl.ts` `?do=<base64url JSON>` one-shot
  command lists; `client.ts` persistent `ws://127.0.0.1` session
  (token pair, stored-key reconnect, backoff, serialized requests,
  `sb-agent-status` window event for the settings status line);
  `index.ts` `init` + `setAgentEnabled`.
- `bridge/agent.mjs`: node >=20 localhost bridge + MCP stdio server,
  published to npm as `scatterboard-mcp` (`files: agent.mjs` + `install.mjs`;
  `ws` + `@modelcontextprotocol/sdk` deps in `bridge/package.json`, a
  separate manifest from the app). `setup.mjs` registers the server
  into the Devin/Windsurf configs. One app session at a time: Origin
  allowlist on upgrade, one-time pairing token (rotates after use,
  app-role only) then `{bridgeId,appKey}` reconnect; agent sockets
  authenticate with a separate `key` reported by `sb_status` as
  `agentKey`, identity in `~/.config/scatterboard-agent`
  (`%APPDATA%\scatterboard-agent` on Windows). Agent sockets and the
  `sb_*` MCP tools relay `{id,method,params}` to the app.
- `presenting` body class hides chrome (DOM stays mounted), `dims()`
  drives the Focus-on-selected opacity pass over cards/lines/chips/
  annos, `lockedView()` (presenting + prevent-editing) is the single
  guard every mutation entry point checks.
- `src/strings.ts`: all user-facing copy (i18n table) + date helpers;
  `bootLang()` reads the saved pref, else the browser language list,
  before module-level label tables are captured. `src/locale.ts`:
  number/currency/date prefs for table cells.

## Conventions

- One board-space transform: `.doc` inside `.viewport`; Canvas2D for
  grid/lines/marquee/selection chrome, absolutely positioned DOM for
  cards and editing. Cards stay CSS-crisp at all zooms.
- Every mutation is a typed action through `store.dispatch`; use
  `batch` for multi-element gestures so they undo as one entry.
- Overlay hosts live in `docEl` (`.line-labels`, `.card-chips`,
  `.comment-pins`, `.connect-handle`) and are re-synced in
  `App.render()`; keep `pointer-events: none` unless interactive.
  Overlay nodes that must honor `el.z` (chips, pins, anno svgs) get
  seated inside `.cards` right after/before a card node rather than
  staying in the host. DOM hit affordances (resize handle, connect
  handle, pins, table grips) counter-scale via `calc(Npx * var(--iz))`
  so targets stay constant screen px; `--iz` is set on `.doc` in
  `app.view.applyTransform()`. Overlay anchors occluded by a card hide via
  `Overlays.coveredByCard` (label pills, connect handle).
- `[data-noclick]` marks in-card controls that must not enter edit or
  start a drag-into-edit.
- Lines are elements with `from`/`to` endpoints (`LineEnd {el?, x, y}`);
  resolve through `resolveLine`. Anchored comments (`anchorId`) render
  as pins and are skipped by card views, position ops, and drag ids.
- `parentId` values: `null` = canvas, column id = member, `'unsorted'`
  = filed. Trash entries hold an Element snapshot + `deletedAt`.
- Image/file content holds `blobRef` only; blobs live in IndexedDB and
  resolve to objectURLs lazily (missing blob = placeholder, not error).
  `trash.add` keeps blobs; `emptyTrash` + boot-time orphan purge release
  them (shared refs between clones survive).
- Paste runs through the DOM 'paste' event (`app.ingest.pasteExternal`):
  internal clipboard -> OS files -> URL text (a URL with one link or
  embed card selected re-points that card); Cmd+V in shortcuts.ts is
  intentionally inert. Cmd+Opt+V (paste styles) does not fire it.
- Debounced autosave via `App.scheduleSave`; hash routing `#/b/<id>`.
- Right-click an element opens its rail tools + More items as a menu
  at the pointer (`app.tools.contextMenu`); the rail stays the
  primary surface and bare canvas suppresses the browser menu.
- Perf invariants, guarded by test/perf.test.ts:
  - `CardView.update()` is O(card), never O(doc): member lists and
    board counts come from `CardCtx.members`/`cardCount` (BoardIndex),
    not `doc.elements` scans.
  - No layout reads inside `update()`/`sync()`: no `innerText`,
    `offset*` or `getBoundingClientRect`; cache displayed values like
    `dataset.shown`/`Row.shown` and write them from input handlers.
    Table grips rebuild only on a geometry signature.
  - Overlays cull like cards: pins, annotation svgs and label pills
    skip offscreen items against `vp.viewRect`; `coveredByCard` runs
    only for in-view candidates. Stroke bboxes are memoized via
    `strokesBBoxCached` (strokes swap identity on patch).
  - `App.render()` may run per frame and per keystroke: the layer's
    `sync(dirty)` updates only elements touched since the last pass
    (`App.dirtyEls` from store.onChange; `refreshCards` for non-element
    inputs like theme/board meta). Canvas-only changes (marquee) go
    through `renderScene()` and skip the DOM pass entirely.
- Table cells: `TableCell {text, html?, type?, alignH?, alignV?,
  color?}`; display formatting applies to text (number/currency/
  percent/datetime), checkbox cells bind a 0/1 text value. Cell rail
  tools act on the focused cell via `TableCard` methods; Opt+arrows
  insert rows/columns in-card. "View formula help" is dropped (no docs
  to link).

## Style rules

- No em dashes or en dashes anywhere: code, copy, docs, comments.
- No decorative separator dots in copy or titles (`·`, `•`, `●`);
  use plain punctuation or restructure the string.
- Original code, copy, and icons only. Match the behavior of
  comparable visual-board tools; never copy a third party's assets or
  text.
- Compact idiomatic TS; no comments unless the code is non-obvious.
- Budget: under 150KB JS gzip per chunk (currently ~131KB for the
  app chunk). `npm run sizecheck` gates it after `vite build`;
  editors, export writers, seed and non-en locales are lazy chunks.
- Dark mode: CSS vars on `body` flipped by `body.dark`; canvas colors
  from `theme.ts canvasColors()`; user card colors darken via
  `cardBg()` color-mix. UI scale is `--ui` on body; chrome font sizes
  are `calc(Npx * var(--ui))`, board-space sizes stay px.
- No AI attribution anywhere: no "Generated with", "Co-Authored-By",
  or tool references in commit messages, tags, PRs, code, or comments.
- Commit completed work without asking, split by concern (one logical
  change per commit); never push, tag, or open PRs unless asked.
  Subjects carry a conventional prefix (`feat:`/`fix:`/`refactor:`/
  `docs:`/`test:`/`chore:`/`ci:`/`perf:`), lowercase imperative after
  the colon, no scope, under 72 characters, with no trailers or
  boilerplate. Version bumps read `chore: release X.Y.Z`; merge and
  Dependabot commits keep their stock subjects.

## Session handoff

Long sessions degrade before they fail: context runs out, compaction
drops details, and fixes start thrashing. Hand off early instead of
pushing through.

Warn the user and write a handoff as soon as any of these show up:
- Compaction has fired, or the remaining context is clearly small.
- The same error or failing test survives two real fix attempts.
- You re-read files you just read, or new edits rework what you just
  wrote.
- You catch yourself guessing at code you have not read.
- The todo list no longer matches the work, or the request clearly
  needs more room than the session has left.

When that happens:
1. Say plainly what is degrading and recommend starting a new session.
2. Write the handoff to `HANDOFF.md` in the repo root without being
   asked, and say that you did. It is a working file, not docs: never
   commit it.
3. Keep it short and concrete: the goal in one line; what is done and
   how it was verified (typecheck, lint, test status); uncommitted
   files and work in flight; exact next steps; dead ends already
   tried; the verify commands; open questions only the user can
   answer.
4. A fresh session reads `HANDOFF.md` first when it exists, confirms
   the plan with the user, and deletes the file once its plan is done
   or clearly stale, so an old handoff never misleads.
