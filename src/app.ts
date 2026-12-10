import { Boards } from "./app/boards";
import { cardChrome } from "./app/cardchrome";
import { CardOps } from "./app/cardops";
import { Clipboard } from "./app/clipboard";
import { Comments } from "./app/comments";
import { Converts } from "./app/converts";
import { Creation } from "./app/creation";
import { Deletion } from "./app/deletion";
import { Editing } from "./app/editing";
import { BoardExport } from "./app/export";
import { FolderSync } from "./app/foldersync";
import { Gestures } from "./app/gestures";
import { Ingest } from "./app/ingest";
import { Labels } from "./app/labels";
import { LineGestures } from "./app/linegestures";
import { Overlays } from "./app/overlays";
import { Panels } from "./app/panels";
import { Saver } from "./app/persistence";
import { Preferences } from "./app/prefs";
import { Present } from "./app/present";
import { Reminders } from "./app/reminders";
import { Routing } from "./app/routing";
import { Selection } from "./app/selection";
import { RailTools } from "./app/tools";
import { Trash } from "./app/trash";
import { View } from "./app/view";
import { normRect, unionRect } from "./canvas/hit";
import { attachPointer } from "./canvas/input";
import { hitLines, type LineHit, linePath, resolveLine } from "./canvas/lines";
import { type DraftLine, type Guide, Renderer, type SceneLine } from "./canvas/renderer";
import { Viewport } from "./canvas/viewport";
import { CardsLayer } from "./cards/layer";
import { putBlob } from "./persist/blobs";
import type { DocStorage, Prefs } from "./persist/storage";
import { type Doc, type Element, type ID, lineDoc, UNSORTED } from "./state/schema";
import type { Store } from "./state/store";
import { t } from "./strings";
import { dueSoonCount } from "./ui/duepanel";
import { Minimap } from "./ui/minimap";
import { closeBoardPopup } from "./ui/popup";
import { Rail } from "./ui/rail";
import { openShortcutsPanel } from "./ui/shortcutpanel";
import { attachShortcuts } from "./ui/shortcuts";
import { openMobileMenu } from "./ui/toolpopups";
import { Topbar } from "./ui/topbar";
import { mobileShell } from "./ui/util";

export class App {
	readonly exporter = new BoardExport(this);
	// Agent surface: blob writes go through the same IndexedDB store as
	// drop/paste ingest.
	readonly blobStore = { put: putBlob };
	readonly editing = new Editing(this);
	readonly tools = new RailTools(this);
	readonly panels = new Panels(this);
	readonly trash = new Trash(this);
	readonly boards = new Boards(this);
	readonly labels = new Labels(this);
	readonly cardops = new CardOps(this);
	readonly converts = new Converts(this);
	readonly linegestures = new LineGestures(this);
	readonly gestures = new Gestures(this);
	readonly deletion = new Deletion(this);
	readonly comments = new Comments(this);
	// Folder backup (File System Access): mirrors the workspace into a
	// user-picked directory after each save; see app/foldersync.ts.
	readonly fsync = new FolderSync(this);
	readonly reminders = new Reminders(this);
	readonly saver = new Saver(this);
	readonly present = new Present(this);
	readonly settings = new Preferences(this);
	readonly ingest = new Ingest(this);
	readonly clipboard = new Clipboard(this);
	readonly selection = new Selection(this);
	readonly view = new View(this);
	readonly creation = new Creation(this);
	readonly routing = new Routing(this);

	store: Store;

	adapter: DocStorage;

	vp = new Viewport();

	renderer: Renderer;

	layer: CardsLayer;

	topbar: Topbar;

	boardId: ID | null = null;

	sel = new Set<ID>();

	editingId: ID | null = null;

	spaceDown = false;

	docEl: HTMLElement;

	private canvasEl: HTMLCanvasElement;

	private chromeEl: HTMLCanvasElement;

	guides: Guide[] = [];

	// savedAt of the last workspace this tab wrote or loaded; the folder
	// backup's newer-file check compares against it.
	lastSavedAt = 0;

	private renderQueued = false;

	// Elements touched by store changes since the last layer.sync; the
	// layer skips update() on untouched cards. refreshCards forces a
	// full pass for non-element inputs (theme, board meta, locale).
	private dirtyEls = new Set<ID>();

