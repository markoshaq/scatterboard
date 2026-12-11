// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { Comments } from "../src/app/comments";
import { Present } from "../src/app/present";
import { View } from "../src/app/view";
import { openThreadPopup } from "../src/cards/comment";
import {
	createBoard,
	createComment,
	createNote,
	type Doc,
	type Element,
	emptyDoc,
	type ID,
} from "../src/state/schema";
import { Store } from "../src/state/store";

vi.mock("../src/cards/comment", () => ({
	// Faithful to openToolPopup: close() runs the onClose hook, which is
	// what fires on every real dismiss path.
	openThreadPopup: vi.fn(() => {
		const pop = {
			close: vi.fn(),
			onClose: undefined as (() => void) | undefined,
		};
		pop.close.mockImplementation(() => pop.onClose?.());
		return pop;
	}),
}));
const popupMock = vi.mocked(openThreadPopup);

function baseApp() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "H" });
	d.boards = { home };
	const store = new Store(d);
	const sel = new Set<ID>();
	let locked = false;
	let presenting = false;
	let self: { boardId: ID | null; doc: Doc };
	const app = {
		doc: d,
		store,
		boardId: "home" as ID | null,
		sel,
		filterIds: new Set<ID>(),
		prefs: {} as { commentSeen?: Record<string, number> } & Record<string, unknown>,
		presenting,
		overlayOpen: false,
		lockedView: () => locked || (presenting && !!d.boards[self.boardId ?? ""]?.presentOpts?.edit),
		board: () => d.boards[self.boardId ?? ""],
		requestRender: vi.fn(),
		render: vi.fn(),
		renderScene: vi.fn(),
		announce: vi.fn(),
		scheduleSave: vi.fn(),
		docEl: document.createElement("div"),
		topbar: { setZoom: vi.fn() },
		vp: {
			x: 10,
			y: 20,
			z: 1,
			vw: 800,
			vh: 600,
			toBoard: (x: number, y: number) => ({ x: x - 10, y: y - 20 }),
			toScreen: (x: number, y: number) => ({ x: x + 10, y: y + 20 }),
			snapTo: vi.fn(),
			fit: vi.fn(),
		},
		layer: {
			elements: () => [] as Element[],
			members: () => [] as Element[],
			rectOf: (e: Element) => ({ x: e.x, y: e.y, w: e.w ?? 240, h: 100 }),
			view: () => undefined,
			pin: new Set<ID>(),
		},
		panels: { snippetFor: () => "snip", closePanel: vi.fn() },
		present: null as unknown as Present,
		editing: { endEdit: vi.fn() },
		overlays: { commitLabelEdit: vi.fn(), syncPins: vi.fn() },
		selection: {
			selectOnly: vi.fn((id: ID) => {
				sel.clear();
				sel.add(id);
			}),
			setSelection: vi.fn(),
		},
		view: null as unknown as View,
	};
	self = app;
	const a = app as unknown as App;
	(a as unknown as Record<string, unknown>).present = new Present(a);
	(a as unknown as Record<string, unknown>).view = new View(a);
	return {
		d,
		store,
		app: a,
		raw: app,
		sel,
		setLocked: (v: boolean) => {
			locked = v;
		},
		setPresenting: (v: boolean) => {
			presenting = v;
			app.presenting = v;
		},
	};
}

