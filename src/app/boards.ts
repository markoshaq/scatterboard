import type { App } from "../app";
import { prepareImage } from "../ingest/files";
import { putBlob } from "../persist/blobs";
import {
	type Board,
	boardRefOf,
	createBoard,
	createBoardCard,
	type Doc,
	type Element,
	type ID,
	survivingBoard,
	type Template,
	uid,
} from "../state/schema";
import { builtinTemplates, instantiateActions, snapshotTemplate } from "../state/templates";
import { t } from "../strings";
import type { BoardRow } from "../ui/boardpanel";
import { openIconPicker } from "../ui/iconpicker";
import { ICONS } from "../ui/icons";
import { openNewBoardPicker } from "../ui/newboard";
import { choice, toast } from "../ui/toast";
import { type MenuItem, openMenuPopup } from "../ui/toolpopups";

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

// Board domain: the tree data behind the Boards panel (list rows,
// collapse state, crumb jump menu), board lifecycle ops (cascade
// delete, project/card placement, shortcuts, templates, icons).
// The panel chrome and open* entry points stay in Panels.
export class Boards {
	constructor(private a: App) {}

	collapsedBoards = new Set<ID>();

	toggleCollapsed(id: ID) {
		if (this.collapsedBoards.has(id)) this.collapsedBoards.delete(id);
		else this.collapsedBoards.add(id);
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

	// Data signature for Panels.renderPanel's boards branch: board meta,
	// per-board card counts, collapse state and the open board. Data,
	// not rev: card drags bump the rev every frame while the board list
	// only changes with board meta or card counts.
	sig(): string {
		const boards = Object.values(this.a.doc.boards)
			.map((b) => `${b.id}:${b.title}:${b.icon ?? ""}:${b.parentId ?? ""}:${b.createdAt}`)
			.join("|");
		const counts = [...this.a.layer.canvasCounts()].map(([k, v]) => `${k}=${v}`).join(",");
		// recentBoards is not a board field, but the rows above the tree
		// render it: openBoard on the current board reorders recents
		// without touching any board field or the open-board id.
		const recents = (this.a.prefs.recentBoards ?? []).join(",");
		return `b:${boards}|${counts}|${[...this.collapsedBoards].join(",")}|${this.a.boardId ?? ""}|${recents}`;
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
				onPick: () => this.a.routing.openBoard(parent.id),
			});
		} else {
			items.push({ label: t("boardsAll"), head: true, onPick: () => {} });
		}
		for (const b of siblings) {
			items.push({
				label: b.title || t("untitled"),
				icon: ICONS.board,
				onPick: () => this.a.routing.openBoard(b.id),
			});
		}
		if (recent.length) {
			items.push({ label: t("recentHead"), head: true, onPick: () => {} });
			for (const b of recent) {
				items.push({
					label: b.title || t("untitled"),
					icon: ICONS.board,
					onPick: () => this.a.routing.openBoard(b.id),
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
			// The climb can dead-end inside a parent cycle: only a live,
			// surviving parent is a valid target, anything else falls back
			// so the app never strands on the deleted board.
			target = p && this.a.doc.boards[p] && !deadBoards.has(p) ? p : this.fallbackBoard(deadBoards);
		}
		this.a.store.dispatch({ type: "batch", actions });
		for (const id of deleting) this.a.sel.delete(id);
		if (target) this.a.routing.openBoard(target);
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
	placeProject(tpl: Template | null) {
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
		this.a.routing.openBoard(boardId);
	}

	placeBoard(
		hostId: ID,
		pt: { x: number; y: number },
		tpl: Template | null,
		parentId: ID | null = null,
	) {
		if (this.a.lockedView()) return;
		if (tpl) {
			const { actions, cardId } = instantiateActions(this.a.doc, tpl, hostId, pt);
			if (parentId && cardId)
				actions.push({ type: "element.patch", id: cardId, patch: { parentId } });
			this.a.store.dispatch({ type: "batch", actions });
			if (cardId) this.a.selection.setSelection([cardId]);
			return;
		}
		const board = createBoard({ parentId: hostId, title: t("untitled") });
		const el = createBoardCard(this.a.doc, hostId, board.id, Math.round(pt.x), Math.round(pt.y));
		el.parentId = parentId;
		this.a.creation.stampBoardColor(el);
		this.a.store.dispatch({
			type: "batch",
			actions: [
				{ type: "board.create", board },
				{ type: "element.create", el },
			],
		});
		this.a.selection.setSelection([el.id]);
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
		this.a.creation.stampBoardColor(card);
		this.a.store.dispatch({ type: "element.create", el: card });
		this.a.selection.setSelection([card.id]);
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
