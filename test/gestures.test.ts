// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { Gestures } from "../src/app/gestures";
import { LineGestures } from "../src/app/linegestures";
import { Viewport } from "../src/canvas/viewport";
import { CardsLayer } from "../src/cards/layer";
import type { CardEvents } from "../src/cards/note";
import {
	createBoard,
	createColumn,
	createLine,
	createNote,
	type Element,
	emptyDoc,
	type ID,
	lineDoc,
} from "../src/state/schema";
import { Store } from "../src/state/store";

// Drives the real Gestures/LineGestures classes: Store applies actions to
// a live Doc, CardsLayer mounts real card views so class/transform hints
// are observable, Viewport maps client coords 1:1 (x=y=z defaults).

const events: CardEvents = {
	onTextInput: () => {},
	onContent: () => {},
	onMeasure: () => {},
	onResizeHandle: () => {},
	onEditEnd: () => {},
	onLinkPopup: () => {},
	onEditField: () => {},
	onCellFocus: () => {},
};

let pid = 1;
const nid = () => pid++;
const pev = (type: string, init: PointerEventInit = {}) =>
	new PointerEvent(type, {
		pointerId: nid(),
		clientX: 0,
		clientY: 0,
		button: 0,
		buttons: 1,
		pointerType: "mouse",
		...init,
	});

function harness() {
	const d = emptyDoc();
	d.boards.home = createBoard({ id: "home", title: "Home" });
	const store = new Store(d);
	const vp = new Viewport();
	vp.setSize(1200, 900);
	let rev = 0;
	const layer = new CardsLayer(d, vp, events, () => rev);
	layer.boardId = "home";
	document.body.appendChild(layer.node);

	const raw = {
		doc: d,
		store,
		vp,
		layer,
		sel: new Set<ID>(),
		boardId: "home" as ID | null,
		prefs: {} as { noOverlap?: boolean },
		locked: false,
		lockedView() {
			return this.locked;
		},
		boardPoint: (e: { clientX: number; clientY: number }) => vp.toBoard(e.clientX, e.clientY),
		requestRender: vi.fn(),
		guides: [] as unknown[],
		draft: null as unknown,
		endDraft: null as unknown,
		gestures: undefined as unknown as Gestures,
		linegestures: undefined as unknown as LineGestures,
		selection: {
			selectedEls: () => [...raw.sel].map((id) => d.elements[id]).filter((e): e is Element => !!e),
			setSelection: vi.fn((ids: ID[]) => {
				raw.sel = new Set(ids);
			}),
		},
		deletion: { deleteSelection: vi.fn() },
		clipboard: { cloneForDrag: vi.fn(() => null) },
	};
	const app = raw as unknown as App;
	raw.gestures = new Gestures(app);
	raw.linegestures = new LineGestures(app);
	return {
		app,
		raw,
		store,
		doc: d,
		vp,
		layer,
		gestures: raw.gestures,
		lineGestures: raw.linegestures,
		sync: () => {
			rev++;
			layer.sync(raw.sel, null, false);
		},
		add: (el: Element) => {
			store.dispatch({ type: "element.create", el });
			rev++;
			layer.sync(raw.sel, null, false);
			return el;
		},
	};
}

function makeNote(h: ReturnType<typeof harness>, x: number, y: number) {
	return h.add(createNote(h.doc, "home", x, y, "hi"));
}

afterEach(() => {
	document.body.innerHTML = "";
	(document as unknown as { elementsFromPoint?: unknown }).elementsFromPoint = undefined;
});