describe("View transforms + fit", () => {
	it("applyTransform writes the snapped transform, far class and zoom readout", () => {
		const { app, raw } = baseApp();
		raw.vp.x = 10.3;
		raw.vp.y = 20.6;
		raw.vp.z = 0.1;
		new View(app).applyTransform();
		expect(raw.docEl.style.transform).toContain("scale(0.1)");
		expect(raw.docEl.classList.contains("far")).toBe(true);
		expect(raw.docEl.style.getPropertyValue("--iz")).toBe("10");
		expect(raw.topbar.setZoom).toHaveBeenCalledWith(0.1);
		// Back above the threshold clears .far.
		raw.vp.z = 1;
		new View(app).applyTransform();
		expect(raw.docEl.classList.contains("far")).toBe(false);
	});

	it("fitView unions all element rects into vp.fit", () => {
		const { app, raw } = baseApp();
		const n1 = createNote(app.doc, "home", 0, 0);
		const n2 = createNote(app.doc, "home", 500, 300);
		app.doc.elements = { [n1.id]: n1, [n2.id]: n2 };
		raw.layer.elements = () => [n1, n2];
		new View(app).fitView();
		expect(raw.vp.fit).toHaveBeenCalledWith(
			expect.objectContaining({ x: 0, y: 0 }),
			expect.anything(),
		);
	});

	it("fitSelection frames only selected elements", () => {
		const { app, raw, sel } = baseApp();
		const n1 = createNote(app.doc, "home", 0, 0);
		const n2 = createNote(app.doc, "home", 900, 900);
		app.doc.elements = { [n1.id]: n1, [n2.id]: n2 };
		sel.add(n2.id);
		new View(app).fitSelection();
		const r = raw.vp.fit.mock.calls[0]![0] as { x: number; y: number };
		expect(r.x).toBe(900);
		expect(r.y).toBe(900);
	});

	it("viewCenter + centerOn use the viewport transform", () => {
		const { app, raw } = baseApp();
		const v = new View(app);
		expect(v.viewCenter()).toEqual({ x: 390, y: 280 });
		v.centerOn({ x: 100, y: 50, w: 200, h: 100 });
		expect(raw.vp.snapTo).toHaveBeenCalledWith({ x: 400 - 200 * 1, y: 300 - 100 * 1, z: 1 });
	});

	it("toggleGrid flips board.grid and toasts; locked view blocks", () => {
		const { app, store, setLocked } = baseApp();
		const v = new View(app);
		v.toggleGrid();
		expect(app.doc.boards.home!.grid).toBe(false);
		v.toggleGrid();
		expect(app.doc.boards.home!.grid).toBe(true);
		setLocked(true);
		const rev = store.rev;
		v.toggleGrid();
		expect(store.rev).toBe(rev);
	});
});

describe("Present mode", () => {
	beforeEach(() => {
		document.body.classList.remove("presenting", "hide-comments");
	});

	it("locked() is true only while presenting with prevent-editing on", () => {
		const { app, raw, setPresenting } = baseApp();
		const p = app.present;
		expect(p.locked()).toBe(false);
		setPresenting(true);
		expect(p.locked()).toBe(false);
		app.doc.boards.home!.presentOpts = { edit: true };
		expect(p.locked()).toBe(true);
		setPresenting(false);
		expect(p.locked()).toBe(false);
		raw.presenting = false;
	});

	it("enter/exit toggle presenting state and body classes", () => {
		const { app, raw, setPresenting } = baseApp();
		const p = app.present;
		p.enter();
		expect(raw.presenting).toBe(true);
		expect(document.body.classList.contains("presenting")).toBe(true);
		expect(raw.editing.endEdit).toHaveBeenCalled();
		expect(raw.overlays.commitLabelEdit).toHaveBeenCalled();
		expect(raw.panels.closePanel).toHaveBeenCalled();
		p.exit();
		expect(raw.presenting).toBe(false);
		expect(document.body.classList.contains("presenting")).toBe(false);
		setPresenting(true);
		app.doc.boards.home!.presentOpts = { comments: true };
		p.enter(); // already presenting: no-op
		delete app.doc.boards.home!.presentOpts;
		p.exit();
	});

	it("enter refuses while an overlay is open or no board is active", () => {
		const { app, raw } = baseApp();
		raw.overlayOpen = true;
		app.present.enter();
		expect(raw.presenting).toBe(false);
		raw.overlayOpen = false;
		raw.boardId = null;
		app.present.enter();
		expect(raw.presenting).toBe(false);
	});

	it("setOpts merges present options without an undo entry", () => {
		const { app } = baseApp();
		app.present.setOpts({ focus: true, comments: false });
		expect(app.doc.boards.home!.presentOpts).toEqual({ focus: true, comments: false });
		app.present.setOpts({ focus: false });
		expect(app.doc.boards.home!.presentOpts).toEqual({ focus: false, comments: false });
	});

	it("dims flags non-selected cards only with focus mode on while presenting", () => {
		const { app, raw, sel, setPresenting } = baseApp();
		const n = createNote(app.doc, "home", 0, 0);
		app.doc.elements[n.id] = n;
		const p = app.present;
		expect(p.dims(n.id)).toBe(false);
		setPresenting(true);
		sel.add("other");
		expect(p.dims(n.id)).toBe(false); // focus opt off
		app.doc.boards.home!.presentOpts = { focus: true };
		expect(p.dims(n.id)).toBe(true);
		sel.add(n.id);
		expect(p.dims(n.id)).toBe(false); // selected cards never dim
		raw.presenting = false;
	});

	it("step walks cards in reading order, selects and fits the landing card", () => {
		const { app, raw, sel } = baseApp();
		const n1 = createNote(app.doc, "home", 0, 0);
		const n2 = createNote(app.doc, "home", 0, 300);
		const n3 = createNote(app.doc, "home", 0, 600);
		for (const e of [n1, n2, n3]) app.doc.elements[e.id] = e;
		raw.layer.elements = () => [n3, n1, n2]; // unsorted input still sorts by rect
		const p = app.present;
		p.step(1);
		expect([...sel]).toEqual([n1.id]); // dir 1 from nothing lands on first
		expect(raw.layer.pin.has(n1.id)).toBe(true);
		expect(raw.vp.fit).toHaveBeenCalled();
		p.step(1);
		expect([...sel]).toEqual([n2.id]);
		p.step(-1);
		expect([...sel]).toEqual([n1.id]);
		p.step(-1);
		expect([...sel]).toEqual([n3.id]); // wraps to last
		expect(raw.announce).toHaveBeenCalled();
	});
});

