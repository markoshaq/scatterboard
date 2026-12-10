// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { COMMANDS } from "../src/app/commands";
import { Labels } from "../src/app/labels";
import {
	createBoard,
	createLabel,
	createLine,
	createNote,
	type Element,
	emptyDoc,
	type ID,
} from "../src/state/schema";
import { Store } from "../src/state/store";

function labelsApp() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "H" });
	const other = createBoard({ id: "other", title: "O" });
	d.boards = { home, other };
	const store = new Store(d);
	const app = {
		doc: d,
		store,
		boardId: "home" as ID | null,
		sel: new Set<ID>(),
		selection: {
			selectedEls: () => [...app.sel].map((id) => d.elements[id]).filter((e): e is Element => !!e),
		},
	};
	return { d, store, app: app as unknown as App, raw: app };
}

function note(d: ReturnType<typeof emptyDoc>, x = 0, y = 0) {
	const el = createNote(d, "home", x, y, "n");
	d.elements[el.id] = el;
	return el;
}

describe("Labels.boardLabels + labelApplied", () => {
	it("lists only this board's labels sorted by name", () => {
		const { d, app } = labelsApp();
		const b = createLabel("home", "zeta", "#fff");
		const a = createLabel("home", "alpha", "#fff");
		const foreign = createLabel("other", "aaa", "#fff");
		d.labels = { [b.id]: b, [a.id]: a, [foreign.id]: foreign };
		expect(new Labels(app).boardLabels().map((l) => l.name)).toEqual(["alpha", "zeta"]);
	});

	it("labelApplied reports all/some/none across non-line targets", () => {
		const { d, app } = labelsApp();
		const lb = createLabel("home", "L", "#fff");
		d.labels[lb.id] = lb;
		const n1 = note(d);
		const n2 = note(d, 100, 0);
		const n3 = note(d, 200, 0);
		n1.labels = [lb.id];
		n2.labels = [lb.id];
		const line = createLine(d, "home", { x: 0, y: 0 }, { x: 1, y: 1 });
		line.labels = [lb.id];
		for (const e of [n1, n2, n3, line]) d.elements[e.id] = e;
		const labels = new Labels(app);
		app.sel = new Set([n1.id, n2.id, n3.id, line.id]);
		// n3 lacks it, the line is excluded from targets.
		expect(labels.labelApplied(lb.id)).toBe("some");
		app.sel = new Set([n1.id, n2.id, line.id]);
		expect(labels.labelApplied(lb.id)).toBe("all");
		app.sel = new Set([n3.id]);
		expect(labels.labelApplied(lb.id)).toBe("none");
		app.sel = new Set();
		expect(labels.labelApplied(lb.id)).toBe("none");
	});
});

