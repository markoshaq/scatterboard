# Scatterboard

Local-first infinite-canvas planning board in the visual-board
tradition, with original code, copy, art, and name. MIT.
Vanilla TypeScript + Vite. No frameworks, no UI libraries, no network
calls; fully offline.

## Commands

- `npm run dev`: Vite dev server
- `npm run build`: static build to `dist/` (deployable as-is)
- `npm run typecheck`: `tsc --noEmit`; must pass before finishing work
- `npm test`: `vitest run`; unit tests live in `test/`
- `npm run preview`: serve `dist/`
- `npm run agent:setup`: install the scatterboard MCP bridge for repo
  development. Run this when asked to "install the scatterboard/agent
  MCP". It installs `bridge/` deps and writes `mcpServers.scatterboard`
  (node + absolute agent.mjs path) to the Devin user config, Windsurf
  `mcp_config.json` and `.devin/config.local.json`. IDE-embedded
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
(`__app.selectOnly(id)`, `__app.store.doc`, `__app.vp`).

## Layout

- `src/state/`
  - `schema.ts`: Doc {boards, elements, labels, trash,
    templates, seq},
    Element, Label, Comment, TrashEntry, factories, `UNSORTED` sentinel,
    `migrateDoc` (defaults for fields added after persisted v1). Board
    `presentOpts` holds the three presentation toggles (mutated directly
    like board.position, no undo). `TodoItem.recur`/`spawned` back
    repeating dues (see `recur.ts`), `LineDoc.route` picks
    straight/elbow. `ImageDoc` carries `natW`/`natH`
    (stored blob pixel size, written at
    ingest) and optional `strokes` in that natural space; crop/rotate/
    flip, background removal and replace bake a NEW blob and drop
    strokes (replace/crop) or keep them (background, same dims).
  - `sane.ts`: import/dispatch content validation, `isSafeUrl`,
    `CONTENT_KEY`, `saneContent` (per-type shape check, one key
    matching the element type).
  - `actions.ts`: typed Action union + `applyAction` auto-inverse.
    `ElementPatch`/`BoardPatch` allow explicit `undefined` to clear
    optional fields.
  - `store.ts`: undo/redo stacks, `beginGroup`/`endGroup` for drags and
    edit sessions, patch coalescing.
  - `clipboard.ts`: in-memory element snapshot for cut/copy/paste;
    copy also mirrors plain text to the OS clipboard.
  - `clone.ts`: `remapElements`, the shared fresh-id clone path used
    by paste/duplicate/Opt+drag and template instantiation.
  - `templates.ts`: Template snapshots {id, name, board, elements,
    labels}, 4 builtin presets, `snapshotTemplate`,
    `instantiateActions`.
  - `recur.ts`: `doneWithRecur` checks a repeating to-do item off and
    spawns its next occurrence as a successor item (RecurRule
    {f: day|week|month|year, n}; `spawned` links it back so a
    re-check never stacks a second successor; monthly/yearly clamp
    to month length, unknown freq degrades to daily).
- `src/canvas/`: `viewport` (one board-space transform; button/shortcut
  zooms tween via `animateTo` while wheel/pinch/drag stay instant and
  cancel it, `snapTo`/`fitTarget` serve instant paths like print fit),
  `renderer`
  (Canvas2D: grid, lines, marquee, selection outlines, guides), `input`
  (pointer gestures), `lines` (resolve/hit/midpoint), `snap`, `hit`.
- `src/cards/`: `layer.ts` (view registry, `rectOf`/`heightOf`,
  viewport culling; stamps `.card-in` only on elements new to the doc,
  so creates/pastes pop while boot, board switches, undo and culled
  remounts stay silent), `factory.ts` (type -> CardView), `measure.ts`
  (pre-mount height estimates per type, co-located with the card DOM
  they approximate), `boardindex.ts` (rev-keyed member/count index),
  one file per card type. `CardView`/`CardEvents` interfaces live in `note.ts`.
  `beginEdit(pos?, field?)` takes a field name ('title'/'caption'/'url')
  on multi-field cards; `onEditField` requests a session. `link.ts`
  covers both 'link' and 'embed' (audio/map/video) elements.
  `document.ts` has icon/detail display modes; `sketch.ts` renders
  strokes via svg viewBox. `image.ts` renders draw-on strokes the same
  way (`.im-ink`, viewBox = ImageDoc.natW/natH). `annotation` elements
  have no card view; `ui/annotations.ts` renders them as svg paths
  seated inside `.cards` by el.z (host fallback = topmost).
  `table.ts` is the cell-grid card: cell focus lives in the view
  (`cellFocused()` drives the rail via `App.editingEl`; `onCellFocus`
  requests a re-render); the column-resize/reorder grip strip lives in
  `table/grips.ts` and the `=` formula autocomplete in `table/fxpop.ts`
  (both mount only while editing, against the `GripHost`/`FxHost`
  slices of the card). `formula.ts` evaluates `=NAME(args)` cell
  text (6 functions, A1 refs/ranges, errors render raw).
  `table/csv.ts` parses/serializes CSV (1MB/10k-cell caps,
  `csvToTableDoc` builds a table from a dropped file) and
  `sortTableRows` backs the cell menu's column sort.
