// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import type { App } from "../src/app";
import { Trash, trashRangeIds } from "../src/app/trash";
import { createBoard, createNote, type Element, emptyDoc, type ID } from "../src/state/schema";
import { Store } from "../src/state/store";

// Trash against a stub App: only the members the trash bulk actions
// touch (doc, store, boardId, lockedView, selection + colour stamps).
function makePanels(locked = false) {
	const doc = emptyDoc();
	const home = createBoard({ id: "home", title: "Home" });
	doc.boards[home.id] = home;
	const store = new Store(doc);
	const app = {
		doc,
		store,
		boardId: "home",
		lockedView: () => locked,
		selection: { setSelection: () => {} },
		creation: { stampBoardColor: () => {} },
		columnAt: () => null,
	} as unknown as App;
	return { doc, store, panels: new Trash(app) };
}

const trash = (doc: ReturnType<typeof emptyDoc>, text: string): Element => {
	const el = createNote(doc, "home", 0, 0, text);
	doc.trash[el.id] = { el, deletedAt: 1 };
	return el;
};

describe("trash bulk actions", () => {
	it("restore-selected restores only the checked entries in one undoable batch", () => {
		const { doc, store, panels } = makePanels();
		const a = trash(doc, "a");
		const b = trash(doc, "b");
		const c = trash(doc, "c");
		panels.trashSel = new Set<ID>([a.id, c.id]);
		panels.restoreSelectedTrash();

		expect(Object.keys(doc.trash)).toEqual([b.id]);
		expect(doc.elements[a.id]!.content).toMatchObject({ note: { text: "a" } });
		expect(doc.elements[c.id]).toBeDefined();
		expect(doc.elements[b.id]).toBeUndefined();

		store.undo();
		expect(Object.keys(doc.trash).sort()).toEqual([a.id, b.id, c.id].sort());
		expect(doc.elements[a.id]).toBeUndefined();
	});

	it("delete-selected removes exactly the checked entries, skipping stale ids", () => {
		const { doc, store, panels } = makePanels();
		const a = trash(doc, "a");
		const b = trash(doc, "b");
		panels.trashSel = new Set<ID>([a.id, "ghost" as ID]);
		panels.deleteSelectedTrash();

		expect(doc.trash[b.id]).toBeDefined();
		expect(doc.trash[a.id]).toBeUndefined();
		expect(panels.trashSel.size).toBe(0);

		store.undo();
		expect(doc.trash[a.id]).toBeDefined();
	});

	it("locked view blocks both bulk actions", () => {
		const { doc, panels } = makePanels(true);
		const a = trash(doc, "a");
		panels.trashSel = new Set<ID>([a.id]);
		panels.restoreSelectedTrash();
		panels.deleteSelectedTrash();
		expect(doc.trash[a.id]).toBeDefined();
		expect(Object.keys(doc.elements)).toHaveLength(0);
	});

	it("empty selections dispatch nothing", () => {
		const { doc, store, panels } = makePanels();
		trash(doc, "a");
		const rev = store.rev;
		panels.restoreSelectedTrash();
		panels.deleteSelectedTrash();
		expect(store.rev).toBe(rev);
	});
});

describe("trashRangeIds", () => {
	it("returns the inclusive run in list order, either direction", () => {
		const { doc } = makePanels();
		const a = trash(doc, "a");
		const b = trash(doc, "b");
		const c = trash(doc, "c");
		const d = trash(doc, "d");
		// Newest deletedAt renders first: d, c, b, a.
		doc.trash[a.id]!.deletedAt = 1;
		doc.trash[b.id]!.deletedAt = 2;
		doc.trash[c.id]!.deletedAt = 3;
		doc.trash[d.id]!.deletedAt = 4;

		expect(trashRangeIds(doc, b.id, d.id)).toEqual([d.id, c.id, b.id]);
		expect(trashRangeIds(doc, d.id, b.id)).toEqual([d.id, c.id, b.id]);
		expect(trashRangeIds(doc, a.id, c.id)).toEqual([c.id, b.id, a.id]);
		expect(trashRangeIds(doc, b.id, b.id)).toEqual([b.id]);
	});

	it("returns null when the anchor or target left the trash", () => {
		const { doc } = makePanels();
		const a = trash(doc, "a");
		const b = trash(doc, "b");
		expect(trashRangeIds(doc, "ghost" as ID, b.id)).toBeNull();
		expect(trashRangeIds(doc, a.id, "ghost" as ID)).toBeNull();
	});
});