describe("card drag", () => {
	it("dragMove translates the card and endDrag settles the gesture", () => {
		const h = harness();
		const n = makeNote(h, 100, 100);
		h.raw.sel.add(n.id);
		const origins = new Map([[n.id, { x: n.x, y: n.y }]]);
		h.gestures.dragMove(
			[n.id],
			origins,
			{ x: 100, y: 100 },
			pev("pointermove", { clientX: 140, clientY: 130 }),
		);
		expect(h.doc.elements[n.id]?.x).toBe(140);
		expect(h.doc.elements[n.id]?.y).toBe(130);
		expect(h.gestures.dragging).toBe(true);
		h.gestures.endDrag();
		expect(h.gestures.dragging).toBe(false);
		expect(h.gestures.liftDelta(n.id)).toBeNull();
	});

	it("dragging a column member out refiles it to the canvas", () => {
		const h = harness();
		const col = h.add(createColumn(h.doc, "home", 300, 100, "Col"));
		const m = makeNote(h, 310, 140);
		h.store.dispatch({ type: "element.patch", id: m.id, patch: { parentId: col.id } });
		h.sync();
		expect(h.doc.elements[m.id]?.parentId).toBe(col.id);
		const origins = new Map([[m.id, { x: m.x, y: m.y }]]);
		// Pointer lands far outside the column rect.
		h.gestures.dragMove(
			[m.id],
			origins,
			{ x: 310, y: 140 },
			pev("pointermove", { clientX: 900, clientY: 700 }),
		);
		expect(h.doc.elements[m.id]?.parentId).toBeNull();
		h.gestures.endDrag();
	});

	it("dragging a member inside its column lifts it and commits a slot z", () => {
		const h = harness();
		const col = h.add(createColumn(h.doc, "home", 300, 100, "Col"));
		const m1 = makeNote(h, 310, 140);
		const m2 = makeNote(h, 310, 260);
		for (const m of [m1, m2]) {
			h.store.dispatch({ type: "element.patch", id: m.id, patch: { parentId: col.id } });
		}
		h.sync();
		const z0 = h.doc.elements[m1.id]!.z;
		const origins = new Map([[m1.id, { x: m1.x, y: m1.y }]]);
		// The column auto-stacks members and its rect is only ~174px tall;
		// (320, 255) lands inside it, below m2's midpoint for a new slot.
		h.gestures.dragMove(
			[m1.id],
			origins,
			{ x: 310, y: 140 },
			pev("pointermove", { clientX: 320, clientY: 255 }),
		);
		expect(h.gestures.liftMember()).toEqual({ colId: col.id, memberId: m1.id });
		expect(h.gestures.liftDelta(m1.id)).not.toBeNull();
		h.gestures.endDrag();
		expect(h.gestures.liftMember()).toBeNull();
		expect(h.doc.elements[m1.id]!.z).not.toBe(z0);
	});

	it("dropping on a column files the card into it", () => {
		const h = harness();
		const col = h.add(createColumn(h.doc, "home", 500, 100, "Col"));
		const n = makeNote(h, 100, 500);
		h.raw.sel.add(n.id);
		const origins = new Map([[n.id, { x: n.x, y: n.y }]]);
		// Column rect covers roughly x 500..800; aim inside it.
		h.gestures.dragMove(
			[n.id],
			origins,
			{ x: 100, y: 500 },
			pev("pointermove", { clientX: 600, clientY: 160 }),
		);
		h.gestures.endDrag();
		expect(h.doc.elements[n.id]?.parentId).toBe(col.id);
	});

	it("hovering the trash hints, dropping deletes the selection", () => {
		const trash = document.createElement("div");
		trash.className = "rail-trash";
		trash.getBoundingClientRect = () =>
			({ left: 0, top: 0, right: 60, bottom: 60, width: 60, height: 60, x: 0, y: 0 }) as DOMRect;
		document.body.appendChild(trash);
		const h = harness();
		const n = makeNote(h, 10, 10);
		h.raw.sel.add(n.id);
		const origins = new Map([[n.id, { x: n.x, y: n.y }]]);
		h.gestures.dragMove(
			[n.id],
			origins,
			{ x: 10, y: 10 },
			pev("pointermove", { clientX: 20, clientY: 20 }),
		);
		expect(document.body.classList.contains("over-trash")).toBe(true);
		expect(trash.classList.contains("drop-hint")).toBe(true);
		h.gestures.endDrag(pev("pointerup", { buttons: 0 }));
		expect(h.raw.deletion.deleteSelection).toHaveBeenCalled();
		expect(document.body.classList.contains("over-trash")).toBe(false);
	});

	it("lockedView freezes dragMove and endDrag clears chrome only", () => {
		const h = harness();
		const n = makeNote(h, 100, 100);
		h.raw.sel.add(n.id);
		h.raw.locked = true;
		const origins = new Map([[n.id, { x: n.x, y: n.y }]]);
		h.gestures.dragMove(
			[n.id],
			origins,
			{ x: 100, y: 100 },
			pev("pointermove", { clientX: 300, clientY: 300 }),
		);
		expect(h.doc.elements[n.id]?.x).toBe(100);
		h.gestures.endDrag();
		expect(h.doc.elements[n.id]?.x).toBe(100);
	});
});