- `src/draw/`: `strokes.ts` (path/hit/bbox/serialize + file download),
  `pad.ts` `DrawPad` shared pen/select/eraser session: floating
  toolbar, stroke-level undo/redo, V/E/C/X/1-4 keys. `PadMount.viewBox`
  scales the svg when stroke space is not css pixels.
- `src/editor/`: `shell.ts` scrim (z-40, under tool-pop), `doceditor.ts`
  document editor (title + note-text surface + tool strip + export),
  `draweditors.ts` sketch editor (600x450 pad) and board draw mode,
  `imgeditor.ts` image editor shell: mode chips
  {Draw on, Edit, Background} at `#/e/<id>?editing-drawing|editing|
  editing-background`, chips swap the hash and `setMode` re-mounts the
  body (`imgmode.ts` maps mode <-> hash param); the three modes live in
  `img/`: `drawmode.ts` (DrawPad over the bitmap in natural pixel
  space), `editmode.ts` (crop/rotate/flip canvas preview),
  `bgmode.ts` (background-removal checkerboard), `shared.ts`
  (stage sizing, toolbar builders, `bakeAndPatch`), `types.ts`
  (`ImgEditorCtx`, `ImgModeCtx`);
  `export.ts` html -> markdown/plaintext. Route `#/e/<id>` mounts
  them via `App.applyRoute`; Esc/back exits, document edits live-commit
  inside one store group, sketch/image saves land as one content patch.
  `imgops.ts` holds the raster ops shared by the image editor and
  More's Crop Image to Fit Dot Grid: `oriented` (rotate CCW/flip),
  `cropImage`, `removeBackground` (edge flood-fill cutout,
  client-side), `loadBitmap`, `canvasBlob`.
