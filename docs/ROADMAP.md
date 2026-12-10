# Roadmap: UI polish, code health, and feature work

Status: planning document, not committed work. Items are ordered by
value per effort inside each group. Suggested execution order is at
the end. Sizes: S (hours), M (a day), L (multi-day).

All items respect the project constraints: local-first, no network
calls, vanilla TS, no dependencies added unless called out.

## Group A: quick wins, immediate payoff

### A1. Mobile QA pass (S)

Goal: verify the phone shell after the recent wave of UI changes
(Space Grotesk, shadow tier, select unification, wider panels,
popup placement, bottom-sheet paddings).

Method: drive the dev server in a mobile viewport (390x844, iPhone
class) through the browser tools. `mobileShell()` keys off
`max-width: 720px`, so a narrow browser window is enough for layout;
touch-specific behavior needs device emulation or a real phone.

Checklist:

1. Rail collapses to the bottom bar; undo/redo appear in the idle
   row when the pref is on.
2. `+` create palette opens as the `.pal-grid` sheet; drag-out of a
   card type still works (touch-action pan-x).
3. Every popup docks as a bottom sheet: Export, View, Help,
   Settings, agent, due picker, color, labels, reactions, icon
   picker, new-board picker. Check the grab strip dismisses by
   pull-down.
4. Export scope select renders and is tappable in the sheet.
5. Due picker: calendar fits, time/recur selects usable above the
   on-screen keyboard (relies on `--vvh` tracking).
6. Topbar trailing controls collapse into the `...` overflow; zoom
   bar hidden.
7. Editors (document, sketch, image) usable: mode chips, draw
   toolbar wrap, save/cancel reachable.
8. Panels are full-width sheets, not the widened 344px desktop
   frame.
9. Toasts centered, not overlapping the bottom bar.
10. Landscape phone: ed-tools strip scrolls instead of clipping.

Deliverable: list of defects with screenshots, then fixes in one
commit per theme (docking, sizing, overlap).

Risks: browser emulation does not reproduce the visualViewport
keyboard behavior exactly; worst case the due picker needs a real
phone check.

### A2. Arrow-key menu navigation (M)

Goal: menus behave like native menus: Up/Down move between items,
Enter activates, Esc closes, type is not in scope.

Current state: `popup.ts` `cycleKeys` implements Tab cycling only.
Menus are flat lists of `button.pop-row` inside `.menu-body`, with
non-focusable content mixed in (`.ts-head` section heads,
`.seg-menu`, `.ex-scope`, `.pop-note`).

Design: extend the popup keydown handler with a menu navigator when
the popup contains rows:

- Up/Down (and Home/End) move focus to the previous/next focusable
  row: `button:not(:disabled), [role="menuitem"], select, input`.
- Arrow keys skip heads, notes, separators, and hidden elements.
- Enter/Space activates the focused control (native behavior once
  focused).
- Focus follows a ring: wrap at both ends.
- Tab cycling keeps working unchanged.

Key decision: arrows operate within the whole popup, not only rows,
so segmented controls and selects are reachable. If focus is inside
a text input, arrows defer to the input except when the input is a
select (closed selects handle their own arrows natively, no
conflict).

Files: `src/ui/popup.ts` (extend or sit beside `cycleKeys`), no
markup changes needed. Tests: `test/` gains popup keynav tests with
jsdom (arrow walk order, wrap, skip disabled, input focus escape).

Edge cases:

- Search inputs inside popups (reactions, labels, icon picker):
  arrows must not steal cursor movement inside the field. Rule: if
  the event target is an `input[type=text]` or textarea, only
  ArrowDown escapes into the list, never ArrowUp/Left/Right.
- Mobile sheets: same keys for hardware keyboards; no visual change.
- Sub-menus do not exist, so no Left/Right semantics needed.

### A3. Tooltip and aria audit of icon-only buttons (S)

Goal: every icon-only control has both a visible tooltip (`tip()`)
and an accessible name.

