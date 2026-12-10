import type { App } from "../app";
import {
	boardRefOf,
	createBoard,
	createBoardCard,
	nextZ,
	survivingBoard,
	uid,
	UNSORTED,
	type Board,
	type Doc,
	type Element,
	type ID,
	type LineEnd,
	type TrashEntry,
} from "../state/schema";
import { doneWithRecur } from "../state/recur";
import type { Action } from "../state/actions";
import { copyTextToClipboard, putBlob } from "../persist/blobs";
import { prepareImage } from "../ingest/files";
import type { Rect } from "../canvas/viewport";
import { toast } from "../ui/toast";
import { fmtStamp, relTime, t } from "../strings";
import { cardAriaLabel } from "../cards/factory";
import { typeIcon, ICONS } from "../ui/icons";
import { dragGhost, DROP_EXCLUDE, selectWrap } from "../ui/util";
import { openPanel, panelEmpty, panelRow, dayGroupLabel, type PanelHandle } from "../ui/panel";
import { openSearchPanel, searchBoard, searchDoc, type SearchHit } from "../ui/search";
import { collectDue, openDuePanel, type DueItem, type DuePanel } from "../ui/duepanel";
import { openBoardsPanel, type BoardRow, type BoardsPanel } from "../ui/boards";
import { choice } from "../ui/toast";
import { builtinTemplates, instantiateActions, snapshotTemplate } from "../state/templates";
import { openIconPicker } from "../ui/iconpicker";
import { openNewBoardPicker } from "../ui/newboard";
import { openMenuPopup, type MenuItem } from "../ui/toolpopups";

// Crumb context menu: move sideways in the board tree without the
// Boards panel. The crumb's siblings (same parent, most recently
// modified first, capped), its parent board, then recently viewed
// boards as a fallback. Pure so the list logic stays testable.
export function crumbJumpLists(
	doc: Doc,
	id: ID,
	recents: ID[],
): { parent: Board | null; siblings: Board[]; recent: Board[] } {
	const board = doc.boards[id];
	if (!board) return { parent: null, siblings: [], recent: [] };
	const parent = board.parentId ? (doc.boards[board.parentId] ?? null) : null;
	const siblings = Object.values(doc.boards)
		.filter((b) => b.id !== id && b.parentId === board.parentId)
		.sort((a, b) => b.modifiedAt - a.modifiedAt)
		.slice(0, 12);
	const listed = new Set<ID>([id, ...siblings.map((b) => b.id)]);
	if (parent) listed.add(parent.id);
	const recent = recents
		.map((rid) => doc.boards[rid])
		.filter((b): b is Board => !!b && !listed.has(b.id))
		.slice(0, 8);
	return { parent, siblings, recent };
}

// Trash rows render newest-deleted first, grouped by day below; the
// shift-click range select reads the same order.
function trashEntries(doc: Doc): [ID, TrashEntry][] {
	return Object.entries(doc.trash).sort((a, b) => b[1].deletedAt - a[1].deletedAt);
}

// The inclusive run of trash ids between the range anchor (last plain
// check click) and the target, in list order. Null when either id is
// no longer in the trash, so the caller can fall back to a plain
// toggle and re-anchor.
export function trashRangeIds(doc: Doc, anchor: ID, target: ID): ID[] | null {
	const order = trashEntries(doc).map(([id]) => id);
	const ai = order.indexOf(anchor);
	const bi = order.indexOf(target);
	if (ai < 0 || bi < 0) return null;
	const [lo, hi] = ai < bi ? [ai, bi] : [bi, ai];
	return order.slice(lo, hi + 1);
}

export class Panels {
	constructor(private a: App) {}

	lastPanelSig = "";

	panel: PanelHandle | null = null;

	panelKind: "unsorted" | "trash" | "search" | "boards" | "due" | null = null;

	private duePanel: DuePanel | null = null;

	collapsedBoards = new Set<ID>();

	// Trash bulk selection: checked entry ids, the bar element mounted
	// between head and body, and the bar's transient confirm state.
	// All cleared when any panel closes.
	trashSel = new Set<ID>();

	// Shift-click range anchor: the last check clicked without Shift.
	private trashAnchor: ID | null = null;

	// Per-row check repaint closures, repopulated on each trash render
	// so a range select updates every affected check in place.
	private trashCheckSyncs = new Map<ID, () => void>();

	private trashBar: HTMLElement | null = null;

	private trashConfirm = false;

	// --- unsorted / trash / panels ---

	closePanel() {
		this.panel?.close();
		this.panel = null;
		this.panelKind = null;
		this.trashSel.clear();
		this.trashAnchor = null;
		this.trashCheckSyncs.clear();
		this.trashConfirm = false;
	}

	fileToUnsorted() {
		if (this.a.lockedView()) return;
		const els = this.a.movableCards().filter((e) => e.parentId === null);
		if (!els.length) return;
		this.a.editing.endEdit();
		this.a.store.dispatch({
			type: "batch",
			// A fresh z per card: the panel's added/oldest sorts read z as
			// filing order, and kept zs would file mid-list.
			actions: els.map((e) => ({
				type: "element.patch" as const,
				id: e.id,
				patch: { parentId: UNSORTED, z: nextZ(this.a.doc) },
			})),
		});
		for (const e of els) this.a.sel.delete(e.id);
		this.a.filterIds.clear();
		this.a.requestRender();
	}

