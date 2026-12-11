// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { attachPointer } from "../src/canvas/input";
import type { ID } from "../src/state/schema";

// attachPointer wires DOM listeners and forwards to app collaborators;
// the stub below records which gesture entry points each event reaches.
// pointermove/up/cancel listeners live on window, pointerdown/move/click
// on the root element. A gesture only tracks events sharing its
// pointerdown's pointerId, so multi-event tests pin one id per gesture.

function makeApp() {
	const sel = new Set<ID>();
	const app = {
		editingId: null as ID | null,
		spaceDown: false,
		sel,
		doc: {
			elements: {} as Record<string, { id: ID; type: string; locked: boolean; parentId: unknown }>,
		},
		pointerClient: null as { x: number; y: number } | null,
		isTextTarget: vi.fn(() => false),
		editing: { endEdit: vi.fn(), beginEdit: vi.fn() },
		lineHit: vi.fn(() => null),
		cardIdAt: vi.fn(() => null as ID | null),
		boardPoint: vi.fn((e: { clientX?: number; clientY?: number }) => ({
			x: e.clientX ?? 0,
			y: e.clientY ?? 0,
		})),
		cardOrigin: vi.fn(() => ({ x: 0, y: 0 })),
		clickEdits: vi.fn(() => true),
		gestures: {
			startPan: vi.fn(),
			trackGesture: vi.fn(() => () => {}),
			dragMove: vi.fn(),
			endDrag: vi.fn(),
			abortDrag: vi.fn(),
		},
		linegestures: {
			startEndpointGesture: vi.fn(),
			startLineDrag: vi.fn(),
			startConnect: vi.fn(),
		},
		selection: {
			toggleSelect: vi.fn((id: ID) => {
				if (sel.has(id)) sel.delete(id);
				else sel.add(id);
			}),
			selectOnly: vi.fn((id: ID) => {
				sel.clear();
				sel.add(id);
			}),
			setSelection: vi.fn((ids: ID[]) => {
				sel.clear();
				for (const i of ids) sel.add(i);
			}),
			clearSelection: vi.fn(() => sel.clear()),
			setMarquee: vi.fn(),
			marqueeSelect: vi.fn(),
			selectedEls: vi.fn(() => []),
		},
		store: { beginGroup: vi.fn(), endGroup: vi.fn(), dispatch: vi.fn() },
		clipboard: { cloneForDrag: vi.fn(() => null) },
		overlays: { startLabelEdit: vi.fn() },
		creation: { createNoteAt: vi.fn() },
		tools: { contextMenu: vi.fn() },
		ingest: { ingestFileList: vi.fn(), pasteExternal: vi.fn() },
		routing: { boardUrl: vi.fn(() => "#/b/x"), cardDblClick: vi.fn() },
		vp: {
			zoomAt: vi.fn(),
			panBy: vi.fn(),
			toScreen: (x: number, y: number) => ({ x, y }),
			toBoard: (x: number, y: number) => ({ x, y }),
		},
		layer: {
			view: vi.fn(() => undefined),
			elements: vi.fn(() => []),
			rectOf: vi.fn(() => ({ x: 0, y: 0, w: 0, h: 0 })),
			heightOf: vi.fn(() => 0),
			members: vi.fn(() => []),
		},
		prefs: {},
		boardId: "home" as ID | null,
		lockedView: () => false,
		requestRender: vi.fn(),
		guides: [] as unknown[],
		draft: null,
		endDraft: null,
	};
	return app as unknown as App & typeof app;
}

let pid = 100;
const nid = () => pid++;
const pe = (type: string, init: PointerEventInit = {}) =>
	new PointerEvent(type, {
		pointerId: nid(),
		clientX: 100,
		clientY: 100,
		button: 0,
		buttons: 1,
		pointerType: "mouse",
		bubbles: true,
		cancelable: true,
		...init,
	});

let root: HTMLElement;
let openSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
	root = document.createElement("div");
	document.body.appendChild(root);
	openSpy = vi.fn();
	(window as unknown as { open: unknown }).open = openSpy;
});