describe("Labels.toggleLabel + createLabel + deleteLabel", () => {
	it("toggleLabel applies to all targets when not fully applied, removes when full", () => {
		const { d, app, store } = labelsApp();
		const lb = createLabel("home", "L", "#fff");
		d.labels[lb.id] = lb;
		const n1 = note(d);
		const n2 = note(d, 100, 0);
		for (const e of [n1, n2]) d.elements[e.id] = e;
		app.sel = new Set([n1.id, n2.id]);
		const labels = new Labels(app);
		labels.toggleLabel(lb.id);
		expect(d.elements[n1.id]!.labels).toEqual([lb.id]);
		expect(d.elements[n2.id]!.labels).toEqual([lb.id]);
		labels.toggleLabel(lb.id);
		expect(d.elements[n1.id]!.labels).toEqual([]);
		expect(d.elements[n2.id]!.labels).toEqual([]);
		store.undo();
		expect(d.elements[n1.id]!.labels).toEqual([lb.id]);
		store.undo();
		expect(d.elements[n1.id]!.labels).toEqual([]);
	});

	it("toggleLabel skips line elements", () => {
		const { d, app } = labelsApp();
		const lb = createLabel("home", "L", "#fff");
		d.labels[lb.id] = lb;
		const line = createLine(d, "home", { x: 0, y: 0 }, { x: 5, y: 5 });
		const n = note(d);
		d.elements[line.id] = line;
		d.elements[n.id] = n;
		app.sel = new Set([line.id, n.id]);
		new Labels(app).toggleLabel(lb.id);
		expect(d.elements[line.id]!.labels).toEqual([]);
		expect(d.elements[n.id]!.labels).toEqual([lb.id]);
	});

	it("createLabel makes a board label and applies it to targets", () => {
		const { d, app } = labelsApp();
		const n = note(d);
		app.sel = new Set([n.id]);
		new Labels(app).createLabel("Fresh");
		const created = Object.values(d.labels).find((l) => l.name === "Fresh");
		expect(created?.boardId).toBe("home");
		expect(d.elements[n.id]!.labels).toEqual([created!.id]);
	});

	it("deleteLabel removes the label and strips it from every element", () => {
		const { d, app, store } = labelsApp();
		const lb = createLabel("home", "L", "#fff");
		d.labels[lb.id] = lb;
		const n = note(d);
		n.labels = [lb.id];
		const other = note(d, 100, 0);
		other.labels = [lb.id, "keep"];
		for (const e of [n, other]) d.elements[e.id] = e;
		d.labels.keep = { id: "keep", boardId: "home", name: "K", color: "#fff" };
		new Labels(app).deleteLabel(lb.id);
		expect(d.labels[lb.id]).toBeUndefined();
		expect(d.elements[n.id]!.labels).toEqual([]);
		expect(d.elements[other.id]!.labels).toEqual(["keep"]);
		store.undo();
		expect(d.labels[lb.id]).toBeDefined();
	});
});

describe("Labels reactions", () => {
	it("activeReactions is the intersection across targets", () => {
		const { d, app } = labelsApp();
		const n1 = note(d);
		const n2 = note(d, 100, 0);
		n1.reactions = ["👍", "🎉"];
		n2.reactions = ["👍"];
		for (const e of [n1, n2]) d.elements[e.id] = e;
		app.sel = new Set([n1.id, n2.id]);
		expect([...new Labels(app).activeReactions()]).toEqual(["👍"]);
	});

	it("toggleReaction adds to all, then removes from all", () => {
		const { d, app } = labelsApp();
		const n1 = note(d);
		const n2 = note(d, 100, 0);
		for (const e of [n1, n2]) d.elements[e.id] = e;
		app.sel = new Set([n1.id, n2.id]);
		const labels = new Labels(app);
		labels.toggleReaction("🔥");
		expect(d.elements[n1.id]!.reactions).toEqual(["🔥"]);
		expect(d.elements[n2.id]!.reactions).toEqual(["🔥"]);
		labels.toggleReaction("🔥");
		expect(d.elements[n1.id]!.reactions).toBeUndefined();
		expect(d.elements[n2.id]!.reactions).toBeUndefined();
	});
});

