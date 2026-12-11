import type { App } from "../app";
import type { Action } from "../state/actions";
import {
	type Doc,
	type Element,
	type ID,
	type LineEnd,
	nextZ,
	type TrashEntry,
	UNSORTED,
} from "../state/schema";
import { relTime, t } from "../strings";
import { ICONS } from "../ui/icons";
import { dayGroupLabel, panelEmpty } from "../ui/panel";
import { must } from "../util";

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

// Trash panel domain: restore/delete ops (single, all, bulk), the
// bulk-selection state, the inline action bar, and the row widgets
// the panel renderer seats. Render orchestration stays in Panels.
export class Trash {
	constructor(private a: App) {}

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

	reset() {
		this.trashSel.clear();
		this.trashAnchor = null;
		this.trashCheckSyncs.clear();
		this.trashConfirm = false;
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
		if (el.color === undefined) this.a.creation.stampBoardColor(el);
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
		this.a.selection.setSelection([el.id]);
	}

	// Trash panel 'Restore all': cards return to their home board (the
	// open one when it is gone) at their original positions, columns
	// trashed in the same batch keep their members. One undoable batch.
	restoreAllTrash() {
		// Source-z order: new z values are handed out in iteration order,
		// so sorting here keeps stacking and column order intact.
		this.restoreTrashBatch(Object.entries(this.a.doc.trash).sort((a, b) => a[1].el.z - b[1].el.z));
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
			const boardId = must(target.get(id));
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
		if (created.length) this.a.selection.setSelection(created);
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
			this.a.panels.panel?.body.classList.toggle("has-sel", this.trashSel.size > 0);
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
				this.a.panels.lastPanelSig = "";
				this.a.panels.renderPanel();
			});
			row.append(q, yes, no);
		});
		return del;
	}

	// The bulk action bar: count plus restore/delete, swapping to an
	// inline confirm for the destructive one. Content rebuilds on every
	// sync since the confirm state swaps the rows.
	buildTrashBar(): HTMLElement {
		const bar = document.createElement("div");
		bar.className = "sp-bulkbar";
		bar.hidden = true;
		this.trashBar = bar;
		return bar;
	}

	private syncTrashBar() {
		const bar = this.trashBar;
		if (!bar || this.a.panels.panelKind !== "trash") return;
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

	// The trash branch of Panels.renderPanel: day-grouped rows with
	// check + hover-delete widgets, empty state, and selection pruning.
	renderRows(body: HTMLElement) {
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
			const row = this.a.panels.draggableRow(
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
}