afterEach(() => {
	root.remove();
	vi.restoreAllMocks();
});

function attach<T extends App>(app: T): T {
	attachPointer(root, app);
	return app;
}

const noteEl = { id: "n1", type: "note", locked: false, parentId: null };
function appWithCard() {
	const app = makeApp();
	app.doc.elements = { n1: noteEl } as never;
	app.cardIdAt.mockReturnValue("n1");
	return app;
}

describe("background gestures", () => {
	it("mouse drag on empty canvas marquees and selects on release", () => {
		const app = attach(makeApp());
		const id = nid();
		root.dispatchEvent(pe("pointerdown", { pointerId: id, clientX: 100, clientY: 100 }));
		window.dispatchEvent(pe("pointermove", { pointerId: id, clientX: 160, clientY: 140 }));
		expect(app.selection.setMarquee).toHaveBeenCalledWith({ x1: 100, y1: 100, x2: 160, y2: 140 });
		window.dispatchEvent(pe("pointerup", { pointerId: id, buttons: 0 }));
		expect(app.selection.marqueeSelect).toHaveBeenCalledWith(false);
		expect(app.selection.setMarquee).toHaveBeenLastCalledWith(null);
	});

	it("mouse tap on empty canvas clears the selection", () => {
		const app = attach(makeApp());
		const id = nid();
		root.dispatchEvent(pe("pointerdown", { pointerId: id }));
		window.dispatchEvent(pe("pointerup", { pointerId: id, buttons: 0 }));
		expect(app.selection.clearSelection).toHaveBeenCalled();
		expect(app.selection.marqueeSelect).not.toHaveBeenCalled();
	});

	it("mouse drag on a line body selects and starts a line drag", () => {
		const app = attach(makeApp());
		app.lineHit.mockReturnValue({ kind: "body", id: "l1" } as never);
		root.dispatchEvent(pe("pointerdown"));
		expect(app.selection.selectOnly).toHaveBeenCalledWith("l1");
		expect(app.linegestures.startLineDrag).toHaveBeenCalledWith("l1", expect.anything());
	});

	it("shift+down on a line body toggles selection without a drag", () => {
		const app = attach(makeApp());
		app.lineHit.mockReturnValue({ kind: "body", id: "l1" } as never);
		root.dispatchEvent(pe("pointerdown", { shiftKey: true }));
		expect(app.selection.toggleSelect).toHaveBeenCalledWith("l1");
		expect(app.linegestures.startLineDrag).not.toHaveBeenCalled();
	});

	it("down on a line endpoint starts an endpoint gesture", () => {
		const app = attach(makeApp());
		app.lineHit.mockReturnValue({ kind: "end", id: "l1", which: "to" } as never);
		root.dispatchEvent(pe("pointerdown"));
		expect(app.linegestures.startEndpointGesture).toHaveBeenCalledWith(
			"l1",
			"to",
			expect.anything(),
		);
	});
});

