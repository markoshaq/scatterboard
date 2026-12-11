// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Viewport } from "../src/canvas/viewport";
import { CardsLayer } from "../src/cards/layer";
import type { CardEvents } from "../src/cards/note";
import type { TableCard } from "../src/cards/table";
import { createBoard, createTable, type Doc, emptyDoc, type TableDoc } from "../src/state/schema";

function doc(): Doc {
	const d = emptyDoc();
	d.boards.home = createBoard({ id: "home", title: "Home" });
	return d;
}

function tableDoc(d: Doc, id: string): TableDoc {
	const el = d.elements[id];
	if (!el) throw new Error(`no element ${id}`);
	return (el.content as { table: TableDoc }).table;
}

// onContent writes straight back into the doc, mirroring how the app's
// store action replaces element content before the next sync.
function harness(d: Doc, t: ReturnType<typeof createTable>) {
	let rev = 0;
	const vp = new Viewport();
	vp.vw = 4000;
	vp.vh = 3000;
	const events: CardEvents = {
		onTextInput: () => {},
		onContent: (id, content) => {
			const el = d.elements[id];
			if (el) el.content = content;
		},
		onMeasure: () => {},
		onResizeHandle: () => {},
		onEditEnd: () => {},
		onLinkPopup: () => {},
		onEditField: () => {},
		onCellFocus: () => {},
	};
	const layer = new CardsLayer(d, vp, events, () => rev);
	layer.boardId = "home";
	document.body.appendChild(layer.node);
	const sync = () => {
		rev++;
		layer.sync(new Set(), null, false);
	};
	sync();
	return { layer, sync, view: layer.view(t.id) as TableCard };
}

function cellEl(view: TableCard, r: number, c: number): HTMLElement {
	const el = view.node.querySelector<HTMLElement>(`.tb-cell[data-r="${r}"][data-c="${c}"]`);
	if (!el) throw new Error(`no cell ${r},${c}`);
	return el;
}

function key(el: HTMLElement, k: string, init: KeyboardEventInit = {}) {
	el.dispatchEvent(
		new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }),
	);
}

describe("TableCard editing", () => {
	it("beginEdit focuses the first cell without text-editing", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit();
		expect(view.editing).toBe(true);
		expect(view.cellFocused()).toBe(true);
		expect(view.focusedCell()).toEqual({ r: 0, c: 0 });
	});

	it("dblclick on a cell enters text-edit mode", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit();
		cellEl(view, 1, 2).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		expect(view.focusedCell()).toEqual({ r: 1, c: 2 });
		const el = cellEl(view, 1, 2);
		expect(el.contentEditable).toBe("true");
		expect(el.classList.contains("focused")).toBe(true);
	});

	it("typing into an editing cell pushes the new text", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit();
		const el = cellEl(view, 0, 1);
		el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		el.textContent = "hello";
		el.dispatchEvent(new Event("input", { bubbles: true }));
		expect(tableDoc(d, t.id).cells[0]?.[1]?.text).toBe("hello");
	});

	it("arrow keys move focus across the grid", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit(undefined, "cell");
		expect(view.focusedCell()).toEqual({ r: 0, c: 0 });
		key(cellEl(view, 0, 0), "ArrowRight");
		expect(view.focusedCell()).toEqual({ r: 0, c: 1 });
		key(cellEl(view, 0, 1), "ArrowDown");
		expect(view.focusedCell()).toEqual({ r: 1, c: 1 });
		key(cellEl(view, 1, 1), "Tab");
		expect(view.focusedCell()).toEqual({ r: 1, c: 2 });
		// Tab past the last column wraps to the next row.
		key(cellEl(view, 1, 2), "Tab");
		expect(view.focusedCell()).toEqual({ r: 2, c: 0 });
	});

	it("Enter while editing moves focus down a row", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit(undefined, "cell-edit");
		expect(view.focusedCell()).toEqual({ r: 0, c: 0 });
		key(cellEl(view, 0, 0), "Enter");
		expect(view.focusedCell()).toEqual({ r: 1, c: 0 });
	});

	it("Delete clears the focused cell", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const td = tableDoc(d, t.id);
		td.cells[0]![0] = { text: "wipe me" };
		const { view, sync } = harness(d, t);
		view.beginEdit(undefined, "cell");
		key(cellEl(view, 0, 0), "Delete");
		expect(tableDoc(d, t.id).cells[0]?.[0]?.text).toBe("");
		sync();
	});

	it("Alt+Arrow inserts a row or column at the focus edge", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit(undefined, "cell");
		key(cellEl(view, 1, 1), "ArrowDown", { altKey: true });
		expect(tableDoc(d, t.id).cells).toHaveLength(5);
		key(cellEl(view, 1, 1), "ArrowRight", { altKey: true });
		expect(tableDoc(d, t.id).cells[0]).toHaveLength(4);
	});

	it("rail ops patch the focused cell and clear it", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit(undefined, "cell");
		view.patchFocused({ type: "number", color: "#f00" });
		let cell = tableDoc(d, t.id).cells[0]?.[0];
		expect(cell?.type).toBe("number");
		expect(cell?.color).toBe("#f00");
		// undefined clears the key, ElementPatch semantics.
		view.patchFocused({ color: undefined });
		cell = tableDoc(d, t.id).cells[0]?.[0];
		expect(cell?.color).toBeUndefined();
		cellEl(view, 2, 2).dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		view.patchFocused({ text: "typed" });
		expect(tableDoc(d, t.id).cells[2]?.[2]?.text).toBe("typed");
		view.clearFocusedCell();
		expect(tableDoc(d, t.id).cells[2]?.[2]?.text).toBe("");
	});

	it("title and caption fields edit and push content", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit(undefined, "title");
		const titleEl = view.node.querySelector<HTMLElement>(".tb-title")!;
		expect(titleEl.contentEditable).toBe("true");
		titleEl.textContent = "Budget";
		titleEl.dispatchEvent(new Event("input", { bubbles: true }));
		expect(tableDoc(d, t.id).title).toBe("Budget");
	});

	it("endEdit leaves editing mode and clears focus", () => {
		const d = doc();
		const t = createTable(d, "home", 0, 0);
		d.elements[t.id] = t;
		const { view } = harness(d, t);
		view.beginEdit(undefined, "cell-edit");
		view.endEdit();
		expect(view.editing).toBe(false);
		expect(view.cellFocused()).toBe(false);
	});
});