	unsortedItems(): Element[] {
		const items = this.a.layer.members(UNSORTED).filter((e) => e.type !== "line");
		// filedAt is when the card entered Unsorted; pre-stamp docs read
		// createdAt as the stand-in. It is also what the row shows under
		// the added/oldest sorts, so the list always explains itself.
		const filedAt = (e: Element) => e.unsortedAt ?? e.createdAt;
		switch (this.a.prefs.unsortedSort ?? "added") {
			case "oldest":
				return items.sort((a, b) => filedAt(a) - filedAt(b) || a.z - b.z);
			case "modified":
				return items.sort((a, b) => b.modifiedAt - a.modifiedAt);
			case "alpha":
				return items.sort((a, b) => this.snippetFor(a).localeCompare(this.snippetFor(b)));
			case "type":
				return items.sort((a, b) => a.type.localeCompare(b.type) || a.createdAt - b.createdAt);
			default:
				return items.sort((a, b) => filedAt(b) - filedAt(a) || b.z - a.z);
		}
	}

	takePanel(kind: "unsorted" | "trash" | "search" | "boards" | "due", handle: PanelHandle) {
		this.closePanel();
		this.lastPanelSig = "";
		this.panel = handle;
		this.panelKind = kind;
		const prev = handle.onClose;
		handle.onClose = () => {
			prev?.();
			if (this.panel === handle) {
				this.panel = null;
				this.panelKind = null;
				this.duePanel = null;
			}
		};
	}

	openUnsorted() {
		if (this.panelKind === "unsorted") {
			this.closePanel();
			return;
		}
		this.takePanel("unsorted", openPanel({ title: t("unsortedTitle"), helper: t("unsortedHelp") }));
		this.renderPanel();
	}

	openTrash() {
		if (this.panelKind === "trash") {
			this.closePanel();
			return;
		}
		const handle = openPanel({
			title: t("trashTitle"),
			actions: [{ label: t("restoreAll"), onAction: () => this.restoreAllTrash() }],
			actionLabel: t("emptyTrash"),
			onAction: () => this.emptyTrash(),
		});
		// The bulk bar sits between head and body so row rebuilds (the
		// sig-guarded renderPanel) never wipe it. sp-trash scopes the
		// hover-only check styling; the due panel shares .due-check.
		handle.node.classList.add("sp-trash");
		handle.node.insertBefore(this.buildTrashBar(), handle.body);
		this.takePanel("trash", handle);
		this.renderPanel();
	}

	openSearch() {
		if (this.panelKind === "search") {
			this.closePanel();
			return;
		}
		const boardId = this.a.boardId;
		if (!boardId) return;
		this.takePanel(
			"search",
			openSearchPanel({
				search: (q, scope) =>
					scope === "all" ? searchDoc(this.a.doc, q) : searchBoard(this.a.doc, boardId, q),
				boardTitle: () => this.a.doc.boards[boardId]?.title ?? "",
				recents: () =>
					(this.a.prefs.recentBoards ?? [])
						.map((bid) => {
							const b = this.a.doc.boards[bid];
							return b
								? {
										boardId: bid,
										title: b.title,
										...(b.icon !== undefined ? { icon: b.icon } : {}),
									}
								: null;
						})
						.filter((r): r is NonNullable<typeof r> => !!r),
				recentIds: () => this.a.prefs.recentBoards ?? [],
				rev: () => this.a.store.rev,
				onJump: (hit) => this.jumpToHit(hit),
				onClose: () => {},
			}),
		);
	}

	openDue() {
		if (this.panelKind === "due") {
			this.closePanel();
			return;
		}
		this.duePanel = openDuePanel({
			items: () => collectDue(this.a.doc),
			onJump: (d) => this.jumpToDue(d),
			onDone: (d) => {
				const el = this.a.doc.elements[d.elId];
				const c = el && "todo" in el.content ? el.content.todo : null;
				if (!c || this.a.lockedView()) return;
				this.a.store.dispatch({
					type: "element.patch",
					id: d.elId,
					patch: { content: { todo: { ...c, items: doneWithRecur(c.items, d.itemId) } } },
				});
			},
		});
		this.takePanel("due", this.duePanel);
	}

	openBoards() {
		if (this.panelKind === "boards") {
			this.closePanel();
			return;
		}
		this.takePanel(
			"boards",
			openBoardsPanel({
				boards: () => this.boardsList(),
				recents: () => this.recentBoardRows(),
				onOpen: (id) => this.a.openBoard(id, undefined, false, true),
				onRename: (id, title) => {
					if (!this.a.lockedView())
						this.a.store.dispatch({ type: "board.patch", id, patch: { title } });
				},
				onDelete: (id) => this.deleteBoardCascade(id),
				onNew: (anchor) => this.newProject(anchor),
				onToggleCollapse: (id) => {
					if (this.collapsedBoards.has(id)) this.collapsedBoards.delete(id);
					else this.collapsedBoards.add(id);
				},
				onIcon: (id, anchor) => this.iconPickerFor(id, anchor),
				onCopyLink: (id) => {
					void copyTextToClipboard(this.a.boardUrl(id)).then(() => toast(t("copied"), "ok"));
				},
				onImport: () => this.a.exporter.importJson(),
			}),
		);
	}