	refreshCards = true;

	private wasDimming = false;

	private minimap: Minimap;

	private dueCache = { rev: -1, n: 0 };

	private wasFiltering = false;

	draft: DraftLine | null = null;

	// Screen-space helpers outside .doc's transform: the empty-board
	// hint render() toggles, and a visually-hidden live region that
	// announces where keyboard card nav lands.
	private emptyEl: HTMLElement;

	private liveEl: HTMLElement;

	endDraft: { id: ID; which: "from" | "to"; x: number; y: number } | null = null;

	readonly overlays: Overlays;

	rail: Rail;

	filterIds = new Set<ID>();

	// Last pointer position kept in client space: the board point is
	// derived on read so a paste after a pan/zoom with no intervening
	// move still lands under the cursor.
	pointerClient: { x: number; y: number } | null = null;

	get pointer(): { x: number; y: number } | null {
		return this.pointerClient ? this.vp.toBoard(this.pointerClient.x, this.pointerClient.y) : null;
	}

	presenting = false;

	prefs: Prefs = {};

	// Live bridge socket state, driven by the lazy agent client; read by
	// the settings status line.
	agentConnected = false;

	get overlayOpen() {
		return this.routing.overlayOpen;
	}

	constructor(root: HTMLElement, store: Store, adapter: DocStorage) {
		this.store = store;
		this.adapter = adapter;

		const vpEl = document.createElement("div");
		vpEl.className = "viewport";
		this.canvasEl = document.createElement("canvas");
		this.canvasEl.className = "board-canvas";
		this.docEl = document.createElement("div");
		this.docEl.className = "doc";
		this.chromeEl = document.createElement("canvas");
		this.chromeEl.className = "board-chrome";
		vpEl.append(this.canvasEl, this.docEl, this.chromeEl);
		root.appendChild(vpEl);

		this.emptyEl = document.createElement("div");
		this.emptyEl.className = "board-empty";
		this.emptyEl.style.display = "none";
		const beTitle = document.createElement("div");
		beTitle.className = "be-title";
		const beHint = document.createElement("div");
		beHint.className = "be-hint";
		const beActions = document.createElement("div");
		beActions.className = "be-actions";
		const beNote = document.createElement("button");
		beNote.type = "button";
		beNote.textContent = t("emptyAddNote");
		beNote.addEventListener("click", () => this.creation.createFromRail("note", null));
		const beKeys = document.createElement("button");
		beKeys.type = "button";
		beKeys.textContent = t("emptyShortcuts");
		beKeys.addEventListener("click", () => openShortcutsPanel());
		beActions.append(beNote, beKeys);
		this.emptyEl.append(beTitle, beHint, beActions);
		this.liveEl = document.createElement("div");
		this.liveEl.className = "vh";
		this.liveEl.setAttribute("aria-live", "polite");
		this.liveEl.setAttribute("aria-atomic", "true");
		vpEl.append(this.emptyEl, this.liveEl);

		this.layer = new CardsLayer(
			store.doc,
			this.vp,
			{
				onTextInput: (id, text, html) => this.editing.onTextInput(id, text, html),
				onContent: (id, content) => this.editing.onContent(id, content),
				onPatch: (id, patch) => this.store.dispatch({ type: "element.patch", id, patch }),
				onMeasure: () => this.requestRender(),
				onResizeHandle: (id, e) => this.gestures.startResize(id, e),
				onEditEnd: () => this.editing.endEdit(),
				onLinkPopup: (id) => this.editing.openLinkPopupFor(id),
				onEditField: (id, field) => this.editing.beginEdit(id, undefined, field),
				onCellFocus: () => this.requestRender(),
				editable: () => !this.lockedView(),
				chrome: cardChrome(),
			},
			() => this.store.rev,
		);
		this.docEl.appendChild(this.layer.node);
		this.overlays = new Overlays(this);
		this.renderer = new Renderer(this.canvasEl, this.chromeEl, this.vp);
		const onUndo = () => {
			if (!this.lockedView()) this.store.undo();
		};
		const onRedo = () => {
			if (!this.lockedView()) this.store.redo();
		};
		this.topbar = new Topbar(root, {
			onZoomIn: () => this.vp.zoomStep(1),
			onZoomOut: () => this.vp.zoomStep(-1),
			onZoomReset: () => this.vp.reset(),
			onFit: () => this.view.fitView(),
			onNavigate: (id) => this.routing.openBoard(id),
			onUnsorted: () => this.panels.openUnsorted(),
			onDue: () => this.panels.openDue(),
			onView: (anchor) => this.present.openViewMenu(anchor),
			onHelp: (anchor) => this.settings.openHelp(anchor),
			onExport: (anchor) => this.exporter.openExportMenu(anchor),
			onSettings: (anchor) => this.settings.openSettings(anchor),
			onAgent: (anchor) => this.settings.openAgentMenu(anchor),
			onMore: (anchor) => this.openMobileMenu(anchor),
			onCrumbIcon: (id, anchor) => this.boards.iconPickerFor(id, anchor),
			onCrumbBoards: () => this.panels.openBoards(),
			onCrumbMenu: (id, anchor) => this.boards.openCrumbMenu(id, anchor),
			onCrumbRename: (id, title) => {
				if (!this.lockedView()) this.store.dispatch({ type: "board.patch", id, patch: { title } });
			},
			onUndo,
			onRedo,
		});
		this.rail = new Rail(root, {
			onDrop: (type, at, kind) => this.creation.createFromRail(type, at, kind),
			onDropHint: (ev, type) => this.ingest.paletteDropHint(ev, type),
			onTool: (id, anchor) => this.tools.onTool(id, anchor),
			onAddImage: () => this.ingest.pickFiles("image/*"),
			onUpload: () => this.ingest.pickFiles("*/*"),
			onDraw: () => this.routing.enterDrawMode(),
			onCapture: (anchor) => this.creation.openCapture(anchor),
			onUndo,
			onRedo,
			onTrash: () => this.onRailTrash(),
			onBoardColor: (hex) => {
				if (this.boardId && !this.lockedView()) {
					this.tools.colorBurst(() =>
						this.store.dispatch({ type: "board.patch", id: this.boardId!, patch: { color: hex } }),
					);
				}
			},
		});
		this.minimap = new Minimap(this);
		vpEl.appendChild(this.minimap.node);
		this.saver.init();
		const stop = document.createElement("button");
		stop.type = "button";
		stop.className = "present-stop";
		stop.textContent = t("stopPresenting");
		stop.addEventListener("click", () => this.present.exit());
		root.appendChild(stop);

		document.addEventListener("selectionchange", () => this.editing.refreshEditGate());

		this.vp.onchange = () => {
			// Popups anchored to board space would float detached from their
			// anchor once the viewport moves; chrome-anchored ones stay.
			closeBoardPopup();
			this.saver.schedulePosSave();
			this.requestRender();
		};
		this.store.onChange((c) => {
			if (c.deleted.size && !c.replay) this.layer.markExits(c.deleted);
			for (const id of c.elements) this.dirtyEls.add(id);
			for (const id of c.deleted) {
				this.dirtyEls.add(id);
				this.sel.delete(id);
				if (this.prefs.commentSeen?.[id] !== undefined) {
					delete this.prefs.commentSeen[id];
					this.scheduleSave();
				}
				// Ending the session is what closes the undo group; dropping
				// editingId alone would leak it and swallow history.
				if (this.editingId === id) this.editing.endEdit();
				// A mounted element editor whose card vanished (undo, cascade,
				// agent delete) must close too; its callbacks are all stale.
				this.routing.onElementDeleted(id);
			}
			// Board patches (title/icon/color) are read by card views but
			// carry no element id, so they force a full view pass.
			if (c.boards.size) this.refreshCards = true;
			this.scheduleSave();
			this.requestRender();
		});

		attachPointer(vpEl, this);
		attachShortcuts(this);

		// Keyboard focus on a card selects it; Tab-ing out of an edit into
		// another card commits it, matching the pointer path.
		document.addEventListener("focusin", (e) => {
			const card = e.target instanceof HTMLElement ? e.target.closest(".card") : null;
			const id = card instanceof HTMLElement ? card.dataset.id : undefined;
			if (!id) return;
			if (this.editingId && this.editingId !== id) this.editing.endEdit();
			if (!this.editingId && !this.sel.has(id)) this.selection.selectOnly(id);
		});

		// Casual print path: styles/print.css hides the chrome while we
		// fit the board so the page captures everything, then restore the
		// view the user had.
		let printSnap: { x: number; y: number; z: number } | null = null;
		window.addEventListener("beforeprint", () => {
			printSnap = this.vp.snapshot();
			const r = unionRect(this.layer.elements().map((e) => this.layer.rectOf(e)));
			const t = this.vp.fitTarget(r, { l: 20, t: 20, r: 20, b: 20 });
			this.vp.snapTo(t ?? this.vp.resetTarget());
		});
		window.addEventListener("afterprint", () => {
			if (!printSnap) return;
			this.vp.restore(printSnap);
			printSnap = null;
		});
		window.addEventListener("resize", () => this.layout());
		window.addEventListener("online", () => {
			this.refreshCards = true;
			this.requestRender();
		});
		window.addEventListener("offline", () => {
			this.refreshCards = true;
			this.requestRender();
		});
		this.settings.init();
		this.layout();
	}

