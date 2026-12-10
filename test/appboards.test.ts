// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { Boards, crumbJumpLists } from "../src/app/boards";
import { Deletion } from "../src/app/deletion";
import { createBoard, createBoardCard, createNote, emptyDoc, type ID } from "../src/state/schema";
import { Store } from "../src/state/store";

function boardsDoc() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "Home" });
	const p1 = createBoard({ id: "p1", title: "Alpha", parentId: "home" });
	const p2 = createBoard({ id: "p2", title: "Beta", parentId: "home" });
	const lone = createBoard({ id: "lone", title: "Solo" });
	d.boards = { home, p1, p2, lone };
	return d;
}

describe("crumbJumpLists", () => {
	it("returns parent, same-parent siblings by recency and recent fallbacks", () => {
		const d = boardsDoc();
		d.boards.p1!.modifiedAt = 10;
		d.boards.p2!.modifiedAt = 30;
		d.boards.lone!.modifiedAt = 20;
		const { parent, siblings, recent } = crumbJumpLists(d, "p1", ["lone", "p2", "gone"]);
		expect(parent?.id).toBe("home");
		expect(siblings.map((b) => b.id)).toEqual(["p2"]);
		// p2 is already listed as a sibling, lone is the recent fallback.
		expect(recent.map((b) => b.id)).toEqual(["lone"]);
	});

	it("root boards have no parent and siblings share the null parent", () => {
		const d = boardsDoc();
		const { parent, siblings } = crumbJumpLists(d, "lone", []);
		expect(parent).toBeNull();
		expect(siblings.map((b) => b.id)).toEqual(["home"]);
	});

	it("missing board and empty recents degrade cleanly", () => {
		const d = boardsDoc();
		expect(crumbJumpLists(d, "nope", [])).toEqual({ parent: null, siblings: [], recent: [] });
		const { parent, siblings, recent } = crumbJumpLists(d, "home", ["missing"]);
		expect(parent).toBeNull();
		expect(siblings.map((b) => b.id)).toEqual(["lone"]);
		expect(recent).toEqual([]);
	});
});

function boardsApp() {
	const d = boardsDoc();
	const store = new Store(d);
	const sel = new Set<ID>();
	const opened: ID[] = [];
	const app = {
		doc: d,
		store,
		sel,
		boardId: "home" as ID | null,
		prefs: { recentBoards: [] as ID[] },
		lockedView: () => false,
		filterIds: new Set<ID>(),
		editing: { endEdit: () => {} },
		requestRender: () => {},
		selection: {
			setSelection: (ids: Iterable<ID>) => {
				sel.clear();
				for (const id of ids) sel.add(id);
			},
		},
		routing: { openBoard: (id: ID) => opened.push(id) },
		creation: { stampBoardColor: () => {} },
		layer: {
			canvasCounts: () => new Map<ID, number>([["home", 3]]),
			rectOf: (e: { x: number; y: number; w?: number }) => ({
				x: e.x,
				y: e.y,
				w: e.w ?? 240,
				h: 100,
			}),
			members: () => [],
		},
	};
	return { d, store, app: app as unknown as App, sel, opened };
}