describe("Comments", () => {
	beforeEach(() => {
		popupMock.mockClear();
	});

	function commentApp() {
		const h = baseApp();
		return h;
	}

	it("addCommentTo spawns an anchored comment beside the card and opens its thread", () => {
		const { app, raw, d } = commentApp();
		const anchor = createNote(d, "home", 100, 50);
		anchor.w = 200;
		d.elements[anchor.id] = anchor;
		new Comments(app).addCommentTo(anchor.id, document.createElement("div"));
		const created = Object.values(d.elements).find((e) => e.type === "comment");
		expect(created).toBeDefined();
		expect(created!.anchorId).toBe(anchor.id);
		expect(created!.x).toBe(324); // rectOf right edge + 24
		expect(popupMock).toHaveBeenCalled();
		expect(raw.prefs.commentSeen?.[created!.id]).toBe(0);
		expect(raw.scheduleSave).toHaveBeenCalled();
		expect(raw.overlays.syncPins).toHaveBeenCalled();
	});

	it("openThread onAdd/onEdit/onDelete patch comment items", () => {
		const { app, d } = commentApp();
		const c = createComment(d, "home", 0, 0);
		d.elements[c.id] = c;
		const comments = new Comments(app);
		comments.openThread(c.id, new DOMRect(0, 0, 10, 10));
		const opts = popupMock.mock.calls[0]![2] as {
			onAdd: (t: string) => void;
			onEdit: (id: string, t: string) => void;
			onDelete: (id: string) => void;
		};
		opts.onAdd("first");
		let doc = d.elements[c.id]!.content;
		let items = "comment" in doc ? doc.comment.items : [];
		expect(items).toHaveLength(1);
		expect(items[0]!.text).toBe("first");
		opts.onEdit(items[0]!.id, "edited");
		doc = d.elements[c.id]!.content;
		items = "comment" in doc ? doc.comment.items : [];
		expect(items[0]!.text).toBe("edited");
		expect(items[0]!.editedAt).toBeDefined();
		opts.onDelete(items[0]!.id);
		doc = d.elements[c.id]!.content;
		items = "comment" in doc ? doc.comment.items : [];
		expect(items).toHaveLength(0);
	});

	it("closing an emptied anchored thread deletes the comment element", () => {
		const { app, d, store } = commentApp();
		const anchor = createNote(d, "home", 0, 0);
		d.elements[anchor.id] = anchor;
		const c = createComment(d, "home", 0, 0, anchor.id);
		d.elements[c.id] = c;
		const comments = new Comments(app);
		comments.openThread(c.id, new DOMRect(0, 0, 10, 10));
		const pop = popupMock.mock.results[0]!.value as { close: () => void };
		pop.close();
		expect(d.elements[c.id]).toBeUndefined();
		store.undo();
		expect(d.elements[c.id]).toBeDefined();
	});

	it("closing a thread that still has items keeps the comment", () => {
		const { app, d } = commentApp();
		const anchor = createNote(d, "home", 0, 0);
		d.elements[anchor.id] = anchor;
		const c = createComment(d, "home", 0, 0, anchor.id);
		if ("comment" in c.content) {
			c.content = {
				comment: { items: [{ id: "i1", text: "keep me", createdAt: 1 }] },
			};
		}
		d.elements[c.id] = c;
		const comments = new Comments(app);
		comments.openThread(c.id, new DOMRect(0, 0, 10, 10));
		const pop = popupMock.mock.results[0]!.value as { close: () => void };
		pop.close();
		expect(d.elements[c.id]).toBeDefined();
	});

	it("locked view blocks thread mutations", () => {
		const { app, d, raw, setLocked } = commentApp();
		const c = createComment(d, "home", 0, 0);
		d.elements[c.id] = c;
		setLocked(true);
		const comments = new Comments(app);
		comments.openThread(c.id, new DOMRect(0, 0, 10, 10));
		const opts = popupMock.mock.calls[0]![2] as { onAdd: (t: string) => void };
		const rev = raw.store.rev;
		opts.onAdd("nope");
		expect(raw.store.rev).toBe(rev);
	});
});