	layout() {
		this.vp.setSize(innerWidth, innerHeight);
		this.renderer.resize();
	}

	get doc(): Doc {
		return this.store.doc;
	}

	board() {
		return this.boardId ? this.doc.boards[this.boardId] : undefined;
	}

	// --- presentation mode ---

	// 'Prevent editing' toggle: blocks every mutation entry point while
	// presenting; select/pan/zoom stay live. Checked centrally here.
	lockedView(): boolean {
		return this.present.locked();
	}

	// Phone topbar overflow: one button fans out to the popups that
	// collapse out of the bar on narrow screens.
	private openMobileMenu(anchor: HTMLElement) {
		openMobileMenu(anchor, {
			onFit: () => this.view.fitView(),
			onView: (a) => this.present.openViewMenu(a),
			onExport: (a) => this.exporter.openExportMenu(a),
			onAgent: (a) => this.settings.openAgentMenu(a),
			onSettings: (a) => this.settings.openSettings(a),
			onHelp: (a) => this.settings.openHelp(a),
		});
	}

	// Coalesces render() to one per frame: pointermove/wheel/keystroke
	// storms all land in a single DOM sync. render() stays public for
	// callers that need synchronous layout (beginEdit, route filters).
	requestRender() {
		if (this.renderQueued) return;
		this.renderQueued = true;
		requestAnimationFrame(() => {
			this.renderQueued = false;
			// Viewport writes are coalesced into the frame too: a wheel storm
			// would otherwise restyle .doc far more often than it can paint.
			this.view.applyTransform();
			this.render();
		});
	}