describe("COMMANDS registry", () => {
	function cmdApp() {
		const d = emptyDoc();
		d.boards = { home: createBoard({ id: "home", title: "H" }) };
		const spies = {
			createFromRail: vi.fn(),
			newProject: vi.fn(),
			undo: vi.fn(),
			redo: vi.fn(),
			presentToggle: vi.fn(),
			toggleGrid: vi.fn(),
			fitView: vi.fn(),
			openBoards: vi.fn(),
			openUnsorted: vi.fn(),
			openTrash: vi.fn(),
			openSearch: vi.fn(),
			openExportMenu: vi.fn(),
			openSettings: vi.fn(),
			scheduleSave: vi.fn(),
			requestRender: vi.fn(),
		};
		let locked = false;
		const app = {
			doc: d,
			lockedView: () => locked,
			prefs: {} as { minimap?: boolean },
			store: { undo: spies.undo, redo: spies.redo },
			creation: { createFromRail: spies.createFromRail },
			boards: { newProject: spies.newProject },
			present: { toggle: spies.presentToggle },
			view: { toggleGrid: spies.toggleGrid, fitView: spies.fitView },
			panels: {
				openBoards: spies.openBoards,
				openUnsorted: spies.openUnsorted,
				openTrash: spies.openTrash,
				openSearch: spies.openSearch,
			},
			exporter: { openExportMenu: spies.openExportMenu },
			settings: { openSettings: spies.openSettings },
			scheduleSave: spies.scheduleSave,
			requestRender: spies.requestRender,
		};
		return {
			app: app as unknown as App,
			raw: app,
			spies,
			setLocked: (v: boolean) => {
				locked = v;
			},
		};
	}

	const anchor = document.createElement("div");

	it("create commands dispatch to creation and boards", () => {
		const { app, spies } = cmdApp();
		for (const id of ["new-note", "new-todo", "new-table"]) {
			COMMANDS.find((c) => c.id === id)!.run(app, anchor);
		}
		expect(spies.createFromRail.mock.calls.map((c) => c[0])).toEqual(["note", "todo", "table"]);
		COMMANDS.find((c) => c.id === "new-board")!.run(app, anchor);
		expect(spies.newProject).toHaveBeenCalledWith(anchor);
	});

	it("undo/redo respect locked view", () => {
		const { app, spies, setLocked } = cmdApp();
		const undo = COMMANDS.find((c) => c.id === "undo")!;
		const redo = COMMANDS.find((c) => c.id === "redo")!;
		undo.run(app, anchor);
		redo.run(app, anchor);
		expect(spies.undo).toHaveBeenCalled();
		expect(spies.redo).toHaveBeenCalled();
		spies.undo.mockClear();
		setLocked(true);
		undo.run(app, anchor);
		expect(spies.undo).not.toHaveBeenCalled();
	});

	it("view and panel commands reach their collaborators", () => {
		const { app, spies, raw } = cmdApp();
		COMMANDS.find((c) => c.id === "present")!.run(app, anchor);
		COMMANDS.find((c) => c.id === "grid")!.run(app, anchor);
		COMMANDS.find((c) => c.id === "fit")!.run(app, anchor);
		for (const id of ["boards", "unsorted", "trash", "search"]) {
			COMMANDS.find((c) => c.id === id)!.run(app, anchor);
		}
		COMMANDS.find((c) => c.id === "export")!.run(app, anchor);
		COMMANDS.find((c) => c.id === "settings")!.run(app, anchor);
		expect(spies.presentToggle).toHaveBeenCalled();
		expect(spies.toggleGrid).toHaveBeenCalled();
		expect(spies.fitView).toHaveBeenCalled();
		expect(spies.openBoards).toHaveBeenCalled();
		expect(spies.openUnsorted).toHaveBeenCalled();
		expect(spies.openTrash).toHaveBeenCalled();
		expect(spies.openSearch).toHaveBeenCalled();
		expect(spies.openExportMenu).toHaveBeenCalledWith(anchor);
		expect(spies.openSettings).toHaveBeenCalledWith(anchor);
		// minimap toggles the pref off then back on.
		COMMANDS.find((c) => c.id === "minimap")!.run(app, anchor);
		expect(raw.prefs.minimap).toBe(false);
		COMMANDS.find((c) => c.id === "minimap")!.run(app, anchor);
		expect(raw.prefs.minimap).toBeUndefined();
		expect(spies.scheduleSave).toHaveBeenCalled();
		expect(spies.requestRender).toHaveBeenCalled();
	});

	it("mutating flags mark the editing commands", () => {
		const mutating = COMMANDS.filter((c) => c.mutating).map((c) => c.id);
		expect(mutating).toEqual(expect.arrayContaining(["new-note", "undo", "redo"]));
		expect(COMMANDS.find((c) => c.id === "search")!.mutating).toBeUndefined();
	});
});
