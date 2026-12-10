# Codebase tour

A bottom-up read of how Scatterboard works, for learning the code.
Each section says what a piece does, how it works mechanically, and
where the code lives. Read top to bottom once; afterwards use section
12 to jump to whatever you want to change.

```
index.html -> main.ts -> strings (locale) -> boot.ts
                                        |
              adapter (sqlite/localStorage) -> Store(doc) -> App
                                        |
   canvas/input -> gestures -> store.dispatch -> store.onChange
                                        |
              App.render -> layer.sync (DOM cards) + renderer (canvas)
                                        |
              Saver -> adapter.save (+ blobs/kv in IndexedDB)
```

## 1. Tech stack

Vanilla TypeScript, bundled by Vite 7, zero runtime dependencies.
Everything you see is hand-rolled: icons are .svg files under
`src/ui/icons/` and `src/ui/boardicons/`, imported `?raw` as strings
and injected via innerHTML (`icons/index.ts` exports `ICONS` +
`typeIcon`, `boardicons.ts` adds keyword tags + `mountBoardIcon`),
rich text is contenteditable +
`document.execCommand` (`src/ui/richtext.ts`), CSV parse/serialize is
`src/cards/table/csv.ts`, the ZIP writer is store-only
(`src/export/zip.ts`), the PDF writer emits a one-page JPEG
(`src/export/pdf.ts`), and sqlite is vendored wasm in `public/jswasm/`.

Tooling (all devDependencies in `package.json`, none ship to users):

- `tsc --noEmit`, strict: `exactOptionalPropertyTypes` and
  `noUncheckedIndexedAccess` are on, so optional fields and array
  indexing behave honestly.
- Biome for lint + format (`npm run lint` = `biome ci`).
- Vitest + happy-dom for tests in `test/`; `test/helpers/fakeidb.ts`
  fakes IndexedDB.
- `vite.config.ts` also holds the coverage thresholds: global 45%
  lines plus per-path floors for `state` (80), `persist` (70),
  `agent` (70), `app` (40), `cards` (50, with tighter floors on
  `cards/table`), `canvas` (55), `editor` (30), `export` (65),
  `ingest` (50), `ui` (20).
- `npm run build` runs `prebuild` (typecheck + tests) then
  `scripts/check-size.mjs`, which enforces ~150KB gzip per chunk.
- `public/sw.js` is the production service worker: precaches the
  shell, walks hashed chunk names out of fetched JS/CSS to warm the
  rest, network-first for navigations, cache-first for assets. The
  `?v=__BUILD_ID__` registration URL busts the cache per deploy.
- `index.html` carries the CSP meta (self + hash-pinned inline theme
  script + wasm-eval + https iframes + blob: images + allorigins and
  localhost ws), the `#boot-load` pulse, and the theme boot script
  that reads `scatterboard:theme` before first paint.

## 2. From page load to first paint

`index.html` loads `/src/main.ts`. `main.ts` does three things in
order, and the order matters:

1. `initInstallCapture()` grabs `beforeinstallprompt` early.
2. `await loadLang(bootLang())` loads the locale table BEFORE the app
   modules import, because several modules capture `t()` output in
   module-level constants (label tables, placeholders). This is why
   `boot` is a dynamic `import()`.
3. `await import("./boot")` then `boot()`. In production only, it also
   registers `sw.js` after `load`.

`src/boot.ts` `boot()` is the whole startup sequence:

1. `migrateStorageKeys()` copies pre-rename `planboard:*` localStorage
   keys to `scatterboard:*` (`src/persist/local.ts`).
2. `new LocalStorageAdapter()` always; `SqliteAdapter.create(local)`
   tries the real store (sqlite-wasm worker on OPFS) and returns null
   on failure, leaving localStorage as fallback.
3. `adapter.locked()` -> `waitForUnlock` gate if the workspace is
   encrypted (`src/ui/lockscreen.ts`).