	// Canvas-only scene push used by the light render path (marquee
	// drags): outlines and lines are cheap to recompute, everything
	// downstream of setScene stays untouched.
	private pushScene() {
		const board = this.board();
		const outlines = [...this.sel]
			.map((id) => this.doc.elements[id])
			.filter(
				(e): e is Element =>
					!!e &&
					e.type !== "line" &&
					!(e.type === "comment" && e.anchorId !== undefined) &&
					!this.gestures.trashHover &&
					// Mounted cards carry a DOM ring at their own z; the canvas
					// ring stays only for culled (unmounted) selections.
					!this.layer.view(e.id),
			)
			.map((e) => {
				const r = this.layer.rectOf(e);
				const lift = this.gestures.liftDelta(e.id);
				return {
					rect: lift ? { x: r.x + lift.dx, y: r.y + lift.dy, w: r.w, h: r.h } : r,
					// Card radius is unified at 10px; the ring hugs the corner.
					radius: 10,
				};
			});
		const lines = this.resolvedLines();
		this.renderer.setScene({
			grid: board?.grid ?? true,
			marquee: this.selection.marquee
				? normRect(
						this.selection.marquee.x1,
						this.selection.marquee.y1,
						this.selection.marquee.x2,
						this.selection.marquee.y2,
					)
				: null,
			guides: this.guides,
			guideAlpha: this.prefs.guideAlpha ?? 0,
			outlines,
			lines,
			draft: this.draft,
		});
		return lines;
	}

	renderScene() {
		this.pushScene();
	}