describe("Boards tree + ops", () => {
	it("boardsList nests children under roots in createdAt order", () => {
		const { app } = boardsApp();
		const b = new Boards(app);
		const rows = b.boardsList();
		expect(rows.map((r) => r.id)).toEqual(["home", "p1", "p2", "lone"]);
		expect(rows.find((r) => r.id === "p1")!.depth).toBe(1);
		expect(rows.find((r) => r.id === "lone")!.depth).toBe(0);
		expect(rows.find((r) => r.id === "home")!.current).toBe(true);
		expect(rows.find((r) => r.id === "home")!.cards).toBe(3);
	});

	it("toggleCollapsed flips and rows report it", () => {
		const { app } = boardsApp();
		const b = new Boards(app);
		b.toggleCollapsed("home");
		expect(b.boardsList().find((r) => r.id === "home")!.collapsed).toBe(true);
		b.toggleCollapsed("home");
		expect(b.boardsList().find((r) => r.id === "home")!.collapsed).toBe(false);
	});

	it("recentBoardRows follows prefs order and marks the current board", () => {
		const { app } = boardsApp();
		app.prefs.recentBoards = ["p2", "home", "gone"];
		const rows = new Boards(app).recentBoardRows();
		expect(rows.map((r) => r.id)).toEqual(["p2", "home"]);
		expect(rows.find((r) => r.id === "home")!.current).toBe(true);
		expect(rows.every((r) => !r.editable && !r.deletable)).toBe(true);
	});

	it("placeProject with no template creates a root board and navigates", () => {
		const { app, opened } = boardsApp();
		const b = new Boards(app);
		b.placeProject(null);
		const created = Object.values(app.doc.boards).find(
			(x) => x.parentId === null && x.id !== "home" && x.id !== "lone",
		);
		expect(created).toBeDefined();
		expect(opened).toEqual([created!.id]);
	});

	it("placeBoard creates a board plus card on the host board", () => {
		const { app, sel } = boardsApp();
		const b = new Boards(app);
		b.placeBoard("home", { x: 50.4, y: 60.6 }, null);
		const card = Object.values(app.doc.elements).find((e) => "boardRef" in e.content);
		expect(card).toBeDefined();
		expect(card!.x).toBe(50);
		expect(card!.y).toBe(61);
		expect(sel.has(card!.id)).toBe(true);
		const ref = "boardRef" in card!.content ? card!.content.boardRef : null;
		expect(app.doc.boards[ref!]?.parentId).toBe("home");
	});

	it("createShortcut adds a second card for the same board ref", () => {
		const { app, sel } = boardsApp();
		const b = new Boards(app);
		const first = createBoardCard(app.doc, "home", "p1", 0, 0);
		app.doc.elements[first.id] = first;
		b.createShortcut(first);
		const shortcuts = Object.values(app.doc.elements).filter(
			(e) => "boardRef" in e.content && e.content.boardRef === "p1",
		);
		expect(shortcuts).toHaveLength(2);
		expect(sel.has(shortcuts[1]!.id)).toBe(true);
	});

	it("setBoardIcon patches the board and saveAsTemplate snapshots", () => {
		const { app } = boardsApp();
		const b = new Boards(app);
		b.setBoardIcon("home", "g:star");
		expect(app.doc.boards.home!.icon).toBe("g:star");
		const note = createNote(app.doc, "home", 0, 0, "templated");
		app.doc.elements[note.id] = note;
		b.saveAsTemplate("home");
		const tpls = Object.values(app.doc.templates);
		expect(tpls).toHaveLength(1);
		expect(tpls[0]!.elements.map((e) => e.id)).toContain(note.id);
	});

	it("sig changes when board meta, counts, collapse or recents change", () => {
		const { app } = boardsApp();
		const b = new Boards(app);
		const s0 = b.sig();
		b.toggleCollapsed("home");
		expect(b.sig()).not.toBe(s0);
		b.toggleCollapsed("home");
		app.prefs.recentBoards = ["p1"];
		expect(b.sig()).not.toBe(s0);
		app.prefs.recentBoards = [];
		app.doc.boards.p1!.title = "Renamed";
		expect(b.sig()).not.toBe(s0);
	});
});

describe("deleteBoardCascade", () => {
	function cascadeApp() {
		const { app, store, sel, opened } = boardsApp();
		(app as unknown as { deletion: Deletion }).deletion = new Deletion(app);
		return { app, store, sel, opened };
	}

	it("deletes a subtree, sweeps board cards and lands on a surviving board", () => {
		const { app, store, opened } = cascadeApp();
		// p1 has a child; delete p1 while standing on home.
		const child = createBoard({ id: "p1c", title: "Child", parentId: "p1" });
		app.doc.boards.p1c = child;
		const inside = createNote(app.doc, "p1", 0, 0, "inside");
		const card = createBoardCard(app.doc, "home", "p1", 0, 0);
		app.doc.elements[inside.id] = inside;
		app.doc.elements[card.id] = card;
		new Boards(app).deleteBoardCascade("p1");
		expect(app.doc.boards.p1).toBeUndefined();
		expect(app.doc.boards.p1c).toBeUndefined();
		expect(app.doc.elements[inside.id]).toBeUndefined();
		expect(app.doc.elements[card.id]).toBeUndefined();
		expect(opened.length).toBe(0); // we were on home, no reroute needed
		store.undo();
		expect(app.doc.boards.p1).toBeDefined();
		expect(app.doc.elements[inside.id]).toBeDefined();
	});

	it("reroutes to the parent when the open board is deleted", () => {
		const { app, opened } = cascadeApp();
		app.boardId = "p1";
		new Boards(app).deleteBoardCascade("p1");
		expect(app.doc.boards.p1).toBeUndefined();
		expect(opened).toEqual(["home"]);
	});

	it("refuses to delete the last remaining board", () => {
		const d = emptyDoc();
		d.boards = { only: createBoard({ id: "only", title: "Only" }) };
		const store = new Store(d);
		const app = {
			doc: d,
			store,
			sel: new Set<ID>(),
			boardId: "only",
			prefs: {},
			lockedView: () => false,
			filterIds: new Set<ID>(),
			editing: { endEdit: () => {} },
			requestRender: () => {},
			selection: { setSelection: () => {} },
			routing: { openBoard: vi.fn() },
			creation: { stampBoardColor: () => {} },
			layer: {
				canvasCounts: () => new Map(),
				rectOf: () => ({ x: 0, y: 0, w: 1, h: 1 }),
				members: () => [],
			},
		} as unknown as App;
		(app as unknown as { deletion: Deletion }).deletion = new Deletion(app);
		new Boards(app).deleteBoardCascade("only");
		expect(d.boards.only).toBeDefined();
	});
});