describe("resize and pan", () => {
	it("startResize patches width inside clamps and ends a resize group", () => {
		const h = harness();
		const n = makeNote(h, 100, 100);
		const w0 = h.doc.elements[n.id]!.w ?? 0;
		const id = nid();
		h.gestures.startResize(n.id, pev("pointerdown", { pointerId: id, clientX: 300, clientY: 100 }));
		window.dispatchEvent(pev("pointermove", { pointerId: id, clientX: 340, clientY: 100 }));
		expect(h.doc.elements[n.id]!.w).toBe(w0 + 40);
		window.dispatchEvent(
			pev("pointerup", { pointerId: id, clientX: 340, clientY: 100, buttons: 0 }),
		);
		expect(h.raw.sel.has(n.id)).toBe(true);
	});

	it("startPan pans the viewport by client deltas until release", () => {
		const h = harness();
		const id = nid();
		h.gestures.startPan(pev("pointerdown", { pointerId: id, clientX: 100, clientY: 100 }));
		window.dispatchEvent(pev("pointermove", { pointerId: id, clientX: 130, clientY: 90 }));
		expect(h.vp.x).toBe(30);
		expect(h.vp.y).toBe(-10);
		window.dispatchEvent(pev("pointerup", { pointerId: id, buttons: 0 }));
		window.dispatchEvent(pev("pointermove", { pointerId: id, clientX: 200, clientY: 200 }));
		expect(h.vp.x).toBe(30);
	});

	it("cancelGestures releases tracked pointers so moves stop panning", () => {
		const h = harness();
		const id = nid();
		h.gestures.startPan(pev("pointerdown", { pointerId: id, clientX: 0, clientY: 0 }));
		h.gestures.cancelGestures();
		window.dispatchEvent(pev("pointermove", { pointerId: id, clientX: 50, clientY: 50 }));
		expect(h.vp.x).toBe(0);
		expect(h.vp.y).toBe(0);
	});
});

describe("overlap prevention", () => {
	it("pushOverlaps shifts a neighbour off the selected card", () => {
		const h = harness();
		h.raw.prefs.noOverlap = true;
		const a = makeNote(h, 100, 100);
		const b = makeNote(h, 120, 120);
		h.raw.sel.add(a.id);
		h.gestures.pushOverlaps();
		const rb = h.doc.elements[b.id]!;
		expect(rb.x !== 120 || rb.y !== 120).toBe(true);
	});

	it("pushOverlaps is a no-op without the pref", () => {
		const h = harness();
		const a = makeNote(h, 100, 100);
		const b = makeNote(h, 120, 120);
		h.raw.sel.add(a.id);
		h.gestures.pushOverlaps();
		expect(h.doc.elements[b.id]!.x).toBe(120);
		expect(h.doc.elements[b.id]!.y).toBe(120);
	});
});