	render() {
		const board = this.board();
		const lines = this.pushScene();
		const dirty = this.refreshCards ? undefined : this.dirtyEls;
		this.dirtyEls = new Set();
		this.refreshCards = false;
		this.layer.sync(this.sel, this.editingId, this.lockedView(), dirty);
		this.overlays.sync(lines);
		// The class-toggle pass only matters while presenting (focus dim)
		// or while a search filter is lit; run it then, plus once on the
		// way out to strip stale classes. filter-hit writes only run while
		// a filter is active or just got stripped, so present-only frames
		// do one class write per node.
		const dimming = this.presenting || this.filterIds.size > 0;
		const filtering = this.filterIds.size > 0;
		if (dimming || this.wasDimming) {
			const stripFilter = this.wasFiltering && !filtering;
			for (const node of this.docEl.querySelectorAll<HTMLElement>(
				".card, .chip-row, .comment-pin, .line-label, svg.anno",
			)) {
				node.classList.toggle(
					"present-dim",
					!!node.dataset.id && this.present.dims(node.dataset.id),
				);
				if (filtering || stripFilter) {
					node.classList.toggle(
						"filter-hit",
						!node.dataset.id || this.filterIds.has(node.dataset.id),
					);
				}
			}
		}
		this.wasDimming = dimming;
		this.wasFiltering = filtering;
		this.docEl.classList.toggle("filtering", this.filterIds.size > 0);
		this.topbar.setUndoArrows(
			this.prefs.undoArrows !== false,
			this.store.canUndo,
			this.store.canRedo,
		);
		this.rail.setUndoArrows(
			this.prefs.undoArrows !== false,
			this.store.canUndo,
			this.store.canRedo,
		);
		this.rail.setPalette(this.prefs.railOrder, this.prefs.railHidden);
		this.rail.sync(this.selection.selectedEls(), this.editing.editingEl());
		this.rail.setBoardColor(board?.color);
		this.editing.refreshEditGate();
		this.topbar.setCrumbs(this.routing.crumbs());
		this.topbar.setUnsorted(this.unsortedCount());
		this.topbar.setDue(this.dueCount());
		const showMap = this.prefs.minimap !== false && !!board && !this.presenting;
		this.minimap.node.style.display = showMap ? "" : "none";
		if (showMap) this.minimap.draw();
		const title = board ? `${board.title || t("untitled")} - ${t("appName")}` : t("appName");
		if (document.title !== title) document.title = title;
		this.panels.renderPanel();
		// A board with no visible cards gets a centered hint; the moment a
		// card lands (or presenting starts) it is gone again.
		const empty =
			!!board &&
			!this.presenting &&
			!this.layer
				.elements()
				.some(
					(e) =>
						e.type !== "line" &&
						e.type !== "annotation" &&
						!(e.type === "comment" && e.anchorId !== undefined),
				);
		this.emptyEl.style.display = empty ? "" : "none";
		if (empty) {
			this.emptyEl.querySelector<HTMLElement>(".be-title")!.textContent = t("emptyBoardTitle");
			this.emptyEl.querySelector<HTMLElement>(".be-hint")!.textContent = t(
				mobileShell() ? "emptyBoardHintMob" : "emptyBoardHint",
			);
		}
	}

	private unsortedCount(): number {
		return this.layer.members(UNSORTED).length;
	}

	// Overdue + due-today items across every board, cached by store rev:
	// render() runs per frame during drags but the count only moves with
	// real doc changes.
	private dueCount(): number {
		if (this.dueCache.rev === this.store.rev) return this.dueCache.n;
		const n = dueSoonCount(this.doc);
		this.dueCache = { rev: this.store.rev, n };
		return n;
	}

	private linesCache: { key: string; lines: SceneLine[] } | null = null;

