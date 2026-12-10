// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { Clipboard } from "../src/app/clipboard";
import { getClipboard, setClipboard } from "../src/state/clipboard";
import {
	createBoard,
	createColumn,
	createLine,
	createNote,
	type Element,
	emptyDoc,
	type ID,
} from "../src/state/schema";
import { Store } from "../src/state/store";

function clipApp() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "H" });
	const other = createBoard({ id: "other", title: "O" });
	d.boards = { home, other };
	const store = new Store(d);
	const memberMap = new Map<ID, Element[]>();
	let locked = false;
	const app = {
		doc: d,
		store,
		boardId: "home" as ID | null,
		sel: new Set<ID>(),
		lockedView: () => locked,
		selection: {
			selectedEls: () => [...app.sel].map((id) => d.elements[id]).filter((e): e is Element => !!e),
			setSelection: vi.fn((ids: Iterable<ID>) => {
				app.sel = new Set(ids);
			}),
		},
		layer: {
			members: (id: ID) => memberMap.get(id) ?? [],
			rectOf: (e: Element) => ({ x: e.x, y: e.y, w: e.w ?? 240, h: 100 }),
		},
		deletion: { deleteSelection: vi.fn() },
		editing: { offerSyncCopies: vi.fn() },
		cardOrigin: (id: ID) => {
			const e = d.elements[id];
			return e ? { x: e.x, y: e.y } : { x: 0, y: 0 };
		},
	};
	return {
		d,
		store,
		app: app as unknown as App,
		raw: app,
		memberMap,
		setLocked: (v: boolean) => {
			locked = v;
		},
	};
}

function note(d: ReturnType<typeof emptyDoc>, x = 0, y = 0, text = "n") {
	const el = createNote(d, "home", x, y, text);
	d.elements[el.id] = el;
	return el;
}

describe("Clipboard.copySet + copy/cut", () => {
	it("copySet collects selected elements plus column members transitively", () => {
		const { d, app, memberMap } = clipApp();
		const col = createColumn(d, "home", 0, 0, "C");
		const m1 = note(d);
		const inner = createColumn(d, "home", 0, 0, "I");
		const deep = note(d);
		m1.parentId = col.id;
		inner.parentId = col.id;
		deep.parentId = inner.id;
		const free = note(d, 300, 0);
		for (const e of [col, m1, inner, deep, free]) d.elements[e.id] = e;
		memberMap.set(col.id, [m1, inner]);
		memberMap.set(inner.id, [deep]);
		app.sel = new Set([col.id, free.id]);
		const set = new Clipboard(app).copySet();
		expect(set.map((e) => e.id).sort()).toEqual([col.id, m1.id, inner.id, deep.id, free.id].sort());
	});

	it("copySelection fills the internal clipboard; cutSelection deletes after copying", () => {
		const { d, app, raw } = clipApp();
		const n = note(d, 10, 20, "copy me");
		app.sel = new Set([n.id]);
		const cb = new Clipboard(app);
		cb.copySelection();
		expect(getClipboard()?.map((e) => e.id)).toEqual([n.id]);
		cb.cutSelection();
		expect(raw.deletion.deleteSelection).toHaveBeenCalled();
	});

	it("locked view blocks cut and duplicate", () => {
		const { d, app, raw, setLocked } = clipApp();
		const n = note(d);
		app.sel = new Set([n.id]);
		setLocked(true);
		const cb = new Clipboard(app);
		cb.cutSelection();
		cb.duplicateSelection();
		cb.cloneForDrag([n.id]);
		expect(raw.deletion.deleteSelection).not.toHaveBeenCalled();
		expect(Object.keys(d.elements)).toHaveLength(1);
	});
});