4. `adapter.load()` -> `PersistedWorkspace {version, doc, savedAt,
   prefs}`. Corrupt payloads are quarantined (`adapter.corrupt()`) and
   offered as a JSON rescue download. Fresh doc -> lazy `seedDoc()`;
   dev `?seed=N` -> `seedPerfDoc`.
5. `new Store(doc)`, `new App(root, store, adapter)`. App's constructor
   builds the whole UI skeleton (see section 7) and wires
   `store.onChange`.
6. Daily snapshot check, folder-backup init, reminders init, prefs
   applied, crash handlers (`error`/`unhandledrejection` -> flush +
   reload offer).
7. Route resolution: `#/e/<id>` pushes a synthetic `#/b/` entry then
   opens the editor; else `#/b/<id>` from the hash, `adapter.lastBoard()`,
   or `survivingBoard(doc)`.
8. Lazy agent chunk if `?do=`/`?agent=`/`?port=`/`prefs.agent`; PWA
   params `?share=1 ?capture=1 ?newboard=1` are consumed and stripped.

## 3. The data model

Everything lives in `src/state/schema.ts`. One `Doc`:

```ts
interface Doc {
  boards: Record<ID, Board>;
  elements: Record<ID, Element>;
  labels: Record<ID, Label>;
  trash: Record<ID, TrashEntry>;
  templates: Record<ID, Template>;
  seq: number; // z counter
}
```

`Element` is the universal card: `id, boardId, type, parentId, x, y,
w?, z, locked, color?, anchorId?, syncGroup?, content, labels,
reactions?, createdAt, modifiedAt, unsortedAt?`. `content` is a
discriminated union `TypeContent`: one `{ note: {...} }`-style key
per element type (16 types; `line` and `annotation` are elements with
content but no card view). `parentId` is the hierarchy:
`null` = on the board canvas, a column id = stacked member,
`'unsorted'` (the `UNSORTED` sentinel) = filed in the inbox.
`anchorId` marks comments pinned to another element. `boardId` says
which board owns it, so elements of nested boards coexist in one flat
map.

Helpers at the bottom of schema.ts: `uid()`, `createBoard`,
`createNote`/`createColumn`/`createTodo`/etc. factories (each calls
`baseElement`, which assigns `z` via `nextZ(doc)`, a sanctioned
direct `doc.seq` mutation that is never undone), `migrateDoc` (fills defaults
for fields added after v1, deletes the removed `comments` record),
`hasAncestor` (cycle-guarded parent walk), `survivingBoard` (fallback
when a board id dies), `EDITOR_TYPES` (`document`, `sketch`, `image`
get `#/e/` routes), and per-type doc accessors like `noteText`,
`linkDoc`, `embedDoc`, `tableDoc`, `lineDoc`.

`BoardIndex` (`src/cards/boardindex.ts`) is the read model: a
rev-keyed cache rebuilt only when `store.rev` or the open board
changes. It buckets elements into canvas elements (`els`), lines,
`byParent` member lists, and per-board counts, all z-sorted. Views and
geometry query it instead of scanning `doc.elements`, which is what
keeps render O(visible) instead of O(doc).

## 4. State and undo

Two files: `src/state/actions.ts` and `src/state/store.ts`.

`Action` is a closed union: `element.create/delete/patch`,
`board.*`, `label.*`, `trash.add/remove`, `template.*`, and `batch`.
Patches are partials where explicit `undefined` clears a field.

`applyAction(doc, action, change)` mutates the doc in place and returns
the inverse `Action` (a `batch` of inverses in reverse order for
batches), while filling a `Change` record of touched id sets
(`elements`, `boards`, `deleted`, `labels`, `trash`, `templates`,
`replay`). No-op applies (patch a missing element, create on a live
id) return an empty batch and produce no change. Side details handled
inside: `unsortedAt` stamps on entering/leaving Unsorted and rides the
inverse so undo restores it; `modifiedAt` stamps on every patch and
rides the inverse too.

`Store` (`store.ts`) owns `doc`, `rev` (bumped per emit), the undo
`past` / redo `future` stacks (capped at 200), and group state:

- `dispatch(a)` outside a group pushes `{undo, redo}` and drops
  `future`. Inside `beginGroup`/`endGroup` it absorbs into the open
  group instead, coalescing consecutive patches on the same element
  (`coalesceKey`/`mergePatch`) so a drag's hundreds of moves become one
  history entry.
- Groups nest via `groupDepth`; `tag` separates owners (agent batches
  tag their group, foreign dispatches stay standalone, and
  `foreignDepth` stops a foreign `endGroup` closing the owner's group).
- `undo()`/`redo()` replay stored actions directly (not via dispatch)
  and queue the opposite entry *before* emitting; `futureFloor`
  protects the redo entry when a listener flushes an edit group
  mid-emit.
- `clearFuture()` drops redo without dispatch (agent abort path).

`onChange` listeners get the `Change`. Exactly one listener matters
structurally: `App`'s in `app.ts`, which turns changes into dirty
ids, save scheduling, and render requests.

## 5. The canvas

`src/canvas/` is everything that is not a card.

- `viewport.ts` `Viewport`: the single board-space transform `{x, y,
  z}` mapping board units to screen px. `toBoard`/`toScreen` are the
  only conversions; `viewRect(margin)` gives the visible board rect
  (culling); `zoomAt` anchors zoom at a screen point; `animateTo`
  tweens (ease-out cubic, ~190ms, respects reduced-motion) for
  button/shortcut zooms while `panBy`/`zoomAt`/`snapTo` stay instant
  and cancel the tween; the pointer always wins. `snapshot`/`restore`
  persist per-board camera; `restore` rejects non-finite values.
- `renderer.ts` `Renderer`: two stacked canvases. `.board-canvas`
  sits under `.doc` (grid, lines, marquee, guides, outlines for culled
  selections); `.board-chrome` sits above `.doc` (endpoint handles,
  drag chrome) so it paints over cards. `setScene(Scene)` queues one
  rAF draw; the scene is `{grid, marquee, guides, guideAlpha,
  outlines, lines, draft}` assembled by `App.pushScene()`. Drawing is
  board-space via `setTransform(d*z, ..., d*x, d*y)`; the dot grid is
  a cached pattern tile, DPR capped at 2.
- `lines.ts`: connector geometry. `resolveLine` turns a line element's
  `from`/`to` `LineEnd`s into screen-ready points: attached ends snap
  to the nearest edge midpoint of the target card's rect (`rectOf`
  callback), free ends use stored coords; `route: "elbow"` produces
  the bent path. `hitLines`/`linePath`/`midpoint` serve hit-testing and
  label placement.
- `snap.ts` `snapDelta`: drag snapping (card-edge and midpoint
  alignment within 8 board px plus grid snap); returns delta + guide
  segments for the renderer.
- `hit.ts`: pure geometry helpers: `pointInRect`, `rectsIntersect`,
  `normRect`, `unionRect`, `clipSeg` (Liang-Barsky segment-rect clip
  for line hit tests).
- `input.ts` `attachPointer`: the whole pointer pipeline (section 7.4).

## 6. Cards

`src/cards/` turns elements into DOM.

- `layer.ts` `CardsLayer`: owns `.cards` div, the `views` map
  (mounted top-level views), `flat` map (includes column members),
  `heights` (ResizeObserver-measured), `rects`/`rectOf`/`heightOf`
  caches, and `BoardIndex`. `sync(selection, editingId, locked,
  dirty?)` is called every render: computes the wanted set (viewport +
  `CULL_PAD`, editing ancestor chain, `pin`ned present targets,
  `playing` embeds), destroys/mounts views, calls `update(el)` only
  on dirty ids (member edits propagate to ancestors; column member-set
  changes caught by signature diff), and repaints z-order by moving
  `.card` nodes only (seated overlays keep their interleaved spots;
  moving a card steals focus, so it's skipped when position is
  already right). `rectOf` handles special cases: lines via
  `resolveLine`, anchored comments as pin rects, column members
  stacked inside `.col-body`. `markExits` gives user-deleted cards a
  `.card-out` animation; `.card-in` birth pop only fires for element
  ids new to the doc (boot/undo/remounts stay silent).