describe("line gestures", () => {
	function freeLine(h: ReturnType<typeof harness>) {
		return h.add(createLine(h.doc, "home", { x: 0, y: 0 }, { x: 100, y: 100 }));
	}

	it("startLineDrag translates both ends and up keeps them free", () => {
		const h = harness();
		(document as unknown as { elementsFromPoint: unknown }).elementsFromPoint = () => [];
		const l = freeLine(h);
		const id = nid();
		h.lineGestures.startLineDrag(
			l.id,
			pev("pointerdown", { pointerId: id, clientX: 10, clientY: 10 }),
		);
		window.dispatchEvent(pev("pointermove", { pointerId: id, clientX: 40, clientY: 50 }));
		const mid = lineDoc(h.doc.elements[l.id]!);
		expect(mid?.from.x).toBe(30);
		expect(mid?.from.y).toBe(40);
		window.dispatchEvent(pev("pointerup", { pointerId: id, clientX: 40, clientY: 50, buttons: 0 }));
		const end = lineDoc(h.doc.elements[l.id]!);
		expect(end?.from).toEqual({ x: 30, y: 40 });
		expect(end?.to).toEqual({ x: 130, y: 140 });
		expect(end?.from.el).toBeUndefined();
	});

	it("pointercancel mid-drag restores the original endpoints", () => {
		const h = harness();
		const l = freeLine(h);
		const id = nid();
		h.lineGestures.startLineDrag(
			l.id,
			pev("pointerdown", { pointerId: id, clientX: 10, clientY: 10 }),
		);
		window.dispatchEvent(pev("pointermove", { pointerId: id, clientX: 60, clientY: 60 }));
		window.dispatchEvent(pev("pointercancel", { pointerId: id, buttons: 0 }));
		const c = lineDoc(h.doc.elements[l.id]!);
		expect(c?.from).toEqual({ x: 0, y: 0 });
		expect(c?.to).toEqual({ x: 100, y: 100 });
	});

	it("endpoint tap cycles the marker, endpoint drag re-anchors on a card", () => {
		const h = harness();
		const l = freeLine(h);
		const id = nid();
		// Tap (no move) cycles fromMarker none -> arrow.
		h.lineGestures.startEndpointGesture(l.id, "from", pev("pointerdown", { pointerId: id }));
		window.dispatchEvent(
			pev("pointerup", { pointerId: id, clientX: 0, clientY: 0, buttons: 0, detail: 1 }),
		);
		expect(lineDoc(h.doc.elements[l.id]!)?.fromMarker).toBe("arrow");

		// Drag the "to" end over a card: it gains an el anchor.
		const card = document.createElement("div");
		card.className = "card";
		card.dataset.id = "n-target";
		(document as unknown as { elementsFromPoint: unknown }).elementsFromPoint = () => [card];
		const id2 = nid();
		h.lineGestures.startEndpointGesture(
			l.id,
			"to",
			pev("pointerdown", { pointerId: id2, clientX: 100, clientY: 100 }),
		);
		window.dispatchEvent(pev("pointermove", { pointerId: id2, clientX: 300, clientY: 300 }));
		expect(h.app.endDraft).not.toBeNull();
		window.dispatchEvent(
			pev("pointerup", { pointerId: id2, clientX: 300, clientY: 300, buttons: 0 }),
		);
		const c = lineDoc(h.doc.elements[l.id]!);
		expect(c?.to.el).toBe("n-target");
		expect(h.app.endDraft).toBeNull();
	});

	it("startConnect drafts a line and creates it on drop over a card", () => {
		const h = harness();
		const src = makeNote(h, 100, 100);
		const tgt = makeNote(h, 500, 100);
		const card = document.createElement("div");
		card.className = "card";
		card.dataset.id = tgt.id;
		(document as unknown as { elementsFromPoint: unknown }).elementsFromPoint = () => [card];
		const id = nid();
		h.lineGestures.startConnect(
			src.id,
			pev("pointerdown", { pointerId: id, clientX: 200, clientY: 150 }),
		);
		expect(h.app.draft).not.toBeNull();
		window.dispatchEvent(pev("pointermove", { pointerId: id, clientX: 450, clientY: 150 }));
		window.dispatchEvent(
			pev("pointerup", { pointerId: id, clientX: 450, clientY: 150, buttons: 0 }),
		);
		expect(h.app.draft).toBeNull();
		const created = Object.values(h.doc.elements).find(
			(e) => e.type === "line" && lineDoc(e)?.from.el === src.id,
		);
		expect(created).toBeDefined();
		expect(lineDoc(created!)?.to.el).toBe(tgt.id);
		expect(h.raw.sel.has(created!.id)).toBe(true);
	});
});