	// Recently opened boards, shown as a jump list above the tree.
	// Editable/deletable stay off: rename and delete live on the tree row.
	recentBoardRows(): BoardRow[] {
		const cards = this.a.layer.canvasCounts();
		const out: BoardRow[] = [];
		for (const id of this.a.prefs.recentBoards ?? []) {
			const b = this.a.doc.boards[id];
			if (!b) continue;
			out.push({
				id: b.id,
				depth: 0,
				title: b.title || t("untitled"),
				...(b.icon !== undefined ? { icon: b.icon } : {}),
				cards: cards.get(b.id) ?? 0,
				boards: 0,
				current: b.id === this.a.boardId,
				collapsed: false,
				editable: false,
				deletable: false,
			});
		}
		return out;
	}

	// The board tree in panel order: root boards (projects) in createdAt
	// order, each followed by its descendants one depth step deeper.
	boardsList(): BoardRow[] {
		const cards = this.a.layer.canvasCounts();
		const kids = new Map<ID | null, Board[]>();
		for (const b of Object.values(this.a.doc.boards)) {
			const list = kids.get(b.parentId) ?? [];
			list.push(b);
			kids.set(b.parentId, list);
		}
		for (const list of kids.values()) list.sort((a, b) => a.createdAt - b.createdAt);
		// A corrupted parent graph (JSON import) must not recurse forever.
		const subsSeen = new Set<ID>();
		const subs = (bid: ID): number => {
			if (subsSeen.has(bid)) return 0;
			subsSeen.add(bid);
			return (kids.get(bid) ?? []).reduce((n, k) => n + 1 + subs(k.id), 0);
		};
		const total = Object.keys(this.a.doc.boards).length;
		const locked = this.a.lockedView();
		const out: BoardRow[] = [];
		const visited = new Set<ID>();
		const visit = (b: Board, depth: number) => {
			if (visited.has(b.id)) return;
			visited.add(b.id);
			const subCount = subs(b.id);
			out.push({
				id: b.id,
				depth,
				title: b.title || t("untitled"),
				...(b.icon !== undefined ? { icon: b.icon } : {}),
				cards: cards.get(b.id) ?? 0,
				boards: subCount,
				current: b.id === this.a.boardId,
				collapsed: this.collapsedBoards.has(b.id),
				editable: !locked,
				deletable: !locked && total - subCount > 1,
			});
			for (const k of kids.get(b.id) ?? []) visit(k, depth + 1);
		};
		for (const root of kids.get(null) ?? []) visit(root, 0);
		return out;
	}

	// Right-click or long-press on a crumb: jump straight to a nearby
	// board. Navigation only, so locked view needs no gating.
	openCrumbMenu(id: ID, anchor: HTMLElement) {
		const { parent, siblings, recent } = crumbJumpLists(
			this.a.doc,
			id,
			this.a.prefs.recentBoards ?? [],
		);
		if (!parent && !siblings.length && !recent.length) return;
		const items: MenuItem[] = [];
		if (parent) {
			items.push({
				label: parent.title || t("untitled"),
				icon: ICONS.toBoard,
				onPick: () => this.a.openBoard(parent.id),
			});
		} else {
			items.push({ label: t("boardsAll"), head: true, onPick: () => {} });
		}
		for (const b of siblings) {
			items.push({
				label: b.title || t("untitled"),
				icon: ICONS.board,
				onPick: () => this.a.openBoard(b.id),
			});
		}
		if (recent.length) {
			items.push({ label: t("recentHead"), head: true, onPick: () => {} });
			for (const b of recent) {
				items.push({
					label: b.title || t("untitled"),
					icon: ICONS.board,
					onPick: () => this.a.openBoard(b.id),
				});
			}
		}
		openMenuPopup(anchor, items);
	}

	// Panel delete: cascade wipes the board subtree's own elements, and a
	// second sweep removes board cards/shortcuts elsewhere in the doc that
	// point at a deleted board (cascadeActions alone would leave them
	// dangling). One batch so undo restores everything.
	deleteBoardCascade(bid: ID) {
		const board = this.a.doc.boards[bid];
		if (!board || this.a.lockedView()) return;
		this.a.editing.endEdit();
		const actions = this.a.deletion.cascadeActions(bid);
		const deleting = new Set<ID>();
		const deadBoards = new Set<ID>();
		for (const a of actions) {
			if (a.type === "element.delete") deleting.add(a.el.id);
			else if (a.type === "board.delete") deadBoards.add(a.board.id);
		}
		// The app always needs a board to land on.
		if (deadBoards.size >= Object.keys(this.a.doc.boards).length) return;
		this.a.deletion.sweepDeadRefs(actions, deleting, deadBoards);
		this.a.deletion.prependDetach(actions, deleting);
		let target: ID | null = null;
		if (this.a.boardId && deadBoards.has(this.a.boardId)) {
			let p = board.parentId;
			const seen = new Set<ID>();
			while (p && deadBoards.has(p) && !seen.has(p)) {
				seen.add(p);
				p = this.a.doc.boards[p]?.parentId ?? null;
			}
			target = p ?? this.fallbackBoard(deadBoards);
			// A parent-cycle exit or a missing 'home' fallback can leave a
			// dead or dangling id here.
			if (target && (deadBoards.has(target) || !this.a.doc.boards[target])) target = null;
		}
		this.a.store.dispatch({ type: "batch", actions });
		for (const id of deleting) this.a.sel.delete(id);
		if (target) this.a.openBoard(target);
		// Undo pops whatever is newest in history, which may no longer be
		// this delete if the user kept working while the toast sat open.
		choice(t("boardDeleted").replace("{name}", board.title || t("untitled")), t("drawUndo"), () => {
			if (!this.a.lockedView()) this.a.store.undo();
		});
	}