- `factory.ts` `createCard`: `el.type` switch -> concrete view class;
  `line`/`annotation` throw (no card view). Also `cardAriaLabel`.
- `note.ts`: the `CardView` interface (`id`, `node`, `update(el)`,
  `setSelected`, `setHandle`, `beginEdit`/`endEdit`, `editing`,
  optional `readHtml`/`editSurface`/`findView`/`playing`/`syncInner`,
  `destroy`. `CardEvents` is the upward channel: text commits, patches
  (dispatched straight to `store`), measure callbacks, and `chrome`
  requests (popups/toasts via `app/cardchrome.ts`). One file per card
  type implements it: `note`, `todo`, `heading`, `column`, `board`,
  `swatch`, `comment`, `link` (link+embed), `image`, `file`,
  `document`, `sketch`, `table` (+ `table/csv.ts`, `table/grips.ts`,
  `table/fxpop.ts`, `formula.ts`).
- `caps.ts`: capability interfaces + `as*` probes
  (`TableEditing`, `TodoEditing`, `ColumnOverlay`) so `app/` can call
  card-specific methods without `instanceof` on concrete classes.
- `measure.ts`: pre-mount height estimates per type, mirroring the
  CSS metrics (column head/body geometry constants live here too).
- `boardindex.ts`: see section 3.

## 7. The App object and input

`src/app.ts` `App` is the hub. It owns: `store`, `adapter`, `vp`,
`renderer`, `layer`, `sel` (selection set), `editingId`, `filterIds`,
`dirtyEls`, `draft`/`endDraft` (line drags), `pointerClient`,
`presenting`, `prefs`, and ~26 collaborator instances
(`editing`, `tools`, `panels`, `trash`, `boards`, `labels`,
`cardops`, `converts`, `gestures`, `linegestures`, `deletion`,
`comments`, `fsync`, `reminders`, `saver`, `present`, `settings`,
`ingest`, `clipboard`, `selection`, `view`, `creation`, `routing`,
`exporter`, `overlays`, `rail`, `topbar`, `minimap`). Each collaborator
is a class in `src/app/<name>.ts` holding `constructor(private a: App)`
and reaching into App's fields; outside callers use them directly
(`app.panels.openSearch()`), never through App shims. This is the
deliberate trade-off: collaborators can touch everything, so the App
back-reference is the shared context.

`App.render()` (rAF-coalesced via `requestRender`) does, in order:
`pushScene()` -> `renderer.setScene` (canvas), `layer.sync` (DOM),
`overlays.sync` (pills/pins/chips/column lines/connect handle),
dim/filter class pass, then chrome updates (rail, topbar crumbs and
counts, minimap, empty-board hint, document.title). `renderScene()`
is the canvas-only path for marquee drags. `store.onChange` feeds
`dirtyEls`, prunes `sel`/`editingId` on deletes, sets
`refreshCards` on board patches, calls `scheduleSave`, and requests a
render. `lockedView()` (presenting + prevent-editing) is the single
mutation gate every entry point checks.

### 7.1 Gestures

`canvas/input.ts` decides what a pointer-down means; `app/gestures.ts`
and `app/linegestures.ts` execute.

`onDown` order: middle button or Space -> pan; line endpoint hit ->
endpoint drag; card hit -> `onCardDown`; else background (line body ->
select/drag, empty -> marquee or touch-pan/long-press-marquee).
`onCardDown`: Cmd+Opt+click board card opens it in a new window;
Shift+click toggles selection; otherwise `startElementDrag`, which on
touch defers to pan-unless-already-selected, on mouse selects and
drags after `DRAG_SLOP`, with Alt cloning via
`clipboard.cloneForDrag`. Drags wrap `store.beginGroup`/`endGroup`
so the whole gesture is one undo entry; every gesture registers its
pointer id via `gestures.trackGesture` so `openBoard` can
`cancelGestures()` by synthesizing `pointercancel`.

`Gestures` (`app/gestures.ts`) handles card moves (snap via
`canvas/snap.ts`, lift shadows, overlap push-apart, column drop
hints, member reorder with z-slot commit, edge-pan auto-scroll with
`EDGE_DWELL`), resize (min/max note widths), pan, and trash drop.
`LineGestures` handles line body drags, endpoint drags, and the
connect handle. `Selection` (`app/selection.ts`) owns `sel`,
marquee state, `marqueeSelect`, `selectOnly`/`toggleSelect`/
`selectAll`, `stepCard`/`nudge` keyboard nav.

### 7.2 Editing

`Editing` (`app/editing.ts`) tracks `editingId` as a session, not a
flag: `beginEdit(id, pos?, field?)` delegates to the card view's
`beginEdit`; text commits flow back through `CardEvents`
(`onTextInput`, `onContent`) and land as store patches inside the
edit's group. Sessions end on selection change, route change, element
deletion, Esc, or clicking away (`onDown` calls `endEdit` first).
`editingEl()` decides which rail shows while editing (a table only
counts while a cell is focused, via `asTableEditing`). Link/embed
enrichment (unfurl fetch, URL title) also lives here.

### 7.3 Routing and chrome

`Routing` (`app/routing.ts`): `#/b/<boardId>` and `#/e/<elementId>`.
`openBoard` is the funnel: it saves the outgoing board's camera via
`saveBoardPos`, cancels gestures, closes editors/popups, clears
selection, swaps `boardId` on App + layer, pushes hash. Element
editors mount as scrim overlays (`editor/shell.ts`, z-40 under
tool-popups); `overlayOpen` pauses foreign-tab reload prompts.

Chrome around the viewport: `Rail` (create palette + contextual tools,
mobile bottom-bar mode via `mobileShell()`), `Topbar` (crumbs, zoom,
unsorted/due chips, View/Export/Help menus, undo arrows), slide-over
`Panel`s (`ui/panel.ts` chrome shared by unsorted/search/boards/due/
snapshots), `Minimap` (card extents + viewport rect, click/drag pans),
popups (`ui/popup.ts` anchored tool popups that become bottom sheets
on mobile; `toolpopups.ts`, `duepopup.ts`, `iconpicker.ts`,
`settings.ts` build the contents), `toast.ts` (`hint`/`choice`
fade-outs), `theme.ts` (light/dark/system + `canvasColors()`/
`cardBg()`/`setUiScale`), `shortcutpanel.ts` (`/` modal),
`palette.ts` (Cmd+K fuzzy palette over `app/commands.ts`),
`annotations.ts` (annotation stroke SVGs seated in `.cards`),
`chips.ts`/`pins.ts` (label/reaction chips and comment pins seated by
`el.z`), `install.ts` (PWA capture), `encryptpop.ts`/`lockscreen.ts`
(privacy), `capture.ts` (quick capture). All copy goes through
`strings.ts` `t()`.

### 7.4 Input details worth knowing

- Touch: one finger = gesture, two = pinch zoom/pan around centroid;
  second finger held still >=250ms on a card synthesizes contextmenu;
  one finger on empty canvas pans, held still ~500ms upgrades to
  marquee (the only multi-select on phones); touch never drag-moves
  an unselected card (tap selects on release).
- Wheel: Cmd/Ctrl+wheel zooms at cursor; plain wheel pans; shift+wheel
  pans horizontally; a wheel over a scrollable in-card surface (comment
  threads) scrolls that surface instead (`wheelScrolls`).
- Trackpad pinch on Safari arrives as `gesture*` events, handled
  separately and suppressed outside the canvas so iOS doesn't
  page-zoom.
- Right-click is fully custom: `contextmenu` is preventDefaulted and
  routed to `tools.contextMenu`.
- `pointerClient` stores client coords; `App.pointer` converts to
  board coords on read, so paste-after-pan lands under the cursor.

## 8. Editors

`src/editor/` holds the full-screen editors mounted by hash route
`#/e/<id>` for `EDITOR_TYPES` (document, sketch, image):

- `shell.ts` `openScrim`: shared dimmed overlay chrome.
- `doceditor.ts`: document card editor; edits live-commit inside one
  store group.
- `draweditors.ts`: sketch editor (fixed 600x450 `DrawPad` from
  `src/draw/pad.ts`) and board draw mode (Shift+D), saving an
  annotation element.
- `imgeditor.ts` + `img/`: image editor shell with three modes swapped
  by hash param (`imgmode.ts`): `drawmode.ts` (DrawPad over the bitmap
  in natural pixel space), `editmode.ts` (crop/rotate/flip preview),
  `bgmode.ts` (background-removal checkerboard); `shared.ts` has stage
  sizing and `bakeAndPatch` (raster ops bake a NEW blob via
  `imgops.ts`); `types.ts` the ctx types.
- `export.ts`: doc-local export to html/markdown/plaintext.

## 9. Features

### 9.1 Persistence

Interface: `DocStorage` in `src/persist/storage.ts`:
`load/save/clear/corrupt/locked` plus `docBytes`, `lastBoard`,
`setLastBoard`, `saveBoardPos`. `PersistedWorkspace` is
`{version:1, doc, savedAt, prefs}`; `Prefs` is the additive
local-preferences record.

- `local.ts` `LocalStorageAdapter`: whole workspace as one JSON value
  under `scatterboard:v1`, per-board camera rows under
  `scatterboard:pos:<id>`, `scatterboard:last-board`, corrupt
  quarantine under `scatterboard:v1.corrupt`.
- `sqlite.ts` `SqliteAdapter`: primary store. Vendored sqlite-wasm in
  `public/jswasm/` runs in a worker on the `opfs-sahpool` VFS (no
  SharedArrayBuffer needed); a ~60-line promiser replaces the package
  glue so it stays out of app chunks. `json.worker.ts` parses JSON off
  the main thread on load (saves stringify on-thread, cheaper than
  cloning the doc into the worker). First boot migrates the
  localStorage workspace; `migrateStorageKeys` handles the older
  `planboard` rename including the old sqlite file. `onDegraded`
  toasts if it falls back mid-session.
- `envelope.ts` + `crypto.ts`: optional encryption. Workspace JSON is
  sealed as `{enc:1, v:1, iv, ct}` (AES-GCM, PBKDF2 600k iters, key
  never leaves device). `locked(raw)` detects a sealed payload with no
  key in memory; boot gates on `waitForUnlock`. Passphrase changes
  rekey blobs and snapshots.
- `blobs.ts`: media bytes in IndexedDB keyed by `blobRef`; elements
  store only the ref. Object URLs cached; `purgeOrphanBlobs` at boot
  and on trash-empty drops unreferenced blobs (`blobRefsInDoc` covers
  elements, trash, board icons, template elements).
- `kv.ts`: generic IndexedDB kv for non-doc data: snapshots
  (`snap:` keys, capped, auto snapshots prune first), syncdir
  metadata, encryption meta.
- `snapshots.ts`: named workspace snapshots outside the doc; daily
  automatic one written at boot.
- `tabs.ts`: BroadcastChannel tab sync: a save announces `savedAt`;
  clean sibling tabs reload, dirty ones get asked.
- `syncdir.ts`: File System Access mirror of `workspace.json` +
  `media/` into a picked folder (Chrome-family); doubles as device
  sync, newer mirror offers restore at boot.

`Saver` (`src/app/persistence.ts`) is the only writer. Store changes
-> `scheduleSave` (700ms debounce, full doc `{version, doc, savedAt,
prefs}`); viewport changes -> `schedulePosSave` (position row only,
silent, no chip). All writes serialize on a `saveTail` promise chain;
`saveKind`/`savePending` ensure a queued write persists the newest
required state and `'saved'` only reports when drained. Three
consecutive doc-save failures offer a JSON export. `flush()` runs on
`pagehide`/hidden; `beginExternalSave`/`skipFlush` freeze the path
around snapshot/folder/foreign-tab restores so stale state can't
write back. `foreignNewer` holds doc writes until the user answers a
foreign-save prompt. `resetAll` wipes adapter + blobs + kv + prefs
and reloads.

### 9.2 Ingest

`src/ingest/files.ts` + `app/ingest.ts`. Drops (`dragover`/`drop` on
the viewport) and the DOM `paste` event (`pasteExternal`) share one
path: internal clipboard first, then OS files, then URL text (which
re-points a selected link/embed card or creates one). Files become
image cards (downscaled to 1600px edge, JPEG q0.85, PNG kept when
smaller or alpha-bearing, `prepareImage`) or file cards; bytes go to
IndexedDB via `putBlob`, content stores `blobRef`. `.csv` becomes a
table via `csvToTableDoc`. `parseUrlText` normalizes bare hosts to
https and rejects non-http(s). `app/ingest.ts` adds column drop
targets, palette drop hints, image replace, and crop-to-grid.
`state/sane.ts` `saneContent` shape-checks imported/agent content per
type; `ui/sanitize.ts` scrubs rich HTML on JSON import;
`net/embeds.ts` maps provider URLs to iframe srcs (`urlTitle` derives
titles without fetching).

### 9.3 Export

`app/export.ts` `BoardExport` + `src/export/`:

- `boardpng.ts`: offscreen `CardsLayer` snapshot -> SVG
  `foreignObject` data URL -> image -> canvas (blob: SVG URLs taint
  the canvas in Chrome/Safari; data: doesn't); Canvas2D fallback.
- `pdf.ts`: one-page JPEG PDF writer.
- `linear.ts`: reading-order serializer to md/txt/word-html.
- `boardio.ts`: subtree export + re-id import.
- `zip.ts`: store-only archive (no compression needed for media).
- `download.ts`: blob/slug/dedup helpers; `menu.ts` the Export popup.

Doc-local export (document -> html/md/txt) is `editor/export.ts`.
`markExported` stamps `prefs.lastExportAt` for the backup nag.

### 9.4 The agent surface

Lazy chunk `src/agent/`, booted only on demand (keeps it out of the
main bundle and the size budget).

- `api.ts` `createAgentApi(app)`: ~35 methods across `cmdread`
  (boards/state/labels/search/elements/get), `cmdmutate`
  (create/patch/remove/connect/trash/restore), `cmdview`
  (select/view/present/prefs), `cmdio` (snapshot/upload/export/
  import/unfurl), `cmdworkspace` (templates/snapshots), with `cmdctx`
  the shared context and `host.ts` the structural `AgentHost`
  interface (so tests stub it). `MUTATING` gates presenting-lock;
  `URL_SAFE` whitelists what `?do=` may run unconfirmed.
- Commands plan-validate first (`validate.ts` `AgentError` + field/
  ref/shape checks), build actions (`build.ts` `mergeContent`/
  `buildElement`), validate raw dispatch payloads (`vaction.ts`
  `vAction` + cross-board move fixups + id-collision recheck), then
  run inside one tagged store group: abort = endGroup + undo +
  `clearFuture`. `saneContent` and `isSafeUrl` apply here too.
- `cmdurl.ts`: `?do=<base64url JSON>` one-shot command lists at boot.
- `client.ts`: persistent `ws://127.0.0.1:7341` session. Pairing:
  bridge sends a nonce, both sides prove the secret as
  `HMAC(secret, nonce)`; the token/key itself never crosses the
  wire; `safeEqual` does constant-time compare. Reconnects with the
  stored `agentBridge` key; backoff; serialized requests;
  `sb-agent-status` window event for the settings status line.
- `bridge/agent.mjs`: the Node side, published as `scatterboard-mcp`.
  Localhost WS server + MCP stdio server; Origin allowlist, one-time
  pairing token, separate `key` for agent sockets vs app sockets,
  identity in `~/.config/scatterboard-agent`. `setup.mjs` /
  `npm run agent:setup` registers it into Devin/Windsurf configs.

### 9.5 i18n

`strings.ts`: English table inline + `t(key)`; `bootLang()` reads the
saved pref or browser languages; `loadLang` fetches the lazy
`src/lang/<code>.ts` chunk (de/es/fr/pt). Module-eval ordering (section
2) exists because label tables capture `t()` at import time; language
switch reloads the page. Locale parity is test-enforced.

### 9.6 Present mode and friends

`app/present.ts`: `presenting` body class hides chrome, `dims()`
drives the focus-on-selected opacity pass, `locked()` feeds
`lockedView`, View menu + present-step live here. `app/reminders.ts`:
due-item ticker behind the `reminders` pref. `app/foldersync.ts`:
post-save mirror to the picked directory + newer-backup restore
offer. `app/prefs.ts`: `applyPrefs`, theme/scale, Settings/Help/Agent
popups, encryption flow, snapshots UI, welcome hint.

## 10. Tests and gates

`test/` mirrors `src/`: store/action tests, schema migration, sane
validation, saver/tab-sync (with `fakeidb` + `MemStorage` stubs),
card views (happy-dom), ingest, embeds, export serializers, agent
command validation, i18n parity, and the structural guards:

- `perf.test.ts`: `update()` must be O(card): no `doc.elements`
  scans, no layout reads (`innerText`, `offset*`,
  `getBoundingClientRect`) inside update/sync bodies; column member
  layout CSS invariants.
- `cardisolation.test.ts`: cards may only import leaf ui helpers
  (`theme`, `icons`, `richtext`, `boardicons`); popups/toasts go
  through `CardEvents.chrome`.

`npm run coverage` enforces the per-directory floors in
`vite.config.ts`; `npm run build` enforces the 150KB gzip chunk
budget. CI runs the same.

## 11. Things that will bite you

- Module-eval i18n: never call `t()` at module top level in a new
  module unless the string is language-independent; label tables
  already capture at eval time.
- `doc.seq`/`nextZ` and `board.position` are sanctioned direct
  mutations outside the action system; don't route them through
  dispatch, and don't "fix" them into actions.
- `parentId` cycles can exist in corrupt imports; geometry code
  (`rectOf`, `heightOf`, `hasAncestor`) carries explicit cycle
  guards; keep them when editing.
- The saver is the only writer; external writes (snapshot/folder/
  foreign-tab restores) must go through `beginExternalSave`/
  `saveExternal`/`skipFlush`, never `adapter.save` directly.
- `store.onChange` listeners that dispatch during emit land on the
  correct side of history only because of the pre-emit queueing in
  `undo`/`redo`; don't reorder that.
- Cards never import `app/`; app never `instanceof`s a card class
  (use `cards/caps.ts`). Enforced by tests.
- `index.html` CSP is a meta tag: new external origins need it AND
  the matching fetch code; inline scripts need a new sha256.

## 12. Where to change what

| I want to... | Start at |
|---|---|
| Add a card type | `schema.ts` (TypeContent + factory fn), `factory.ts` buildCard, new `cards/<type>.ts` implementing `CardView`, `measure.ts` height, `sane.ts` content check, `CARD_TYPE_LABELS`, rail entry |
| Change undo behavior | `actions.ts` (inverse correctness), `store.ts` (groups/coalescing/replay) |
| Change how cards render | `layer.ts` `sync`, the card's `update()`, `measure.ts`, `style.css` |
| Change canvas look | `renderer.ts` draw methods, `style.css` vars via `theme.ts` |
| Change a gesture | `input.ts` (decision) -> `gestures.ts`/`linegestures.ts`/`selection.ts` (execution) |
| Change persistence format | `storage.ts` `PersistedWorkspace` version, `migrateDoc`, both adapters, `envelope.ts` |
| Add an agent method | `api.ts` dispatch + a `cmd*.ts` handler + `MUTATING`/`URL_SAFE` sets + `bridge/agent.mjs` tool list + README tool list |
| Add a shortcut | `shortcuts.ts` keydown map, `shortcutpanel.ts` `/` list, README keyboard table |
| Add UI copy | `strings.ts` en table + all four `lang/*.ts` (parity test fails otherwise) |
| Change boot/startup | `boot.ts` sequence, `main.ts` import order, `index.html` |
