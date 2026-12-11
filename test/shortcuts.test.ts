// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { togglePalette } from "../src/ui/palette";
import { attachShortcuts } from "../src/ui/shortcuts";

vi.mock("../src/ui/palette", () => ({ togglePalette: vi.fn() }));

// attachShortcuts wires window listeners once; the app object must be
// stable across tests so a single attach serves the whole file.
const app = {
	overlayOpen: false,
	editingId: null as string | null,
	presenting: false,
	spaceDown: false,
	sel: new Set<string>(),
	lockedView: vi.fn(() => false),
	present: {
		toggle: vi.fn(),
		exit: vi.fn(),
		step: vi.fn(),
	},
	editing: { endEdit: vi.fn(), beginEdit: vi.fn() },
	creation: { chainCreate: vi.fn() },
	clipboard: {
		pasteStyles: vi.fn(),
		cutSelection: vi.fn(),
		copySelection: vi.fn(),
		duplicateSelection: vi.fn(),
	},
	cardops: { zOrder: vi.fn() },
	store: { undo: vi.fn(), redo: vi.fn() },
	selection: {
		selectAll: vi.fn(),
		clearSelection: vi.fn(),
		stepCard: vi.fn(),
		nudge: vi.fn(),
	},
	settings: { toggleTheme: vi.fn(), stepUiScale: vi.fn() },
	routing: { navUp: vi.fn(), enterDrawMode: vi.fn() },
	panels: { openSearch: vi.fn(), fileToUnsorted: vi.fn() },
	vp: { zoomStep: vi.fn(), reset: vi.fn() },
	view: { fitSelection: vi.fn(), fitView: vi.fn() },
	deletion: { deleteSelection: vi.fn() },
	eyedrop: vi.fn(),
	openShortcuts: vi.fn(),
};
attachShortcuts(app as unknown as import("../src/app").App);

function key(k: string, init: KeyboardEventInit = {}, target: EventTarget = window) {
	const e = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init });
	target.dispatchEvent(e);
	return e;
}

beforeEach(() => {
	vi.clearAllMocks();
	app.overlayOpen = false;
	app.editingId = null;
	app.presenting = false;
	app.spaceDown = false;
	app.sel.clear();
	app.lockedView.mockReturnValue(false);
	document.body.innerHTML = "";
});

describe("modal and surface guards", () => {
	it("ignores keys while an overlay is open", () => {
		app.overlayOpen = true;
		key("Delete");
		expect(app.deletion.deleteSelection).not.toHaveBeenCalled();
	});

	it("ignores keys during IME composition", () => {
		key("Delete", { isComposing: true });
		expect(app.deletion.deleteSelection).not.toHaveBeenCalled();
	});

	it("ignores keys targeted inside popup chrome", () => {
		const pop = document.createElement("div");
		pop.className = "tool-pop";
		document.body.appendChild(pop);
		key("Delete", {}, pop);
		expect(app.deletion.deleteSelection).not.toHaveBeenCalled();
	});
});

describe("palette and history chords", () => {
	it("Cmd+K toggles the palette", () => {
		key("k", { metaKey: true });
		expect(togglePalette).toHaveBeenCalledWith(app);
	});

	it("does not toggle the palette mid-edit", () => {
		app.editingId = "el1";
		key("k", { metaKey: true });
		expect(togglePalette).not.toHaveBeenCalled();
	});
});

describe("edit-session keys in text fields", () => {
	it("Escape ends the edit session", () => {
		app.editingId = "el1";
		const input = document.createElement("input");
		document.body.appendChild(input);
		key("Escape", {}, input);
		expect(app.editing.endEdit).toHaveBeenCalled();
	});

	it("Cmd+Enter chains creation", () => {
		app.editingId = "el1";
		const input = document.createElement("input");
		document.body.appendChild(input);
		key("Enter", { metaKey: true }, input);
		expect(app.creation.chainCreate).toHaveBeenCalled();
	});
});