describe("card gestures", () => {
	it("down on a card selects it, drag moves, release ends the group", () => {
		const app = attach(appWithCard());
		const id = nid();
		root.dispatchEvent(pe("pointerdown", { pointerId: id, clientX: 100, clientY: 100 }));
		expect(app.selection.selectOnly).toHaveBeenCalledWith("n1");
		window.dispatchEvent(pe("pointermove", { pointerId: id, clientX: 140, clientY: 120 }));
		expect(app.store.beginGroup).toHaveBeenCalled();
		expect(app.gestures.dragMove).toHaveBeenCalled();
		window.dispatchEvent(pe("pointerup", { pointerId: id, buttons: 0 }));
		expect(app.gestures.endDrag).toHaveBeenCalled();
		expect(app.store.endGroup).toHaveBeenCalledWith("move");
	});

	it("click without move on a selected card begins editing", () => {
		const app = attach(appWithCard());
		app.sel.add("n1");
		const id = nid();
		root.dispatchEvent(pe("pointerdown", { pointerId: id }));
		window.dispatchEvent(pe("pointerup", { pointerId: id, buttons: 0 }));
		expect(app.gestures.dragMove).not.toHaveBeenCalled();
		expect(app.editing.beginEdit).toHaveBeenCalledWith("n1", { x: 100, y: 100 });
	});

	it("shift+down toggles selection and never arms a drag", () => {
		const app = attach(appWithCard());
		const id = nid();
		root.dispatchEvent(pe("pointerdown", { pointerId: id, shiftKey: true }));
		expect(app.selection.toggleSelect).toHaveBeenCalledWith("n1");
		window.dispatchEvent(pe("pointermove", { pointerId: id, clientX: 200, clientY: 200 }));
		expect(app.gestures.dragMove).not.toHaveBeenCalled();
	});

	it("a second mouse pointer does not start a parallel gesture", () => {
		const app = attach(appWithCard());
		const id1 = nid();
		const id2 = nid();
		root.dispatchEvent(pe("pointerdown", { pointerId: id1 }));
		root.dispatchEvent(pe("pointerdown", { pointerId: id2 }));
		expect(app.cardIdAt).toHaveBeenCalledTimes(1);
		expect(app.selection.selectOnly).toHaveBeenCalledTimes(1);
	});

	it("touch tap on an unselected card selects on release", () => {
		const app = attach(appWithCard());
		const id = nid();
		root.dispatchEvent(pe("pointerdown", { pointerId: id, pointerType: "touch" }));
		expect(app.selection.selectOnly).not.toHaveBeenCalled();
		window.dispatchEvent(pe("pointerup", { pointerId: id, pointerType: "touch", buttons: 0 }));
		expect(app.selection.selectOnly).toHaveBeenCalledWith("n1");
	});

	it("touch drag on an unselected card pans instead of dragging", () => {
		const app = attach(appWithCard());
		const id = nid();
		root.dispatchEvent(
			pe("pointerdown", { pointerId: id, pointerType: "touch", clientX: 100, clientY: 100 }),
		);
		window.dispatchEvent(
			pe("pointermove", {
				pointerId: id,
				pointerType: "touch",
				clientX: 130,
				clientY: 130,
				buttons: 1,
			}),
		);
		expect(app.gestures.startPan).toHaveBeenCalled();
		expect(app.gestures.dragMove).not.toHaveBeenCalled();
		window.dispatchEvent(pe("pointerup", { pointerId: id, pointerType: "touch", buttons: 0 }));
	});
});

describe("pinch", () => {
	it("two touch pointers zoom and pan the viewport", () => {
		const app = attach(makeApp());
		const f1 = nid();
		const f2 = nid();
		root.dispatchEvent(
			pe("pointerdown", { pointerId: f1, pointerType: "touch", clientX: 100, clientY: 100 }),
		);
		root.dispatchEvent(
			pe("pointerdown", { pointerId: f2, pointerType: "touch", clientX: 200, clientY: 100 }),
		);
		// The pinch tracker listens on root, not window.
		root.dispatchEvent(
			pe("pointermove", {
				pointerId: f1,
				pointerType: "touch",
				clientX: 120,
				clientY: 100,
				buttons: 1,
			}),
		);
		root.dispatchEvent(
			pe("pointermove", {
				pointerId: f2,
				pointerType: "touch",
				clientX: 220,
				clientY: 110,
				buttons: 1,
			}),
		);
		expect(app.vp.zoomAt).toHaveBeenCalled();
		expect(app.vp.panBy).toHaveBeenCalled();
		window.dispatchEvent(pe("pointerup", { pointerId: f1, pointerType: "touch", buttons: 0 }));
		window.dispatchEvent(pe("pointerup", { pointerId: f2, pointerType: "touch", buttons: 0 }));
	});
});