describe("Clipboard.duplicate + paste", () => {
	it("duplicateSelection clones with fresh ids offset by 24 and selects the clones", () => {
		const { d, app, raw } = clipApp();
		const n = note(d, 100, 100, "dup");
		app.sel = new Set([n.id]);
		new Clipboard(app).duplicateSelection();
		const clones = Object.values(d.elements).filter((e) => e.id !== n.id);
		expect(clones).toHaveLength(1);
		expect(clones[0]!.x).toBe(124);
		expect(clones[0]!.y).toBe(124);
		expect(app.sel.has(clones[0]!.id)).toBe(true);
		expect(raw.editing.offerSyncCopies).toHaveBeenCalled();
	});

	it("paste clones the internal clipboard onto the current board", () => {
		const { d, app } = clipApp();
		const n = note(d, 0, 0, "paste me");
		setClipboard([n]);
		new Clipboard(app).paste();
		const clones = Object.values(d.elements).filter((e) => e.id !== n.id);
		expect(clones).toHaveLength(1);
		expect(clones[0]!.x).toBe(24);
		expect(clones[0]!.boardId).toBe("home");
		// Pasting again stacks another clone.
		new Clipboard(app).paste();
		expect(Object.keys(d.elements)).toHaveLength(3);
	});

	it("paste is a no-op with an empty clipboard, no board, or locked view", () => {
		const { d, app, raw, setLocked } = clipApp();
		setClipboard([]);
		const cb = new Clipboard(app);
		const rev = raw.store.rev;
		cb.paste();
		expect(raw.store.rev).toBe(rev);
		setClipboard([note(d)]);
		raw.boardId = null;
		cb.paste();
		expect(Object.keys(d.elements)).toHaveLength(1);
		raw.boardId = "home";
		setLocked(true);
		cb.paste();
		expect(Object.keys(d.elements)).toHaveLength(1);
	});

	it("lines keep free ends but re-anchor when the target card was copied too", () => {
		const { d, app } = clipApp();
		const a = note(d, 0, 0, "a");
		const b = note(d, 300, 0, "b");
		const line = createLine(d, "home", { el: a.id, x: 0, y: 0 }, { x: 999, y: 999 });
		d.elements[line.id] = line;
		setClipboard([a, b, line]);
		new Clipboard(app).paste();
		const newLine = Object.values(d.elements).find((e) => e.type === "line" && e.id !== line.id);
		expect(newLine).toBeDefined();
		const c = newLine!.content;
		if ("line" in c) {
			// 'a' cloned along: the from-end re-attaches to the clone.
			expect(c.line.from.el).toBeDefined();
			expect(c.line.from.el).not.toBe(a.id);
			// The free 'to' end stays free.
			expect(c.line.to.el).toBeUndefined();
		}
	});
});

describe("Clipboard.pasteStyles + cloneForDrag", () => {
	it("pasteStyles copies color, labels and heading level onto the selection", () => {
		const { d, app } = clipApp();
		const src = note(d, 0, 0, "style src");
		src.color = "#ff0000";
		src.labels = ["lb1"];
		d.labels.lb1 = { id: "lb1", boardId: "home", name: "L", color: "#fff" };
		const dst = note(d, 300, 0, "dst");
		app.sel = new Set([dst.id]);
		setClipboard([src]);
		new Clipboard(app).pasteStyles();
		expect(d.elements[dst.id]!.color).toBe("#ff0000");
		expect(d.elements[dst.id]!.labels).toEqual(["lb1"]);
	});

	it("pasteStyles skips foreign-board labels and needs a selection", () => {
		const { d, app, raw } = clipApp();
		const src = note(d);
		src.labels = ["foreign"];
		d.labels.foreign = { id: "foreign", boardId: "other", name: "F", color: "#fff" };
		const dst = note(d, 300, 0);
		app.sel = new Set([dst.id]);
		setClipboard([src]);
		new Clipboard(app).pasteStyles();
		// Only the foreign label existed: patch still writes color/labels.
		expect(d.elements[dst.id]!.labels).toEqual([]);
		app.sel = new Set();
		const rev2 = raw.store.rev;
		new Clipboard(app).pasteStyles();
		expect(raw.store.rev).toBe(rev2);
	});

	it("cloneForDrag clones in place and returns new ids plus origins", () => {
		const { d, app, raw } = clipApp();
		const n = note(d, 50, 60);
		const res = new Clipboard(app).cloneForDrag([n.id]);
		expect(res).not.toBeNull();
		expect(res!.ids).toHaveLength(1);
		expect(res!.ids[0]).not.toBe(n.id);
		const clone = d.elements[res!.ids[0]!]!;
		// dx=dy=0: same position.
		expect(clone.x).toBe(50);
		expect(clone.y).toBe(60);
		expect(res!.origins.get(res!.ids[0]!)).toEqual({ x: 50, y: 60 });
		expect(app.sel.has(res!.ids[0]!)).toBe(true);
		expect(raw.store.rev).toBeGreaterThan(0);
	});
});