describe("clipboard and history", () => {
	it("Cmd+Z undoes, Cmd+Shift+Z redoes", () => {
		key("z", { metaKey: true });
		expect(app.store.undo).toHaveBeenCalled();
		key("z", { metaKey: true, shiftKey: true });
		expect(app.store.redo).toHaveBeenCalled();
	});

	it("lockedView blocks undo", () => {
		app.lockedView.mockReturnValue(true);
		key("z", { metaKey: true });
		expect(app.store.undo).not.toHaveBeenCalled();
	});

	it("Cmd+X/C/D dispatch clipboard ops", () => {
		key("x", { metaKey: true });
		expect(app.clipboard.cutSelection).toHaveBeenCalled();
		key("c", { metaKey: true });
		expect(app.clipboard.copySelection).toHaveBeenCalled();
		key("d", { metaKey: true });
		expect(app.clipboard.duplicateSelection).toHaveBeenCalled();
	});

	it("Cmd+A selects all", () => {
		key("a", { metaKey: true });
		expect(app.selection.selectAll).toHaveBeenCalled();
	});

	it("Cmd+Shift+D toggles theme, Cmd+Shift+> scales UI", () => {
		key("D", { metaKey: true, shiftKey: true });
		expect(app.settings.toggleTheme).toHaveBeenCalled();
		key(">", { metaKey: true, shiftKey: true });
		expect(app.settings.stepUiScale).toHaveBeenCalledWith(1);
		key("<", { metaKey: true, shiftKey: true });
		expect(app.settings.stepUiScale).toHaveBeenCalledWith(-1);
	});
});

describe("viewport and navigation", () => {
	it("Cmd+=/-/0 zoom, Cmd+U navs up, Cmd+F opens search", () => {
		key("=", { metaKey: true });
		expect(app.vp.zoomStep).toHaveBeenCalledWith(1);
		key("-", { metaKey: true });
		expect(app.vp.zoomStep).toHaveBeenCalledWith(-1);
		key("0", { metaKey: true });
		expect(app.vp.reset).toHaveBeenCalled();
		key("u", { metaKey: true });
		expect(app.routing.navUp).toHaveBeenCalled();
		key("f", { metaKey: true });
		expect(app.panels.openSearch).toHaveBeenCalled();
	});

	it("z fits selection or view depending on selection", () => {
		app.sel.add("a");
		key("z");
		expect(app.view.fitSelection).toHaveBeenCalled();
		app.sel.clear();
		key("z");
		expect(app.view.fitView).toHaveBeenCalled();
	});
});

describe("pan mode and misc keys", () => {
	it("Space holds pan mode on keydown and releases on keyup", () => {
		const dn = key(" ", { code: "Space" });
		expect(app.spaceDown).toBe(true);
		expect(document.body.classList.contains("pan-mode")).toBe(true);
		expect(dn.defaultPrevented).toBe(true);
		window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
		expect(app.spaceDown).toBe(false);
		expect(document.body.classList.contains("pan-mode")).toBe(false);
	});

	it("Delete deletes the selection, Escape clears or exits", () => {
		key("Delete");
		expect(app.deletion.deleteSelection).toHaveBeenCalled();
		key("Escape");
		expect(app.selection.clearSelection).toHaveBeenCalled();
		app.presenting = true;
		key("Escape");
		expect(app.present.exit).toHaveBeenCalled();
	});

	it("i eyedrops, / opens shortcuts, Shift+D enters draw mode", () => {
		key("i");
		expect(app.eyedrop).toHaveBeenCalled();
		key("/");
		expect(app.openShortcuts).toHaveBeenCalled();
		key("d", { shiftKey: true, code: "KeyD" });
		expect(app.routing.enterDrawMode).toHaveBeenCalled();
	});

	it("arrows nudge, or step slides while presenting", () => {
		key("ArrowLeft");
		expect(app.selection.nudge).toHaveBeenCalledWith(-1, 0);
		key("ArrowRight", { shiftKey: true });
		expect(app.selection.nudge).toHaveBeenCalledWith(10, 0);
		key("ArrowUp");
		expect(app.selection.nudge).toHaveBeenCalledWith(0, -1);
		app.presenting = true;
		key("ArrowDown");
		expect(app.present.step).toHaveBeenCalledWith(1);
		// Shift+arrow still nudges while presenting.
		key("ArrowDown", { shiftKey: true });
		expect(app.selection.nudge).toHaveBeenCalledWith(0, 10);
	});
});

describe("card-level keys", () => {
	function cardEl() {
		const el = document.createElement("div");
		el.className = "card";
		el.dataset.id = "card1";
		document.body.appendChild(el);
		return el;
	}

	it("Tab steps cards in reading order", () => {
		const el = cardEl();
		key("Tab", { shiftKey: true }, el);
		expect(app.selection.stepCard).toHaveBeenCalledWith(-1);
		key("Tab", {}, el);
		expect(app.selection.stepCard).toHaveBeenCalledWith(1);
	});

	it("Enter on a focused card begins its edit", () => {
		const el = cardEl();
		key("Enter", {}, el);
		expect(app.editing.beginEdit).toHaveBeenCalledWith("card1");
	});

	it("arrows on a card nudge the selection when nothing is selected", () => {
		const el = cardEl();
		key("ArrowLeft", {}, el);
		expect(app.selection.nudge).toHaveBeenCalledWith(-1, 0);
	});
});