describe("wheel and pan", () => {
	it("plain wheel pans, ctrl/cmd wheel zooms, shift swaps axes", () => {
		const app = attach(makeApp());
		root.dispatchEvent(new WheelEvent("wheel", { deltaX: 0, deltaY: 100, cancelable: true }));
		expect(app.vp.panBy).toHaveBeenLastCalledWith(-0, -100);
		// happy-dom's WheelEvent drops modifier keys from the init dict.
		const zoom = new WheelEvent("wheel", { deltaX: 0, deltaY: 100, cancelable: true });
		Object.defineProperty(zoom, "ctrlKey", { value: true });
		root.dispatchEvent(zoom);
		expect(app.vp.zoomAt).toHaveBeenCalled();
		const shifted = new WheelEvent("wheel", { deltaX: 0, deltaY: 100, cancelable: true });
		Object.defineProperty(shifted, "shiftKey", { value: true });
		root.dispatchEvent(shifted);
		expect(app.vp.panBy).toHaveBeenLastCalledWith(-100, -0);
	});

	it("middle button pans and swallows wheel input while held", () => {
		const app = attach(makeApp());
		root.dispatchEvent(pe("pointerdown", { button: 1, buttons: 4 }));
		expect(app.gestures.startPan).toHaveBeenCalled();
		const w = new WheelEvent("wheel", { deltaX: 10, deltaY: 10, cancelable: true });
		root.dispatchEvent(w);
		expect(w.defaultPrevented).toBe(true);
		expect(app.vp.panBy).not.toHaveBeenCalledWith(-10, -10);
	});
});

describe("chrome events", () => {
	it("contextmenu is suppressed and routed to the tool menu", () => {
		const app = attach(makeApp());
		const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
		root.dispatchEvent(e);
		expect(e.defaultPrevented).toBe(true);
		expect(app.tools.contextMenu).toHaveBeenCalledWith(e);
	});

	it("dblclick on empty canvas creates a note at the point", () => {
		const app = attach(makeApp());
		const card = document.createElement("div");
		root.appendChild(card);
		card.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 55, clientY: 66 }));
		expect(app.creation.createNoteAt).toHaveBeenCalledWith(55, 66, { x: 55, y: 66 });
	});

	it("dblclick on a card routes to cardDblClick", () => {
		const app = attach(appWithCard());
		const card = document.createElement("div");
		card.className = "card";
		root.appendChild(card);
		card.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		expect(app.routing.cardDblClick).toHaveBeenCalledWith("n1", expect.anything());
	});

	it("dblclick on a line opens the label editor", () => {
		const app = attach(makeApp());
		app.lineHit.mockReturnValue({ kind: "body", id: "l1" } as never);
		root.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
		expect(app.overlays.startLabelEdit).toHaveBeenCalledWith("l1");
	});

	it("http links inside non-editing cards open externally, others do not", () => {
		attach(makeApp());
		const card = document.createElement("div");
		card.className = "card";
		const a = document.createElement("a");
		a.setAttribute("href", "https://example.com/x");
		card.appendChild(a);
		root.appendChild(card);
		a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
		expect(openSpy).toHaveBeenCalledWith("https://example.com/x", "_blank", "noopener");

		const b = document.createElement("a");
		b.setAttribute("href", "#/b/home");
		card.appendChild(b);
		b.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
		expect(openSpy.mock.calls.filter((c) => c[1] === "_blank")).toHaveLength(1);
	});

	it("pointerdown outside an editing card ends the edit", () => {
		const app = attach(makeApp());
		app.editingId = "n9";
		const editingNode = document.createElement("div");
		app.layer.view.mockReturnValue({ node: editingNode } as never);
		root.dispatchEvent(pe("pointerdown"));
		expect(app.editing.endEdit).toHaveBeenCalled();
	});

	it("drop hands files to ingest at the board point", () => {
		const app = attach(makeApp());
		const file = { name: "a.png" };
		const e = new Event("drop", { bubbles: true, cancelable: true }) as Event & {
			dataTransfer: { files: unknown[] };
			clientX: number;
			clientY: number;
		};
		e.dataTransfer = { files: [file] };
		e.clientX = 33;
		e.clientY = 44;
		root.dispatchEvent(e);
		expect(app.ingest.ingestFileList).toHaveBeenCalledWith([file], { x: 33, y: 44 });
	});

	it("window paste forwards the event to ingest", () => {
		const app = attach(makeApp());
		const e = new Event("paste");
		window.dispatchEvent(e);
		expect(app.ingest.pasteExternal).toHaveBeenCalledWith(e);
	});
});