- `src/ui/`:
  - `toolbar.ts` shared `mkToolbarBtn(bar, icon, label, onClick)` for
    the draw pad and image editor toolbars.
  - `rail.ts` contextual left rail: 'create' / 'tools' / 'edit' modes,
    driven by `TOOL_DEFS` + `SINGLE_TOOLS`/`EDIT_TOOLS` + `toolsFor`;
    Trash pinned bottom (deletes the card while editing, drag target)
    plus the board-accent colour well. At <=720px (`mobileShell()` in
    util.ts) the rail becomes a bottom bar: the palette collapses to a
    '+' button that opens a `.pal-grid` sheet, pref-gated undo/redo
    join the idle row, and the bar lifts with --vvh to sit above the
    on-screen keyboard.
  - `richtext.ts` execCommand-based ops over the single contenteditable
    surface: block styles, marks, lists, colours, inline code, links,
    markdown autoformat, `richKeydown`, `isBlankSurface`.
  - `popup.ts` anchored tool popups (one open, Esc/outside-down close;
    under `mobileShell()` every popup docks as a `.sheet` bottom sheet
    and skips place()); `sheetGrab(node, dismiss)` mounts the shared
    pull-to-dismiss strip; `outro(node)` is the shared exit: stamp
    `.out`, let the closing animation in `styles/motion.css` run, then
    remove. Popups, panels, scrims and the due picker all close through
    it. `toolpopups.ts` colour/labels/reactions/menu/
    text-style/link builders + `openViewMenu` (topbar View menu: Present
    entry, per-board dot-grid toggle, presentation toggles, Fit board)
    + `openMobileMenu` (the phone topbar overflow), `duepopup.ts` the
    due-date picker incl. the Repeat row for recurring dues (builds
    its own node but shares the same dismiss + sheet helpers).
  - `panel.ts` slide-over chrome shared by Unsorted/Trash/Search/
    Boards/Due/Snapshots (`openSearchPanel` in `search.ts`, `boards.ts`
    the boards/projects panel listing the board tree via `openPanel`,
    with a Recently viewed jump list above it; `duepanel.ts` lists
    every dated open to-do item across boards and exports
    `dueSoonCount` for the topbar chip; `snapshotpanel.ts` is the
    version-history list with per-row Browse/restore/delete;
    `snapbrowse.ts` opens a snapshot's board tree read-only and can
    restore one board or one card from it).
  - `boardicons.ts` the board-icon glyph set (~60) + keyword tags,
    `mountBoardIcon` renders 'g:'/'c:'/'e:'/'b:' icon values.
  - `iconpicker.ts` board icon popup (search, Recommended,
    Letters & numbers, Upload an image, clear).
  - `newboard.ts` new-board template picker (empty, presets, saved
    templates with inline rename + delete).
  - `minimap.ts` corner minimap: shrunken card-extents view with the
    viewport outlined, click/drag pans the board; pref `minimap` +
    View > Minimap toggle, hidden while presenting.
  - `settings.ts` settings popup {theme incl. System, language incl.
    Auto, UI scale, canvas prefs, formatting incl. due reminders,
    toolbar-palette editor, templates, folder backup + Export a
    backup, Version history row, Privacy group incl. Encrypt
    workspace/Lock now/Remove encryption} + `openAboutPopup`
    (Help > About: `__APP_VERSION__`, storage meter, source link); `theme.ts` light/dark/system state
    (unset follows the OS, `systemDark()`), `canvasColors()`,
    `cardBg()`, `setUiScale`. `toast.ts` also has `hint()` (dismissible) and
    `choice()` (one action + dismiss); every removal fades via `.out`
    (`dismissEl`: controls drop out immediately, the shell lingers to
    fade). `locale.ts` (src root) holds number/
    currency/date formatting prefs (browserLang + currency) read by
    table cells. `capture.ts` is the quick-capture popup (text ->
    Unsorted note). Language switches persist + reload; strings.ts
    bootLang() reads the saved pref, else the browser language list,
    before module-level label tables are captured.
  - `chips.ts` label/reaction chips overlay, `pins.ts` comment pins
    (both seated into `.cards` after their card to honour el.z; member
    anchors stay in the host),
    `shortcutpanel.ts` `/` modal, `topbar.ts` crumbs/zoom/unsorted
    chip/due chip/Export + View + Help menus (the trailing controls
    collapse to a '...' overflow on <=720px; the zoombar hides there
    too),
    `icons.ts` all SVG icon strings, `util.ts` `dragGhost`/`mobileShell`,
    `encryptpop.ts` the Encrypt workspace/Remove encryption
    passphrase prompt (warn + export-first on enable),
    `lockscreen.ts` `waitForUnlock`, the full-screen unlock gate
    boot parks on while the workspace is sealed.
    `shortcuts.ts` is the global
    keydown map (modal surfaces own their keys): card roots are
    tabindex -1 role=group, an arrow key with no selection runs
    `App.stepCard(0)` (nearest to view centre), Tab/Shift+Tab steps
    cards in reading order, Enter begins the edit, and while
    presenting plain arrows run `present.step` (Shift+arrow still
    nudges); `palette.ts` is the Cmd+K command palette (centered
    modal, sheet on phones): fuzzy board match with crumb-path
    context, card hits via `searchDoc`, and the declarative command
    registry in `app/commands.ts`; mutating commands drop out while
    presenting with 'prevent editing' on; `unfurl.ts` is the
    link-preview fetch through api.allorigins.win, the only fetch in
    the codebase besides embed iframes. Embed cards fetch their page
    title without the unfurl pref; link cards only with it.
- `src/ingest/files.ts`: file/image ingest + paste parsing + `fmtSize`;
  dropped/pasted .csv files become table cards via `cards/table/csv.ts`.
- `src/net/embeds.ts`: provider URL -> iframe src parsing (YouTube/Vimeo/
  Spotify/SoundCloud/Maps; no fetch) plus `urlTitle` (URL-derived
  titles, no fetch).
- `src/lang/`: lazy locale tables (de/es/fr/pt) loaded by
  `strings.loadLang`; en lives inline in strings.ts.