	// Line resolution walks every line + its endpoint rects; pointerdown
	// hit-tests reuse the frame's result via this cache, invalidated by
	// doc rev, board, rect or gesture-state changes.
	resolvedLines(): SceneLine[] {
		const lift = this.gestures.liftMember();
		const ld = lift ? this.gestures.liftDelta(lift.memberId) : null;
		const d = this.endDraft;
		const key = [
			this.store.rev,
			this.boardId,
			this.layer.rectRev,
			this.presenting,
			this.board()?.presentOpts?.focus,
			this.sel.size ? [...this.sel].join(",") : "",
			d ? `${d.id}:${d.which}:${d.x},${d.y}` : "",
			lift && ld ? `${lift.memberId}:${ld.dx},${ld.dy}` : "",
		].join("|");
		if (this.linesCache?.key === key) return this.linesCache.lines;
		const out: SceneLine[] = [];
		// Lifted members keep their arrows glued: endpoints resolve against
		// the lifted rect, same as chips and the selection outline.
		const rectOf = (el: Element) => {
			const r = this.layer.rectOf(el);
			const lift = this.gestures.liftDelta(el.id);
			return lift ? { x: r.x + lift.dx, y: r.y + lift.dy, w: r.w, h: r.h } : r;
		};
		for (const el of this.layer.lines()) {
			const l = resolveLine(el, this.doc, rectOf);
			if (!l) continue;
			const d = this.endDraft;
			let pts = l.pts;
			if (d && d.id === el.id) {
				// A dragged end is free, not attached: drop its exit side and
				// rebuild the path around the pointer position.
				if (d.which === "from") {
					l.x1 = d.x;
					l.y1 = d.y;
					l.side1 = undefined;
				} else {
					l.x2 = d.x;
					l.y2 = d.y;
					l.side2 = undefined;
				}
				pts = linePath(l.x1, l.y1, l.side1, l.x2, l.y2, l.side2, lineDoc(el)?.route);
			}
			out.push({
				el: l.el,
				x1: l.x1,
				y1: l.y1,
				x2: l.x2,
				y2: l.y2,
				pts,
				selected: this.sel.has(el.id),
				dim: this.present.dims(el.id),
			});
		}
		this.linesCache = { key, lines: out };
		return out;
	}

	lineHit(pt: { x: number; y: number }): LineHit | null {
		return hitLines(this.resolvedLines(), this.sel, pt, this.vp.z);
	}

	setGuides(g: Guide[]) {
		this.guides = g;
		this.requestRender();
	}

	boardPoint(e: { clientX: number; clientY: number }) {
		return this.vp.toBoard(e.clientX, e.clientY);
	}

	cardIdAt(e: { target: EventTarget | null }): ID | null {
		const card = (e.target as HTMLElement).closest?.(".card");
		return card instanceof HTMLElement ? (card.dataset.id ?? null) : null;
	}

	isTextTarget(e: Event): boolean {
		const el = e.target as HTMLElement;
		return (
			el.isContentEditable ||
			el.closest?.('[contenteditable="true"]') !== null ||
			el.tagName === "INPUT" ||
			el.tagName === "TEXTAREA" ||
			el.tagName === "SELECT"
		);
	}

	cardOrigin(id: ID): { x: number; y: number } {
		const el = this.doc.elements[id];
		if (!el) return { x: 0, y: 0 };
		if (el.parentId) {
			const r = this.layer.rectOf(el);
			return { x: r.x, y: r.y };
		}
		return { x: el.x, y: el.y };
	}

	clickEdits(id: ID): boolean {
		const t = this.doc.elements[id]?.type;
		return t === "note" || t === "heading" || t === "todo" || t === "table";
	}

	private onRailTrash() {
		if (this.editingId || this.sel.size) this.deletion.deleteSelection();
		else this.panels.openTrash();
	}

	// Polite announcement channel for transient states (card nav) that
	// toasts should not carry visually. A beat of empty text first:
	// identical back-to-back messages do not re-announce otherwise.
	announce(msg: string) {
		this.liveEl.textContent = "";
		requestAnimationFrame(() => {
			this.liveEl.textContent = msg;
		});
	}

	openShortcuts() {
		openShortcutsPanel();
	}

	eyedrop() {
		if (this.sel.size !== 1 || this.lockedView()) return;
		const EyeDropperCtor = (
			window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }
		).EyeDropper;
		if (!EyeDropperCtor) return;
		const id = [...this.sel][0]!;
		new EyeDropperCtor()
			.open()
			.then(({ sRGBHex }) => {
				if (!this.doc.elements[id] || this.lockedView()) return;
				this.store.dispatch({ type: "element.patch", id, patch: { color: sRGBHex } });
			})
			.catch(() => {});
	}

	// --- persistence ---

	scheduleSave() {
		this.saver.scheduleSave();
	}
}