	// Where deletes and imports land when 'home' (or the intended
	// parent) is gone: shared policy in survivingBoard.
	fallbackBoard(dead: Set<ID>): ID {
		return survivingBoard(this.a.doc, dead) ?? "home";
	}

	newProject(anchor: HTMLElement | DOMRect) {
		if (this.a.lockedView()) return;
		openNewBoardPicker(anchor, {
			builtins: builtinTemplates,
			customs: () => Object.values(this.a.doc.templates).sort((a, b) => b.createdAt - a.createdAt),
			onPick: (tpl) => this.placeProject(tpl),
			onRename: (id, name) =>
				this.a.store.dispatch({ type: "template.patch", id, patch: { name } }),
			onDelete: (id) => {
				const tpl = this.a.doc.templates[id];
				if (tpl) this.a.store.dispatch({ type: "template.delete", tpl });
			},
		});
	}

	// Root boards are projects: no board card lands on the current canvas.
	placeProject(tpl: import("../state/schema").Template | null) {
		if (this.a.lockedView()) return;
		let boardId: ID;
		if (tpl) {
			const { actions, boardId: bid } = instantiateActions(this.a.doc, tpl, null, { x: 0, y: 0 });
			this.a.store.dispatch({ type: "batch", actions });
			boardId = bid;
		} else {
			const board = createBoard({ title: t("projectUntitled"), parentId: null });
			this.a.store.dispatch({ type: "board.create", board });
			boardId = board.id;
		}
		this.a.openBoard(boardId);
	}

	// Due panel and reminder hints land here: a DueItem maps onto the
	// same jump shape the search panel uses.
	jumpToDue(d: DueItem) {
		this.jumpToHit({
			boardId: d.boardId,
			elementId: d.elId,
			icon: "",
			snippet: "",
			modifiedAt: 0,
			unsorted: d.unsorted,
		});
	}

	// Workspace-wide search and the Due panel share this entry point:
	// cards filed to Unsorted have no canvas position, so their jump
	// lands on the Unsorted panel instead.
	jumpToHit(hit: SearchHit) {		const q = hit.query ?? "";
		if (hit.unsorted) {
			this.openUnsorted();
			return;
		}
		if (!hit.elementId) {
			this.a.openBoard(hit.boardId, q || undefined);
			this.applyRouteFilter();
			this.closePanel();
			return;
		}
		const hash = `#/b/${hit.boardId}?filter_query=${encodeURIComponent(q)}&filter_ids=${hit.elementId}`;
		if (hit.boardId !== this.a.boardId) {
			location.hash = hash;
		} else {
			history.pushState(null, "", hash);
			this.applyRouteFilter();
		}
		this.closePanel();
	}