- `src/export/`: board-level export writers, all client-side:
  `boardpng.ts` raster (offscreen CardsLayer mounts every card, svg
  foreignObject snapshot via a data-URL image; blob: svg URLs taint
  the canvas in Chrome/Safari, data: does not; Canvas2D rect+text
  fallback when the snapshot refuses), `pdf.ts` minimal one-page
  JPEG PDF writer, `linear.ts` reading-order serializer (md/txt/
  word-html), `boardio.ts` subtree export + re-id import actions,
  `zip.ts` store-only archive, `menu.ts` the topbar Export popup,
  `download.ts` blob download/slug/dedup-name helpers. Doc-local
  export stays in `editor/export.ts`.
- `src/persist/`: `storage.ts` `StorageAdapter`/`DocStorage`/
  `PersistedWorkspace` (version 1, additive fields only; `prefs`
  threads through `App.saveNow`), `local.ts` localStorage impl,
  `sqlite.ts` sqlite-wasm OPFS-SAHPool adapter (custom worker1
  promiser, vendored `public/jswasm/` worker + wasm, `json.worker.ts`
  off-thread JSON codec for the workspace payload, localStorage
  is the first-boot migration source and fallback),
  `blobs.ts` IndexedDB blob store {blobRef -> Blob} + objectURL cache +
  orphan purge; `blobRefsInDoc` covers elements, trash, board icons
  and template elements. `kv.ts` is a small IndexedDB key-value store
  for non-doc data (the folder-backup handle, workspace snapshots),
  `syncdir.ts` mirrors workspace.json + a media/ folder into a picked
  directory over File System Access (Chrome-family only),
  `snapshots.ts` keeps named workspace snapshots outside the doc
  (`snap:` keys in kv, capped at 15, automatic ones prune first),
  `crypto.ts` is the passphrase box (PBKDF2 600k -> AES-GCM
  `CryptoBox` {seal,open}, enc meta {salt,iters,verify}, sealed-blob
  helpers; `rekeyBlobs`/`rekeySnapshots` re-encrypt on passphrase
  change or removal) and `envelope.ts` wraps adapter reads/writes:
  `pack`/`unpack` the workspace JSON through the box, `locked()` +
  `LockedError` gate boot until `waitForUnlock` resolves, and
  `tabs.ts` BroadcastChannel-announces each save so a second open tab
  pulls the newer workspace instead of silently overwriting it.
  All storage ids are `scatterboard:*`; the
  remaining `planboard:*` literals exist only for the one-time
  copy-forward from pre-rename installs. `scatterboard:lang` and
  `scatterboard:theme` mirror explicit prefs so boot can resolve
  them synchronously; unset means follow the browser/OS.
