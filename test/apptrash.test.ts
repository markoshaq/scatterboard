// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../src/app";
import { Trash, trashRangeIds } from "../src/app/trash";
import { createBoard, createNote, emptyDoc, type ID } from "../src/state/schema";
import { Store } from "../src/state/store";

function trashDoc() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "H" });
	d.boards = { home };
	return d;
}

function trashEntry(d: ReturnType<typeof trashDoc>, id: string, deletedAt: number) {
	const el = createNote(d, "home", 0, 0, `note ${id}`);
	d.trash[id] = { el, deletedAt };
	return el;
}

describe("trashRangeIds", () => {
	it("returns the inclusive run between anchor and target in list order", () => {
		const d = trashDoc();
		trashEntry(d, "a", 3000);
		trashEntry(d, "b", 2000);
		trashEntry(d, "c", 1000);
		// Newest first: a, b, c.
		expect(trashRangeIds(d, "a", "c")).toEqual(["a", "b", "c"]);
		expect(trashRangeIds(d, "c", "a")).toEqual(["a", "b", "c"]);
		expect(trashRangeIds(d, "a", "b")).toEqual(["a", "b"]);
	});

	it("returns null when either id is gone", () => {
		const d = trashDoc();
		trashEntry(d, "a", 1);
		expect(trashRangeIds(d, "a", "gone")).toBeNull();
		expect(trashRangeIds(d, "gone", "a")).toBeNull();
	});
});

function trashApp() {
	const d = trashDoc();
	const store = new Store(d);
	const sel = new Set<ID>();
	const panelBody = document.createElement("div");
	const app = {
		doc: d,
		store,
		sel,
		boardId: "home" as ID | null,
		lockedView: () => false,
		prefs: {},
		filterIds: new Set<ID>(),
		ingest: { columnAt: () => null },
		creation: { stampBoardColor: () => {} },
		selection: {
			setSelection: (ids: Iterable<ID>) => {
				sel.clear();
				for (const id of ids) sel.add(id);
			},
		},
		panels: {
			panelKind: "trash",
			panel: { body: panelBody },
			lastPanelSig: "",
			renderPanel: () => {},
			draggableRow: (el: { id: ID }, _label: string, _onDrop: unknown, leading?: HTMLElement) => {
				const row = document.createElement("div");
				row.className = "sp-row";
				row.dataset.id = el.id;
				if (leading) row.appendChild(leading);
				return row;
			},
		},
		requestRender: () => {},
	};
	return { d, store, app: app as unknown as App, sel, panelBody };
}

describe("Trash ops", () => {
	beforeEach(() => {
		for (const t of document.querySelectorAll(".toast")) t.remove();
	});

	it("emptyTrash removes every entry as one undoable batch", () => {
		const { d, store, app } = trashApp();
		trashEntry(d, "a", 1);
		trashEntry(d, "b", 2);
		new Trash(app).emptyTrash();
		expect(Object.keys(d.trash)).toHaveLength(0);
		store.undo();
		expect(Object.keys(d.trash)).toHaveLength(2);
	});

	it("emptyTrash is a no-op on an empty trash", () => {
		const { store, app } = trashApp();
		const rev = store.rev;
		new Trash(app).emptyTrash();
		expect(store.rev).toBe(rev);
	});

	it("restoreAllTrash returns entries to their boards in z order", () => {
		const { d, store, app, sel } = trashApp();
		const low = trashEntry(d, "low", 1);
		low.z = 1;
		const high = trashEntry(d, "high", 2);
		high.z = 50;
		new Trash(app).restoreAllTrash();
		expect(d.trash.low).toBeUndefined();
		expect(d.trash.high).toBeUndefined();
		expect(d.elements[low.id]!.boardId).toBe("home");
		expect(d.elements[high.id]!.boardId).toBe("home");
		// z order preserved: the later-z card still stacks above.
		expect(d.elements[high.id]!.z).toBeGreaterThan(d.elements[low.id]!.z);
		expect(sel.has(low.id) && sel.has(high.id)).toBe(true);
		store.undo();
		expect(d.trash.low).toBeDefined();
		expect(d.trash.high).toBeDefined();
	});

	it("restoreAllTrash reroutes entries whose board is gone to the open board", () => {
		const { d, app } = trashApp();
		// The element's boardId points at a board that no longer exists.
		const el = createNote(d, "gone", 5, 5, "homeless");
		d.trash.el = { el, deletedAt: 1 };
		new Trash(app).restoreAllTrash();
		expect(d.elements[el.id]!.boardId).toBe("home");
	});

	it("deleteTrashOne and deleteSelectedTrash remove entries permanently but undoably", () => {
		const { d, store, app } = trashApp();
		trashEntry(d, "a", 1);
		trashEntry(d, "b", 2);
		const t = new Trash(app);
		t.deleteTrashOne("a");
		expect(d.trash.a).toBeUndefined();
		expect(d.trash.b).toBeDefined();
		t.trashSel.add("b");
		t.deleteSelectedTrash();
		expect(d.trash.b).toBeUndefined();
		store.undo();
		store.undo();
		expect(d.trash.a).toBeDefined();
		expect(d.trash.b).toBeDefined();
	});

	it("locked view blocks every trash mutation", () => {
		const { d, store, app } = trashApp();
		trashEntry(d, "a", 1);
		(app as unknown as { lockedView: () => boolean }).lockedView = () => true;
		const t = new Trash(app);
		const rev = store.rev;
		t.emptyTrash();
		t.deleteTrashOne("a");
		t.restoreAllTrash();
		t.deleteSelectedTrash();
		expect(store.rev).toBe(rev);
		expect(d.trash.a).toBeDefined();
	});
});

describe("Trash panel rows + bulk bar", () => {
	beforeEach(() => {
		for (const t of document.querySelectorAll(".toast")) t.remove();
	});

	it("renderRows groups entries by day and seats check + delete widgets", () => {
		const { d, app } = trashApp();
		const now = Date.now();
		trashEntry(d, "today", now);
		trashEntry(d, "week", now - 3 * 24 * 3600 * 1000);
		const body = document.createElement("div");
		new Trash(app).renderRows(body);
		const groups = body.querySelectorAll(".sp-group");
		expect(groups.length).toBe(2);
		expect(body.querySelectorAll(".sp-row")).toHaveLength(2);
		expect(body.querySelectorAll(".due-check")).toHaveLength(2);
		expect(body.querySelectorAll(".sp-row-del")).toHaveLength(2);
	});

	it("the bulk bar counts the selection and its confirm flow deletes it", () => {
		const { d, store, app } = trashApp();
		trashEntry(d, "a", 1);
		trashEntry(d, "b", 2);
		const t = new Trash(app);
		const bar = t.buildTrashBar();
		t.trashSel.add("a");
		t.trashSel.add("b");
		(t as unknown as { syncTrashBar(): void }).syncTrashBar();
		expect(bar.hidden).toBe(false);
		expect(bar.querySelector(".sp-bulk-n")!.textContent).toContain("2");
		const actions = bar.querySelectorAll<HTMLButtonElement>("button.sp-action");
		expect(actions).toHaveLength(2);
		// Second action is the destructive one: it swaps to the confirm row.
		actions[1]!.click();
		expect(bar.querySelector(".bpl-yes")).not.toBeNull();
		bar.querySelector<HTMLButtonElement>(".bpl-yes")!.click();
		expect(d.trash.a).toBeUndefined();
		expect(d.trash.b).toBeUndefined();
		store.undo();
		expect(d.trash.a).toBeDefined();
		expect(d.trash.b).toBeDefined();
	});
});