Method: inventory all icon-only buttons by scanning for button
creations without text content across `src/ui/`, `src/cards/`,
`src/editor/`, `src/app/`. Cross-check each for `aria-label` (or
`title`) and `tip()` wiring. Known covered: board tree rows
(caret, icon, copy, rename, delete all aria-labeled). Known gaps
candidates: rail tool buttons (labels exist below icons, may be
sufficient), draw toolbar buttons (have title?), resize/cell grips,
editor strip tools, popup close buttons, crumb icons, minimap.

Deliverable: table of controls x tooltip x aria-label, then a small
patch adding the missing attributes. No layout changes.

### A4. Selected-card shadow: pick one (S)

Current state: a selected card keeps its accent outline plus a
floating-tier shadow `0 4px 16px shadow-2` with the card-edge ring.

Decision needed: (a) keep the lift, or (b) outline only, so cards
never change depth and selection is purely a color signal.

Recommendation: try (b). The lift is subtle enough that it reads as
inconsistency next to unselected cards; removing it makes selection
a pure outline, consistent with how the app treats state elsewhere
(outline for selection, shadow for drag). Implement by deleting the
rule in `cards.css`, eyeball both states side by side in the live
app, keep the better one.

## Group B: code health, no user-visible change

### B1. `App` facade slimming (L)

Current state: `src/app.ts` is roughly 1600 lines, about 90 of its
methods are one-line forwards to collaborators in `src/app/`
(deletion, editing, panels, gestures, export, persistence, present,
prefs).

Plan, in stages:

1. Catalog every forwarding method and its callers (grep per
   method). Most callers are outside App: rail, shortcuts, cards,
   popups.
2. Define narrow consumer interfaces per caller group instead of
   the full App type. Example: shortcuts needs
   `{ store, selectOnly, undo, redo, presentStep, stepCard }`.
3. Migrate callers one collaborator at a time: deletion first
   (small surface), then panels, then gestures. Keep App as the
   wiring hub but stop routing unrelated calls through it.
4. App keeps: selection, render loop, routing, viewport, overlay
   sync. Everything else moves to direct collaborator references.

Risk: high blast radius, no behavior change to verify against. Do
it in small PR-sized commits, run the full test suite after each.
Value: easier navigation and less coupling, but purely internal.
Schedule only when feature work is quiet.

### B2. Non-null assertion cleanup (M)

Current state: `!` is used heavily in `src/app/tools.ts`,
`src/cards/table.ts`, `src/draw/pad.ts`, `src/app/gestures.ts`,
mostly because `noUncheckedIndexedAccess` is strict and DOM/query
invariants are not expressible to the compiler.

Patterns to apply:

- Lookup then bang -> early return:
  `const el = doc.elements[id]; if (!el) return;`
- QuerySelector then bang -> helper `mustQuery(sel)` that throws
  with the selector in the message (better failure mode than a
  silent undefined crash).
- Array index after length check -> keep `!` only when the check is
  structurally obvious, otherwise rewrite with destructuring.

Method: per file, list every `!` (roughly 40 in tools.ts, 30 in
table.ts). Fix the ones that are cheap wins; leave the genuinely
invariant ones but convert to `mustQuery`/`invariant()` so failures
are loud. Target: halve the count, not zero.

### B3. Dense ternaries (S)

Four spots flagged in the original audit:

1. `src/agent/vaction.ts:111` inline board patch type literal.
2. `src/app/gestures.ts:319` nested fractional-z ternary.
3. `src/cards/table.ts:569` and `:651` nested row/column remapping
   ternaries.
4. `src/editor/imgmode.ts:14` nested mode-string ternary.

Rewrite each as a named function or a small lookup table. One
commit, tests cover z-order and remap behavior already.

## Group C: features

### C1. Command palette, Cmd+K (L)

Goal: one keyboard-first surface for navigation and actions: jump
to a board, find a card, run app commands, insert a card type.

Design:

- Cmd+K (Ctrl+K) opens a centered modal palette (new surface, not a
  popup): input on top, results below, arrow navigation (shares the
  A2 navigator), Enter runs, Esc closes. Mobile: reuse the sheet
  dock.
- Result sections, in priority order:
  1. Boards: fuzzy title match over the whole tree, with crumb path
     shown as context. Enter jumps.
  2. Cards: reuse `searchDoc`/`searchBoard` hit shape (title and
     text snippets), grouped after boards. Enter jumps and selects.
  3. Actions: static command registry: New note/to-do/table/board,
     Export, Settings, Present, Toggle dot grid, Toggle minimap,
     Fit board, Undo/redo, Open unsorted/trash/search. Each action
     has a label, icon, optional hint, enabled predicate, run
     function.
- No query: show recents (the Recently viewed list) plus top
  actions.
- Fuzzy match: subsequence scoring, no library (40 lines max).

Architecture: new `src/ui/palette.ts`, a small `src/app/commands.ts`
registry shared with the palette. The registry is declarative so
future actions are one-line additions. Shortcut registration in
`shortcuts.ts`. Strings in all five locales (new keys: palette
placeholder, section heads, action labels; reuse existing strings
where they already exist).

Phases: phase 1 ships boards + actions + recents (smaller, no
search indexing concerns). Phase 2 adds card search.

Edge cases: locked presentation mode (palette restricted to
navigation), encrypted locked workspace (palette unavailable, boot
gate owns the screen), performance on large docs (debounce 80ms,
cap results per section at 8).

### C2. Recent-boards jump from crumbs (M)

Goal: move sideways in the board tree without opening the Boards
panel.

Design: right-click or long-press on a crumb opens a menu at the
crumb listing its sibling boards (same parent), the parent board,
and recently viewed boards. Pick one to jump straight there.

Implementation: `contextmenu` handler on crumbs in `topbar.ts`
(prevent default), `openMenuPopup` with generated `MenuItem`s.
Long-press on touch: pointerdown timer 450ms without move. Present
mode and locked view: menu limited to navigation, which is the only
purpose anyway, so no gating needed beyond the existing lockedView
checks on mutation.

Strings: reuse boards/search strings; possibly one new key for the
"Recent" section head, in five locales.

Edge cases: root board has no parent (omit that row), sibling list
long (cap at 12 with the most recently modified first).

### C3. Multi-select bulk actions in panels (M)

Goal: restore or delete several trash items at once; same pattern
reusable for boards later.

Design, trash panel first:

- Trash rows gain a leading checkbox (`.due-check` styling,
  14px set-box language) visible on hover or always once any row is
  checked.
- Checking any row reveals a slim action bar at the panel top:
  "N selected" plus Restore all selected / Delete selected. Row
  hover actions stay for single-item use.
- State lives in the panel instance, cleared on close and on any
  successful bulk action.
- Delete selected uses the same confirm pattern as single delete
  but with a count in the question.

Implementation: `src/ui/panel.ts` row builder accepts an optional
leading check slot; `duepanel.ts`/`boards.ts` unaffected; trash
render in `app/panels.ts` gains selection state and the action bar.
Strings: `bulkSelected`, `bulkRestore`, `bulkDelete` in five
locales.

Edge cases: item removed externally between check and action (skip
missing ids), restore of an item whose board was deleted (existing
single-restore fallback applies), Select all / none shortcuts while
the panel is focused.

## Suggested execution order

1. A1 mobile QA, A3 tooltip/aria audit, A4 shadow decision:
   one verification-heavy session, three small commits.
2. A2 arrow-key navigation: needed by C1, do before the palette.
3. B3 dense ternaries, B2 first pass of non-null cleanup:
   low-risk hygiene.
4. C2 crumbs jump, C3 bulk actions: independent medium features.
5. C1 command palette: largest item, benefits from A2.
6. B1 App facade: schedule last, or opportunistically when a
   feature touches the same callers.