	// Deep-link params: #/b/<id>?filter_query=<q>&filter_ids=<elementId>.
	// Selects matched cards and centres the first; highlight only.
	applyRouteFilter() {
		if (!this.a.boardId) return;
		const m = location.hash.match(/^#\/b\/[^?#]+\?([^#]*)$/);
		const params = m ? new URLSearchParams(m[1]!) : null;
		const fid = params?.get("filter_ids");
		const q = params?.get("filter_query") ?? "";
		let hits: Element[] = [];
		if (fid) {
			const el = this.a.doc.elements[fid];
			if (el && el.boardId === this.a.boardId) hits = [el];
		} else if (q) {
			hits = searchBoard(this.a.doc, this.a.boardId, q)
				.map((h) => (h.elementId ? this.a.doc.elements[h.elementId] : undefined))
				.filter((e): e is Element => !!e);
		}
		if (!hits.length) {
			// No usable filter params: drop any stale highlight (e.g. after
			// Back navigation stripped the query from a filtered URL).
			if (this.a.filterIds.size) {
				this.a.filterIds.clear();
				this.a.sel.clear();
				this.a.render();
			}
			return;
		}
		// Filtered mode: matched cards stay lit, the rest of the board dims
		// until the user selects something else.
		this.a.filterIds = new Set(hits.map((e) => e.id));
		this.a.sel = new Set(hits.map((e) => e.id));
		this.a.render();
		this.centerOn(this.a.layer.rectOf(hits[0]!));
	}

	centerOn(r: Rect) {
		const vp = this.a.vp;
		// snapTo also cancels a running zoom tween; direct x/y writes
		// would be overwritten each frame until it settles.
		vp.snapTo({
			x: vp.vw / 2 - (r.x + r.w / 2) * vp.z,
			y: vp.vh / 2 - (r.y + r.h / 2) * vp.z,
			z: vp.z,
		});
	}

	emptyTrash() {
		if (this.a.lockedView()) return;
		const ids = Object.keys(this.a.doc.trash);
		if (!ids.length) return;
		// Blobs are NOT released here: the trash.remove batch is undoable,
		// and an undo must restore entries with their media intact. The
		// boot-time orphan purge reclaims refs that stay dead.
		this.a.store.dispatch({
			type: "batch",
			actions: ids.map((id) => ({ type: "trash.remove" as const, id })),
		});
	}

	// Shared sanitize for drag-restore and restore-all: dead or
	// foreign-board anchors would leave the card permanently invisible
	// (it skips the layer, the pins overlay, and marquee), cross-board
	// sync groups and labels likewise cannot follow. boardOf resolves
	// where an element lands; restore-all passes its batch map so
	// anchors and line ends trashed in the same batch still resolve.
	private restoredEl(
		src: Element,
		boardId: ID,
		pt: { x: number; y: number },
		parentId: ID | null,
		boardOf: (id: ID) => ID | undefined = (id) => this.a.doc.elements[id]?.boardId,
	): Element {
		const el: Element = {
			...src,
			boardId,
			parentId,
			x: Math.round(pt.x),
			y: Math.round(pt.y),
			z: nextZ(this.a.doc),
		};
		if (el.anchorId !== undefined && boardOf(el.anchorId) !== boardId) {
			delete el.anchorId;
		}
		if ("line" in el.content) {
			const line = el.content.line;
			// Attached line ends may only reach elements on the same board;
			// anything else becomes a free end at its stored coords.
			const fix = (end: LineEnd): LineEnd =>
				end.el !== undefined && boardOf(end.el) !== boardId ? { x: end.x, y: end.y } : end;
			const from = fix(line.from);
			const to = fix(line.to);
			if (from !== line.from || to !== line.to) {
				el.content = { ...el.content, line: { ...line, from, to } };
			}
		}
		el.labels = el.labels.filter((l) => this.a.doc.labels[l]?.boardId === boardId);
		if (boardId !== src.boardId) delete el.syncGroup;
		// Keep the card's own colour; only inherit the board accent on a
		// card that has none.
		if (el.color === undefined) this.a.stampBoardColor(el);
		return el;
	}

	restoreTrash(id: ID, pt: { x: number; y: number }) {
		if (this.a.lockedView()) return;
		const entry = this.a.doc.trash[id];
		if (!entry) return;
		const boardId = this.a.boardId ?? entry.el.boardId;
		const el = this.restoredEl(entry.el, boardId, pt, this.a.ingest.columnAt(pt));
		this.a.store.dispatch({
			type: "batch",
			actions: [
				{ type: "element.create", el },
				{ type: "trash.remove", id },
			],
		});
		this.a.setSelection([el.id]);
	}

	// Trash panel 'Restore all': cards return to their home board (the
	// open one when it is gone) at their original positions, columns
	// trashed in the same batch keep their members. One undoable batch.
	restoreAllTrash() {
		// Source-z order: new z values are handed out in iteration order,
		// so sorting here keeps stacking and column order intact.
		this.restoreTrashBatch(
			Object.entries(this.a.doc.trash).sort((a, b) => a[1].el.z - b[1].el.z),
		);
	}

	// Bulk bar 'Restore selected': the same batch over the checked
	// entries only; entries removed externally between check and action
	// are skipped, and the selection clears once it lands.
	restoreSelectedTrash() {
		if (this.a.lockedView()) return;
		const entries = [...this.trashSel]
			.flatMap((id) => {
				const entry = this.a.doc.trash[id];
				return entry ? [[id, entry] as [string, TrashEntry]] : [];
			})
			.sort((a, b) => a[1].el.z - b[1].el.z);
		this.restoreTrashBatch(entries);
		this.trashSel.clear();
		this.trashConfirm = false;
		this.syncTrashBar();
	}

	// Shared by restore-all and restore-selected: one undoable batch.
	private restoreTrashBatch(entries: [string, TrashEntry][]) {
		if (this.a.lockedView()) return;
		if (!entries.length) return;
		const target = new Map<ID, ID>();
		for (const [id, entry] of entries) {
			target.set(
				id,
				this.a.doc.boards[entry.el.boardId]
					? entry.el.boardId
					: (this.a.boardId ?? entry.el.boardId),
			);
		}
		const boardOf = (id: ID) => target.get(id) ?? this.a.doc.elements[id]?.boardId;
		const actions: Action[] = [];
		const created: ID[] = [];
		for (const [id, entry] of entries) {
			const boardId = target.get(id)!;
			let parentId: ID | null = null;
			const p = entry.el.parentId;
			if (p !== null && p !== UNSORTED) {
				const pb = target.get(p) ?? this.a.doc.elements[p]?.boardId;
				if (pb === boardId) parentId = p;
			}
			const el = this.restoredEl(
				entry.el,
				boardId,
				{ x: entry.el.x, y: entry.el.y },
				parentId,
				boardOf,
			);
			actions.push({ type: "element.create", el }, { type: "trash.remove", id });
			if (boardId === this.a.boardId) created.push(el.id);
		}
		this.a.store.dispatch({ type: "batch", actions });
		if (created.length) this.a.setSelection(created);
	}

	// Bulk bar 'Delete selected' (past its confirm) and the row hover
	// delete: permanent removal of trash entries, undoable as one batch.
	// Blobs are NOT released here: an undo must restore entries with
	// their media intact; the boot-time orphan purge reclaims dead refs.
	deleteSelectedTrash() {
		if (this.a.lockedView()) return;
		const ids = [...this.trashSel].filter((id) => this.a.doc.trash[id]);
		if (ids.length) {
			this.a.store.dispatch({
				type: "batch",
				actions: ids.map((id) => ({ type: "trash.remove" as const, id })),
			});
		}
		this.trashSel.clear();
		this.trashConfirm = false;
		this.syncTrashBar();
	}

	deleteTrashOne(id: ID) {
		if (this.a.lockedView()) return;
		if (!this.a.doc.trash[id]) return;
		this.a.store.dispatch({ type: "trash.remove", id });
		this.trashSel.delete(id);
	}

	// Leading check for a trash row: toggles the id in the bulk
	// selection and refreshes the row's own visuals plus the bar.
	private trashCheck(id: ID): HTMLButtonElement {
		const check = document.createElement("button");
		check.type = "button";
		check.className = "due-check";
		check.innerHTML = ICONS.check;
		check.title = t("bulkSelect");
		check.setAttribute("aria-label", t("bulkSelect"));
		const sync = () => {
			const on = this.trashSel.has(id);
			check.classList.toggle("on", on);
			check.setAttribute("aria-pressed", String(on));
		};
		this.trashCheckSyncs.set(id, sync);
		sync();
		check.addEventListener("click", (e) => {
			e.stopPropagation();
			if (!(e.shiftKey && this.trashRange(id))) {
				if (this.trashSel.has(id)) this.trashSel.delete(id);
				else this.trashSel.add(id);
				this.trashAnchor = id;
				sync();
			} else {
				this.syncTrashChecks();
			}
			this.panel?.body.classList.toggle("has-sel", this.trashSel.size > 0);
			this.syncTrashBar();
		});
		return check;
	}

	// Shift+click on a check selects the whole run between the anchor
	// and this row, additive so earlier checks survive. Returns false
	// when there is no usable anchor, and the caller falls back to a
	// plain toggle that re-anchors.
	private trashRange(id: ID): boolean {
		const anchor = this.trashAnchor;
		const ids = anchor === null ? null : trashRangeIds(this.a.doc, anchor, id);
		if (!ids) return false;
		for (const rid of ids) this.trashSel.add(rid);
		return true;
	}

	private syncTrashChecks() {
		for (const sync of this.trashCheckSyncs.values()) sync();
	}

	// Trailing hover delete for a single trash entry: swaps the row into
	// the shared inline confirm, then removes it for real.
	private trashRowDelete(id: ID): HTMLButtonElement {
		const del = document.createElement("button");
		del.type = "button";
		del.className = "sp-row-del";
		del.innerHTML = ICONS.trash;
		del.title = t("trashDelete");
		del.setAttribute("aria-label", t("trashDelete"));
		del.addEventListener("click", (e) => {
			e.stopPropagation();
			const row = del.closest(".sp-row");
			if (!row) return;
			row.classList.add("bpl-confirm");
			row.textContent = "";
			const q = document.createElement("span");
			q.className = "bpl-q";
			q.textContent = t("trashDeleteQ");
			const yes = document.createElement("button");
			yes.type = "button";
			yes.className = "bpl-btn bpl-yes";
			yes.textContent = t("boardDelete");
			const no = document.createElement("button");
			no.type = "button";
			no.className = "bpl-btn";
			no.textContent = t("drawCancel");
			yes.addEventListener("click", (ev) => {
				ev.stopPropagation();
				this.deleteTrashOne(id);
			});
			no.addEventListener("click", (ev) => {
				ev.stopPropagation();
				this.lastPanelSig = "";
				this.renderPanel();
			});
			row.append(q, yes, no);
		});
		return del;
	}

	// The bulk action bar: count plus restore/delete, swapping to an
	// inline confirm for the destructive one. Content rebuilds on every
	// sync since the confirm state swaps the rows.
	private buildTrashBar(): HTMLElement {
		const bar = document.createElement("div");
		bar.className = "sp-bulkbar";
		bar.hidden = true;
		this.trashBar = bar;
		return bar;
	}

	private syncTrashBar() {
		const bar = this.trashBar;
		if (!bar || this.panelKind !== "trash") return;
		const n = this.trashSel.size;
		if (!n) {
			this.trashConfirm = false;
			bar.hidden = true;
			bar.textContent = "";
			return;
		}
		bar.hidden = false;
		bar.textContent = "";
		if (this.trashConfirm) {
			const q = document.createElement("span");
			q.className = "sp-bulk-q";
			q.textContent = t("bulkDeleteQ").replace("{n}", String(n));
			const yes = document.createElement("button");
			yes.type = "button";
			yes.className = "bpl-btn bpl-yes";
			yes.textContent = t("boardDelete");
			const no = document.createElement("button");
			no.type = "button";
			no.className = "bpl-btn";
			no.textContent = t("drawCancel");
			yes.addEventListener("click", () => this.deleteSelectedTrash());
			no.addEventListener("click", () => {
				this.trashConfirm = false;
				this.syncTrashBar();
			});
			bar.append(q, yes, no);
			return;
		}
		const nEl = document.createElement("span");
		nEl.className = "sp-bulk-n";
		nEl.textContent = t("bulkSelected").replace("{n}", String(n));
		const restore = document.createElement("button");
		restore.type = "button";
		restore.className = "sp-action";
		restore.textContent = t("bulkRestore");
		restore.addEventListener("click", () => this.restoreSelectedTrash());
		const del = document.createElement("button");
		del.type = "button";
		del.className = "sp-action";
		del.textContent = t("bulkDelete");
		del.addEventListener("click", () => {
			this.trashConfirm = true;
			this.syncTrashBar();
		});
		bar.append(nEl, restore, del);
	}

	snippetFor(el: Element): string {
		const c = el.content;
		if ("note" in c) return c.note.text.split("\n")[0] || t("railNote");
		if ("heading" in c) return c.heading.text || t("railHeading");
		if ("todo" in c) return c.todo.title || c.todo.items.find((i) => i.text)?.text || t("railTodo");
		if ("column" in c) return c.column.title || t("railColumn");
		if ("boardRef" in c) return this.a.doc.boards[c.boardRef]?.title ?? t("railBoard");
		if ("swatch" in c) return c.swatch.caption || c.swatch.color;
		if ("comment" in c) return c.comment.items[0]?.text ?? t("railComment");
		if ("line" in c) return c.line.label || t("railLine");
		if ("link" in c) return c.link.title || c.link.url || t("railLink");
		if ("embed" in c) {
			const label = { audio: t("railAudio"), map: t("railMap"), video: t("railVideo") }[
				c.embed.kind
			];
			return c.embed.title || c.embed.url || label;
		}
		if ("image" in c) return c.image.caption || c.image.name || t("railImage");
		if ("file" in c) return c.file.name;
		if ("document" in c)
			return c.document.title || c.document.text.split("\n")[0] || t("railDocument");
		if ("sketch" in c) return t("railSketch");
		if ("table" in c) {
			return (
				c.table.title || c.table.cells.flat().find((cell) => cell.text)?.text || t("railTable")
			);
		}
		if ("annotation" in c) return t("railAnnotation");
		return el.type;
	}

	draggableRow(
		el: Element,
		extra: string | undefined,
		onDrop: (pt: { x: number; y: number }) => void,
		leading?: HTMLElement,
	) {
		const row = panelRow(typeIcon(el.type), this.snippetFor(el).slice(0, 60), extra, leading);
		row.classList.add("draggable");
		row.addEventListener("pointerdown", (e) => {
			// A row mid-delete-confirm has no card to drag: its content is
			// the question and its buttons.
			if (row.classList.contains("bpl-confirm")) return;
			dragGhost(
				e,
				() => {
					const g = document.createElement("div");
					g.innerHTML = `${typeIcon(el.type)}<span></span>`;
					g.querySelector("span")!.textContent = this.snippetFor(el).slice(0, 30);
					return g;
				},
				(ev, moved) => {
					if (!moved) return;
					if (document.elementFromPoint(ev.clientX, ev.clientY)?.closest(DROP_EXCLUDE)) return;
					onDrop(this.a.boardPoint(ev));
				},
			);
		});
		return row;
	}

	renderPanel() {
		if (!this.panel || !this.panelKind || this.panelKind === "search") {
			this.lastPanelSig = "";
			return;
		}
		// Cheap signature so unchanged panels skip the full DOM rebuild.
		let sig = "";
		if (this.panelKind === "unsorted") {
			const items = this.unsortedItems();
			sig = `u:${this.a.prefs.unsortedSort ?? "added"}:${items.map((e) => `${e.id}:${e.modifiedAt}`).join(",")}`;
		} else if (this.panelKind === "trash") {
			let n = 0;
			let m = 0;
			for (const t of Object.values(this.a.doc.trash)) {
				n++;
				if (t.deletedAt > m) m = t.deletedAt;
			}
			sig = `t:${n}:${m}`;
		} else if (this.panelKind === "due") {
			// Data sig, not rev: a card drag bumps the rev every frame while
			// the due list only changes with due items themselves.
			sig = `d:${collectDue(this.a.doc)
				.map((d) => `${d.itemId}:${d.dueAt}`)
				.join(",")}`;
		} else {
			// Data sig, not rev: card drags bump the rev every frame while
			// the board list only changes with board meta or card counts.
			const boards = Object.values(this.a.doc.boards)
				.map((b) => `${b.id}:${b.title}:${b.icon ?? ""}:${b.parentId ?? ""}:${b.createdAt}`)
				.join("|");
			const counts = [...this.a.layer.canvasCounts()].map(([k, v]) => `${k}=${v}`).join(",");
			sig = `b:${boards}|${counts}|${[...this.collapsedBoards].join(",")}|${this.a.boardId ?? ""}`;
		}
		if (sig === this.lastPanelSig) return;
		this.lastPanelSig = sig;
		if (this.panelKind === "boards") {
			(this.panel as BoardsPanel).render();
			return;
		}
		if (this.panelKind === "due") {
			this.duePanel?.render();
			return;
		}
		const body = this.panel.body;
		body.textContent = "";
		if (this.panelKind === "unsorted") {
			const items = this.unsortedItems();
			if (!items.length) {
				body.appendChild(panelEmpty(t("unsortedEmpty")));
				return;
			}
			const sort = document.createElement("select");
			sort.name = "unsorted-sort";
			sort.title = t("sortLabel");
			for (const [v, label] of [
				["added", t("sortAdded")],
				["oldest", t("sortOldest")],
				["modified", t("sortModified")],
				["alpha", t("sortAlpha")],
				["type", t("sortType")],
			] as const) {
				const o = document.createElement("option");
				o.value = v;
				o.textContent = label;
				sort.appendChild(o);
			}
			sort.value = this.a.prefs.unsortedSort ?? "added";
			sort.addEventListener("change", () => {
				this.a.prefs.unsortedSort = sort.value as NonNullable<typeof this.a.prefs.unsortedSort>;
				this.a.scheduleSave();
				this.lastPanelSig = "";
				this.renderPanel();
			});
			body.appendChild(selectWrap(sort, t("sortLabel")));
			const mode = this.a.prefs.unsortedSort ?? "added";
			// The extra column carries the stamp the active sort keys on
			// (added/oldest -> when filed, modified -> modifiedAt, else the
			// creation date for context) so the order reads; the row tooltip
			// spells it out exactly. Type sort gets a group header per card
			// kind, like the trash's day groups.
			const when = (el: Element) =>
				mode === "modified"
					? el.modifiedAt
					: mode === "alpha" || mode === "type"
						? el.createdAt
						: (el.unsortedAt ?? el.createdAt);
			let group = "";
			for (const el of items) {
				if (mode === "type") {
					const label = cardAriaLabel(el);
					if (label !== group) {
						group = label;
						const head = document.createElement("div");
						head.className = "sp-group";
						head.textContent = label;
						body.appendChild(head);
					}
				}
				const row = this.draggableRow(el, relTime(when(el)), (pt) => {
					if (this.a.lockedView()) return;
					this.a.store.dispatch({
						type: "element.patch",
						id: el.id,
						patch: { parentId: this.a.ingest.columnAt(pt), x: Math.round(pt.x), y: Math.round(pt.y) },
					});
					this.a.setSelection([el.id]);
				});
				row.title = fmtStamp(when(el));
				body.appendChild(row);
			}
			return;
		}
		const entries = trashEntries(this.a.doc);
		this.trashCheckSyncs.clear();
		if (!entries.length) {
			body.appendChild(panelEmpty(t("trashEmpty")));
			this.trashSel.clear();
			this.syncTrashBar();
			return;
		}
		// Checked ids that no longer exist (undone, restored elsewhere)
		// drop out of the selection so the bar never counts ghosts.
		const live = new Set(entries.map(([id]) => id));
		for (const id of [...this.trashSel]) if (!live.has(id)) this.trashSel.delete(id);
		body.classList.toggle("has-sel", this.trashSel.size > 0);
		let group = "";
		for (const [id, entry] of entries) {
			const g = dayGroupLabel(entry.deletedAt);
			if (g !== group) {
				group = g;
				const head = document.createElement("div");
				head.className = "sp-group";
				head.textContent = g;
				body.appendChild(head);
			}
			const row = this.draggableRow(
				entry.el,
				relTime(entry.deletedAt),
				(pt) => this.restoreTrash(id, pt),
				this.trashCheck(id),
			);
			row.appendChild(this.trashRowDelete(id));
			body.appendChild(row);
		}
		this.syncTrashBar();
	}

	// --- boards: icons, templates, preferences ---

	placeBoard(
		hostId: ID,
		pt: { x: number; y: number },
		tpl: import("../state/schema").Template | null,
		parentId: ID | null = null,
	) {
		if (this.a.lockedView()) return;
		if (tpl) {
			const { actions, cardId } = instantiateActions(this.a.doc, tpl, hostId, pt);
			if (parentId && cardId)
				actions.push({ type: "element.patch", id: cardId, patch: { parentId } });
			this.a.store.dispatch({ type: "batch", actions });
			if (cardId) this.a.setSelection([cardId]);
			return;
		}
		const board = createBoard({ parentId: hostId, title: t("untitled") });
		const el = createBoardCard(this.a.doc, hostId, board.id, Math.round(pt.x), Math.round(pt.y));
		el.parentId = parentId;
		this.a.stampBoardColor(el);
		this.a.store.dispatch({
			type: "batch",
			actions: [
				{ type: "board.create", board },
				{ type: "element.create", el },
			],
		});
		this.a.setSelection([el.id]);
	}

	saveAsTemplate(ref: ID) {
		if (this.a.lockedView()) return;
		const tpl = snapshotTemplate(this.a.doc, ref, this.a.doc.boards[ref]?.title ?? "");
		if (!tpl) return;
		this.a.store.dispatch({ type: "template.create", tpl });
		toast(t("tplSaved"), "ok");
	}

	// A second board card pointing at the same board, placed beside the
	// original like a duplicate.
	createShortcut(el: Element) {
		if (this.a.lockedView()) return;
		const ref = boardRefOf(el);
		if (!ref || !this.a.boardId) return;
		const card = createBoardCard(this.a.doc, this.a.boardId, ref, el.x + 24, el.y + 24);
		this.a.stampBoardColor(card);
		this.a.store.dispatch({ type: "element.create", el: card });
		this.a.setSelection([card.id]);
	}

	setBoardIcon(boardId: ID, icon: string | undefined) {
		if (this.a.lockedView()) return;
		// The old icon blob stays: undo restores the 'b:' ref, and the
		// boot-time orphan purge reclaims it once it is truly dead.
		this.a.store.dispatch({ type: "board.patch", id: boardId, patch: { icon } });
	}

	iconPickerFor(boardId: ID, anchor: HTMLElement | DOMRect) {
		if (this.a.lockedView()) return;
		openIconPicker(anchor, {
			title: () => this.a.doc.boards[boardId]?.title ?? "",
			onPick: (icon) => this.setBoardIcon(boardId, icon),
			onUpload: () => this.uploadBoardIcon(boardId),
		});
	}

	uploadBoardIcon(boardId: ID) {
		if (this.a.lockedView()) return;
		const input = document.createElement("input");
		input.type = "file";
		input.name = "board-icon-upload";
		input.accept = "image/*";
		input.addEventListener("change", () => {
			const file = input.files?.[0];
			if (!file) return;
			void (async () => {
				try {
					const { blob } = await prepareImage(file);
					const ref = uid();
					await putBlob(ref, blob);
					this.setBoardIcon(boardId, `b:${ref}`);
				} catch {
					toast(t("imageMissing"), "err");
				}
			})();
		});
		input.click();
	}
}