- `src/app.ts`: wiring: selection state (`sel`/`filterIds`), drag
  gestures entry points, canvas
  overlays (chips/pins/label pills/connect handle), render loop,
  autosave. Two screen-space helpers sit in `.viewport` beside the
  canvases: `.board-empty` (shown while a board has no cards) and a
  `.vh` live region that announces `stepCard` landings (type +
  snippet); the corner minimap mounts there too.
  Collaborators live in `src/app/`: `editing.ts` (edit
  sessions, text commits, sync groups, helper offers, link/embed
  enrich), `deletion.ts` (delete cascade/detach/sweep policy +
  deleteSelection), `comments.ts` (comment threads + addCommentTo),
  `tools.ts` (rail tool dispatch table + context menu + More/cell
  menu builders; the ops they dispatch onto live in `cardops.ts`,
  `converts.ts`, `labels.ts`, `boards.ts`),
  `panels.ts` (panel chrome + lifecycle, unsorted/search/due
  panels, unsorted sort, route filters, jump-to-hit, row widgets),
  `trash.ts` (trash restore/delete ops single+all+bulk, bulk
  selection + action bar, day-grouped row render),
  `boards.ts` (board tree rows/collapse/crumb jump menu, cascade
  delete, project + board-card placement, shortcuts, templates,
  icons), `labels.ts` (label + reaction ops over the selection),
  `cardops.ts` (lock/z-order/align/distribute/connect, line
  markers/dash/weight/route, swatch value + link/embed preview
  toggles), `converts.ts` (column->board, note<->document,
  annotation->sketch, annotation SVG download),
  `gestures.ts` (card drag/drop, member reorder, trash + column
  drop hints, resize, pan, overlap push, pointer tracking),
  `linegestures.ts` (line body/endpoint drags + connect handle;
  shares Gestures.trackGesture), `export.ts` (PNG/PDF/
  linear/zip/JSON export + import + selection raster to clipboard),
  `syncdir.ts` (FolderSync: stored directory handle, post-save mirror
  write, boot-time newer-backup restore offer, backup-reminder nag),
  `reminders.ts` (`Reminders`: 60s ticker over `collectDue`, fires
  in-app hints for dated items, timed at their time and date-only at
  9am; pref `reminders`),
  `overlays.ts` (label pills, chips,
  pins, annotation seating, column member line spans, connect handle,
  coveredByCard), `persistence.ts` (`Saver`: saveTail write queue,
  debounce, save chip, tab-sync foreign-save handling, flush,
  external writes, reset-all), `present.ts` (present mode:
  lockedView, enter/exit, presentOpts, dims, View menu, presentStep),
  `prefs.ts` (`Preferences`: applyPrefs, theme/scale, Settings/Help/
  Agent popups, encryption transitions, snapshots, welcomeHint),
  `ingest.ts` (file picker/drop ingest, columnAt, image replace +
  crop-to-grid, pasteExternal + link repoint), `clipboard.ts`
  (copy/cut/paste, pasteStyles, duplicate, cloneForDrag),
  `commands.ts` (declarative Cmd+K command registry + fuzzyScore),
  `selection.ts` (selectOnly/toggleSelect/setSelection/clearSelection/
  selectAll/marqueeSelect, selectedEls/movableCards, stepCard/nudge
  keyboard nav, marquee state), `view.ts` (applyTransform,
  fitView/fitSelection/fitInsets, viewCenter, centerOn, toggleGrid),
  `creation.ts` (stampBoardColor, createNoteAt/createFromRail/
  chainCreate, quick-capture popup, AUTO_EDIT_TYPES),
  `routing.ts` (hash routing: openBoard/applyRoute, element editor +
  board draw mode mount/exit, crumbs/navUp/cardDblClick, boardUrl,
  overlay state).
  Collaborators reach App internals via
  an `App` back-reference; outside callers (shortcuts, canvas input,
  agent, boot) call collaborators directly (`app.panels.openSearch()`,
  `app.gestures.startPan(e)`, `app.routing.openBoard(id)`, ...) instead
  of through App shims, and App keeps only its own concerns: selection
  state, the viewport transform, the render loop, and the central
  `lockedView`/`scheduleSave` gates.
- `src/main.ts` + `src/boot.ts`: entry. main.ts loads the boot locale
  (`strings.loadLang`) before importing boot so module-level label
  tables capture the right strings, then registers `sw.js` in prod
  only (`?v=__BUILD_ID__` busts the runtime cache per deploy). boot.ts
  runs `migrateStorageKeys`, picks the adapter (sqlite OPFS else
  localStorage), loads/seeds/migrates the doc, mounts App, and applies
  the initial `#/b/`/`#/e/` route; a sealed workspace parks on the
  `lockscreen` gate first. `window.__app` is dev-only. Boot
  also writes the daily automatic snapshot and re-attaches the
  folder-backup handle (offering a restore when the mirror is newer). PWA
  entry params consumed at boot: `?share=1` (manifest share_target;
  url/text/title files a note into Unsorted via `App.fileCaptured`),
  `?capture=1` and `?newboard=1` (manifest shortcuts). index.html
  paints a `#boot-load` dot pulse until App mounts and removes it,
  and carries a meta CSP (self + inline boot script, wasm-eval and a
  worker for sqlite, https iframes for embeds, blob: card images,
  allorigins + localhost ws connects).
  `styles/print.css` hides chrome for window.print; App fits the board
  on `beforeprint` and restores the view on `afterprint`.
- `src/dev/seed.ts`: first-run welcome board + `seedPerfDoc(n)`
  profiling doc (dev-only `?seed=N`).
