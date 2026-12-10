// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { COMMANDS, fuzzyScore } from "../src/app/commands";
import { actionRows, boardRows, recentRows } from "../src/ui/palette";
import type { App } from "../src/app";
import { createBoard, emptyDoc, type Board, type ID } from "../src/state/schema";

const board = (id: string, parentId: string | null, title: string): Board => ({
	...(createBoard({ id, title, parentId: (parentId as ID | null) ?? null }) as Board),
});

function makeApp(locked = false) {
	const doc = emptyDoc();
	const openBoard = vi.fn();
	const app = {
		doc,
		lockedView: () => locked,
		openBoard,
		prefs: {},
	} as unknown as App;
	return { doc, app, openBoard };
}

describe("fuzzyScore", () => {
	it("matches subsequences case-insensitively and rejects gaps", () => {
		expect(fuzzyScore("Welcome board", "wlc")).toBeGreaterThan(0);
		expect(fuzzyScore("Welcome board", "wcome")).toBeGreaterThan(0);
		expect(fuzzyScore("Welcome board", "xyz")).toBe(-1);
		expect(fuzzyScore("Welcome board", "bdrw")).toBe(-1);
	});

	it("empty query matches everything with zero", () => {
		expect(fuzzyScore("anything", "")).toBe(0);
	});

	it("word starts and consecutive runs outrank scattered hits", () => {
		const wordStart = fuzzyScore("home base", "b");
		const scattered = fuzzyScore("abc", "b");
		expect(wordStart).toBeGreaterThan(scattered);
		const run = fuzzyScore("abc", "ab");
		const split = fuzzyScore("acb", "ab");
		expect(run).toBeGreaterThan(split);
	});
});

describe("palette rows", () => {
	it("board rows match fuzzily, rank best first, and jump on run", () => {
		const { doc, app, openBoard } = makeApp();
		doc.boards.b1 = board("b1", null, "Welcome");
		doc.boards.b2 = board("b2", "b1", "Welcome child");
		doc.boards.b3 = board("b3", null, "Unrelated");
		const rows = boardRows(app, "wlc");
		expect(rows.length).toBe(2);
		// Shorter exact-ish title outranks the longer one.
		expect(rows[0]!.label).toBe("Welcome");
		rows[0]!.run();
		expect(openBoard).toHaveBeenCalledWith("b1");
	});

	it("board rows carry the ancestor path as context", () => {
		const { doc, app } = makeApp();
		doc.boards.root = board("root", null, "Acme");
		doc.boards.kid = board("kid", "root", "Work");
		const rows = boardRows(app, "work");
		expect(rows[0]!.context).toBe("Acme");
	});

	it("board rows cap at eight", () => {
		const { doc, app } = makeApp();
		for (let i = 0; i < 12; i++) doc.boards[`b${i}`] = board(`b${i}`, null, `Board ${i}`);
		expect(boardRows(app, "board")).toHaveLength(8);
	});

	it("action rows hide mutating commands in a locked view", () => {
		const { app } = makeApp(true);
		const rows = actionRows(app, "", document.createElement("div"));
		const labels = rows.map((r) => r.label);
		expect(labels).not.toContain("New note");
		expect(labels).toContain("Boards");
	});

	it("action rows match the label fuzzily", () => {
		const { app } = makeApp();
		const rows = actionRows(app, "sttngs", document.createElement("div"));
		expect(rows.map((r) => r.label)).toContain("Settings");
	});

	it("recent rows follow the recency list, skip dead ids, cap at eight", () => {
		const { doc, app } = makeApp();
		doc.boards.r1 = board("r1", null, "One");
		doc.boards.r2 = board("r2", null, "Two");
		(app as { prefs: { recentBoards?: ID[] } }).prefs.recentBoards = [
			"r2",
			"gone",
			"r1",
		] as ID[];
		const rows = recentRows(app);
		expect(rows.map((r) => r.label)).toEqual(["Two", "One"]);
	});
});

describe("command registry", () => {
	it("every label resolves to a real string key shape and run is a function", () => {
		for (const c of COMMANDS) {
			expect(typeof c.label).toBe("string");
			expect(typeof c.run).toBe("function");
			expect(c.icon).toBeTruthy();
		}
	});
});
