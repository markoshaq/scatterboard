// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import {
	createBoard,
	createBoardCard,
	createColumn,
	createNote,
	createTodo,
	emptyDoc,
	UNSORTED,
} from "../src/state/schema";
import { searchBoard, searchDoc } from "../src/ui/search";

function doc() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "Home Board" });
	const work = createBoard({ id: "work", title: "Work Stuff" });
	d.boards = { home, work };
	return d;
}

describe("searchBoard", () => {
	it("returns [] for an empty query", () => {
		const d = doc();
		const n = createNote(d, "home", 0, 0, "hello");
		d.elements[n.id] = n;
		expect(searchBoard(d, "home", "   ")).toEqual([]);
	});

	it("matches note text case-insensitively and reports the element", () => {
		const d = doc();
		const n = createNote(d, "home", 0, 0, "Buy Oat Milk");
		d.elements[n.id] = n;
		const hits = searchBoard(d, "home", "oat");
		expect(hits).toHaveLength(1);
		expect(hits[0]!.elementId).toBe(n.id);
		expect(hits[0]!.boardId).toBe("home");
		expect(hits[0]!.snippet.toLowerCase()).toContain("oat");
	});

	it("scopes to the requested board only", () => {
		const d = doc();
		const a = createNote(d, "home", 0, 0, "shared needle");
		const b = createNote(d, "work", 0, 0, "shared needle");
		d.elements[a.id] = a;
		d.elements[b.id] = b;
		const hits = searchBoard(d, "home", "needle");
		expect(hits.map((h) => h.elementId)).toEqual([a.id]);
	});

	it("skips unsorted members and anchored comments", () => {
		const d = doc();
		const free = createNote(d, "home", 0, 0, "needle here");
		const member = createNote(d, "home", 0, 0, "needle member");
		member.parentId = UNSORTED;
		const anchor = createNote(d, "home", 0, 0, "anchor");
		const pin = createNote(d, "home", 0, 0, "needle pin");
		pin.anchorId = anchor.id;
		d.elements = { [free.id]: free, [member.id]: member, [anchor.id]: anchor, [pin.id]: pin };
		const hits = searchBoard(d, "home", "needle");
		expect(hits.map((h) => h.elementId)).toEqual([free.id]);
	});

	it("matches todo items, column titles and board-card targets", () => {
		const d = doc();
		const t = createTodo(d, "home", 0, 0);
		if ("todo" in t.content) {
			t.content = {
				todo: {
					...t.content.todo,
					title: "Grocery",
					items: [{ id: "i1", text: "needle item", done: false }],
				},
			};
		}
		const col = createColumn(d, "home", 0, 0, "needle column");
		const card = createBoardCard(d, "home", "work", 0, 0);
		d.elements = { [t.id]: t, [col.id]: col, [card.id]: card };
		const hits = searchBoard(d, "home", "needle");
		expect(hits.map((h) => h.elementId).sort()).toEqual([t.id, col.id].sort());
		// The board card itself matches on its target board's title.
		const boardHits = searchBoard(d, "home", "work stuff");
		expect(boardHits).toHaveLength(1);
		expect(boardHits[0]!.boardId).toBe("work");
		expect(boardHits[0]!.onBoardId).toBe("home");
	});

	it("adds ellipses around long snippets", () => {
		const d = doc();
		const pad = "x".repeat(80);
		const n = createNote(d, "home", 0, 0, `${pad} needle ${pad}`);
		d.elements[n.id] = n;
		const hits = searchBoard(d, "home", "needle");
		expect(hits[0]!.snippet.startsWith("...")).toBe(true);
		expect(hits[0]!.snippet.endsWith("...")).toBe(true);
	});
});

describe("searchDoc", () => {
	it("searches every board and flags unsorted hits", () => {
		const d = doc();
		const a = createNote(d, "home", 0, 0, "needle home");
		const b = createNote(d, "work", 0, 0, "needle work");
		const u = createNote(d, "home", 0, 0, "needle loose");
		u.parentId = UNSORTED;
		d.elements = { [a.id]: a, [b.id]: b, [u.id]: u };
		const hits = searchDoc(d, "needle");
		expect(hits).toHaveLength(3);
		const loose = hits.find((h) => h.elementId === u.id)!;
		expect(loose.unsorted).toBe(true);
		expect(loose.boardTitle).toBe("Home Board");
		const onWork = hits.find((h) => h.elementId === b.id)!;
		expect(onWork.unsorted).toBeUndefined();
		expect(onWork.boardTitle).toBe("Work Stuff");
	});

	it("matches board titles even with no card pointing at them", () => {
		const d = doc();
		const orphan = createBoard({ id: "orphan", title: "needle project" });
		d.boards.orphan = orphan;
		const hits = searchDoc(d, "needle");
		expect(hits).toHaveLength(1);
		expect(hits[0]!.boardId).toBe("orphan");
		expect(hits[0]!.elementId).toBeUndefined();
	});

	it("skips anchored comments and boardRef elements", () => {
		const d = doc();
		const anchor = createNote(d, "home", 0, 0, "a");
		const pin = createNote(d, "home", 0, 0, "needle pinned");
		pin.anchorId = anchor.id;
		const card = createBoardCard(d, "home", "work", 0, 0);
		d.elements = { [anchor.id]: anchor, [pin.id]: pin, [card.id]: card };
		// "needle" only lives in the pinned comment text and nowhere else.
		expect(searchDoc(d, "needle")).toEqual([]);
	});
});