- `src/agent/` (lazy chunk, loaded by boot on `?do=`/`?agent=`/`?port=`/
  `prefs.agent` or by the settings toggle; `?agent=` carries the
  pairing token and `?port=` a non-default bridge port, both
  confirm-first): `api.ts`
  `createAgentApi(app)` plans and dispatches commands through per-domain
  handler modules (`cmdread.ts` boards/state/labels/search/elements/get,
  `cmdmutate.ts` create/patch/remove/connect/trash/restore,
  `cmdview.ts` select/view/present/prefs,
  `cmdio.ts` snapshot/upload/export/import/unfurl,
  `cmdworkspace.ts` templates/snapshots, `cmdctx.ts` the shared
  `CmdCtx` context, `host.ts` the structural `AgentHost` interface);
  commands plan-validate first, then run inside one store group
  (abort = endGroup + undo + future cleared; nested batches join the
  outer group). `MUTATING` gates the presenting lock, `URL_SAFE` the
  commands a `?do=` link may run unconfirmed; anything else asks via a
  toast choice. Link/embed urls are scheme-checked (`isSafeUrl`),
  dispatch content is shape-checked per type (`saneContent` in
  state/sane.ts, shared with boardio import), create ids may not collide,
  and column parents must live on the element's board. `build.ts`
  turns the friendly create/patch props into elements
  (`mergeContent`/`buildElement`); `vaction.ts` validates raw dispatch
  payloads (`vAction`, the cross-board move fixups and the run-time
  id-collision recheck). `validate.ts`
  `AgentError {code,message}` + field/ref/
  shape checks; `cmdurl.ts` `?do=<base64url JSON>` one-shot command
  lists; `client.ts` persistent `ws://127.0.0.1` session (token pair,
  stored-key reconnect, backoff, serialized requests,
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
- `src/ui/sanitize.ts`: whitelist HTML scrubber applied to richtext
  fields on JSON import (note/heading/document/table cells).
  `presenting` body class hides chrome (DOM stays mounted), `dims()`
  drives the Focus-on-selected opacity pass over cards/lines/chips/
  annos, `lockedView()` (presenting + prevent-editing) is the single
  guard every mutation entry point checks.
- `src/strings.ts`: all user-facing copy (i18n table) + date helpers.

## Conventions

- One board-space transform: `.doc` inside `.viewport`; Canvas2D for
  grid/lines/marquee/selection chrome, absolutely positioned DOM for
  cards and editing. Cards stay CSS-crisp at all zooms.
- Every mutation is a typed action through `store.dispatch`; use
  `batch` for multi-element gestures so they undo as one entry.
- Overlay hosts live in `docEl` (`.line-labels`, `.card-chips`,
  `.comment-pins`, `.connect-handle`) and are re-synced in
  `App.render()`; keep `pointer-events: none` unless interactive.
  Overlay nodes that must honour `el.z` (chips, pins, anno svgs) get
  seated inside `.cards` right after/before a card node rather than
  staying in the host. DOM hit affordances (resize handle, connect
  handle, pins, table grips) counter-scale via `calc(Npx * var(--iz))`
  so targets stay constant screen px; `--iz` is set on `.doc` in
  `App.applyTransform`. Overlay anchors occluded by a card hide via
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
- Paste runs through the DOM 'paste' event (`App.pasteExternal`):
  internal clipboard -> OS files -> URL text (a URL with one link or
  embed card selected re-points that card); Cmd+V in shortcuts.ts is
  intentionally inert. Cmd+Opt+V (paste styles) does not fire it.
- Debounced autosave via `App.scheduleSave`; hash routing `#/b/<id>`.
- Right-click an element opens its rail tools + More items as a menu
  at the pointer (`RailTools.contextMenu`); the rail stays the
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
- Original code, copy, and icons only. Match the behaviour of
  comparable visual-board tools; never copy a third party's assets or
  text.
- Compact idiomatic TS; no comments unless the code is non-obvious.
- Budget: under 150KB JS gzip per chunk (currently ~129KB for the
  app chunk). `npm run sizecheck` gates it after `vite build`;
  editors, export writers, seed and non-en locales are lazy chunks.
- Dark mode: CSS vars on `body` flipped by `body.dark`; canvas colors
  from `theme.ts canvasColors()`; user card colours darken via
  `cardBg()` color-mix. UI scale is `--ui` on body; chrome font sizes
  are `calc(Npx * var(--ui))`, board-space sizes stay px.
- No AI attribution anywhere: no "Generated with", "Co-Authored-By",
  or tool references in commit messages, tags, PRs, code, or comments.
- Commit only when the user asks. Commit messages use a short
  imperative subject, no trailers, no boilerplate.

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
