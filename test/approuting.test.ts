// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { Routing } from "../src/app/routing";
import {
	createBoard,
	createBoardCard,
	createDocument,
	createImage,
	createNote,
	emptyDoc,
	type ID,
} from "../src/state/schema";
import { Store } from "../src/state/store";

// happy-dom has no Web Animations; openBoard fades .doc on board swaps.
if (!Element.prototype.animate) {
	Element.prototype.animate = (() => ({})) as unknown as typeof Element.prototype.animate;
}

function routingApp() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "Home" });
	const child = createBoard({ id: "child", title: "Child", parentId: "home" });
	const other = createBoard({ id: "other", title: "Other" });
	d.boards = { home, child, other };
	const store = new Store(d);
	const sel = new Set<ID>();
	const filterIds = new Set<ID>();
	const saved: [ID, unknown][] = [];
	const app = {
		doc: d,
		store,
		boardId: "home" as ID | null,
		sel,
		filterIds,
		prefs: { recentBoards: [] as ID[] },
		lockedView: () => false,
		presenting: false,
		docEl: document.createElement("div"),
		vp: {
			snapshot: () => ({ x: 1, y: 2, z: 3 }),
			restore: vi.fn(),
		},
		adapter: {
			saveBoardPos: vi.fn((id: ID, pos: unknown) => saved.push([id, pos])),
			setLastBoard: vi.fn(),
		},
		layer: { boardId: "home" as ID | null },
		panels: {
			closePanel: vi.fn(),
			applyRouteFilter: vi.fn(),
		},
		present: { exit: vi.fn(), enter: vi.fn() },
		editing: {
			endEdit: vi.fn(),
			beginEdit: vi.fn(),
		},
		gestures: { cancelGestures: vi.fn() },
		overlays: { commitLabelEdit: vi.fn() },
		draft: null,
		endDraft: null,
		selection: { setSelection: vi.fn() },
		scheduleSave: vi.fn(),
		requestRender: vi.fn(),
	};
	(app as unknown as Record<string, unknown>).board = () => d.boards[app.boardId ?? ""];
	return { d, store, app: app as unknown as App, raw: app, sel, filterIds, saved };
}

describe("Routing.crumbs + navUp + boardUrl", () => {
	it("crumbs walks the parent chain root-first", () => {
		const { app, raw } = routingApp();
		raw.boardId = "child";
		const r = new Routing(app);
		expect(r.crumbs().map((c) => c.id)).toEqual(["home", "child"]);
		raw.boardId = "other";
		expect(r.crumbs().map((c) => c.id)).toEqual(["other"]);
	});

	it("navUp opens the parent and is a no-op at a root", () => {
		const { app, raw } = routingApp();
		const r = new Routing(app);
		raw.boardId = "child";
		r.navUp();
		expect(raw.boardId).toBe("home");
		r.navUp();
		expect(raw.boardId).toBe("home");
	});

	it("boardUrl carries the board hash", () => {
		const { app } = routingApp();
		expect(new Routing(app).boardUrl("child")).toMatch(/#\/b\/child$/);
	});
});

describe("Routing.openBoard", () => {
	beforeEach(() => {
		location.hash = "";
	});

	it("switches board state, saves the old viewport, updates recents and hash", () => {
		const { app, raw, saved } = routingApp();
		const r = new Routing(app);
		r.openBoard("other");
		expect(raw.boardId).toBe("other");
		expect(raw.layer.boardId).toBe("other");
		expect(saved).toEqual([["home", { x: 1, y: 2, z: 3 }]]);
		expect(raw.prefs.recentBoards).toEqual(["other"]);
		expect(raw.scheduleSave).toHaveBeenCalled();
		expect(location.hash).toBe("#/b/other");
		expect(raw.vp.restore).toHaveBeenCalledWith(undefined);
		// Teardown paths all ran.
		expect(raw.present.exit).toHaveBeenCalled();
		expect(raw.editing.endEdit).toHaveBeenCalled();
		expect(raw.gestures.cancelGestures).toHaveBeenCalled();
		expect(raw.overlays.commitLabelEdit).toHaveBeenCalled();
		expect(raw.panels.closePanel).toHaveBeenCalled();
	});

	it("opening the same board keeps filter params and skips the viewport restore", () => {
		const { app, raw } = routingApp();
		location.hash = "#/b/home?filter_query=abc";
		const r = new Routing(app);
		r.openBoard("home");
		expect(location.hash).toBe("#/b/home?filter_query=abc");
		expect(raw.vp.restore).not.toHaveBeenCalled();
		expect(raw.requestRender).toHaveBeenCalled();
	});

	it("unknown boards are ignored", () => {
		const { app, raw } = routingApp();
		new Routing(app).openBoard("nope");
		expect(raw.boardId).toBe("home");
	});
});

describe("Routing.applyRoute", () => {
	beforeEach(() => {
		location.hash = "";
	});

	it("#/b/<id> opens the board and applies the route filter", () => {
		const { app, raw } = routingApp();
		location.hash = "#/b/other";
		new Routing(app).applyRoute();
		expect(raw.boardId).toBe("other");
		expect(raw.panels.applyRouteFilter).toHaveBeenCalled();
	});

	it("a stale #/e route rewrites to the current board", () => {
		const { app, raw } = routingApp();
		location.hash = "#/e/missing-element";
		new Routing(app).applyRoute();
		expect(location.hash).toBe("#/b/home");
		expect(raw.panels.applyRouteFilter).toHaveBeenCalled();
	});

	it("onElementDeleted closes an overlay owned by the deleted element", () => {
		const { app, raw } = routingApp();
		const r = new Routing(app);
		r.overlayId = "gone";
		location.hash = "#/b/home";
		r.onElementDeleted("gone");
		expect(r.overlayId).toBeNull();
		r.onElementDeleted("other-id");
		expect(raw.panels.applyRouteFilter).toHaveBeenCalledTimes(1);
	});
});

describe("Routing.cardDblClick", () => {
	function ev(over: Partial<MouseEvent> = {}): MouseEvent {
		return {
			clientX: 10,
			clientY: 20,
			metaKey: false,
			ctrlKey: false,
			target: document.createElement("div"),
			...over,
		} as MouseEvent;
	}

	beforeEach(() => {
		location.hash = "";
	});

	it("board cards navigate to the referenced board", () => {
		const { app, d, raw } = routingApp();
		const card = createBoardCard(d, "home", "other", 0, 0);
		d.elements[card.id] = card;
		new Routing(app).cardDblClick(card.id, ev());
		expect(raw.boardId).toBe("other");
	});

	it("meta+click on a board card opens the board URL in a new tab", () => {
		const { app, d, raw } = routingApp();
		const open = vi.fn();
		vi.stubGlobal("open", open);
		const card = createBoardCard(d, "home", "other", 0, 0);
		d.elements[card.id] = card;
		new Routing(app).cardDblClick(card.id, ev({ metaKey: true }));
		expect(open).toHaveBeenCalledWith(expect.stringContaining("#/b/other"), "_blank", "noopener");
		expect(raw.boardId).toBe("home");
		vi.unstubAllGlobals();
	});

	it("document and sketch cards route to their editor hash", () => {
		const { app, d } = routingApp();
		const doc = createDocument(d, "home", 0, 0);
		d.elements[doc.id] = doc;
		location.hash = "#/b/home?filter_query=q1";
		new Routing(app).cardDblClick(doc.id, ev());
		expect(location.hash).toBe(`#/e/${doc.id}?filter_query=q1`);
	});

	it("image and file cards do not begin an edit session", () => {
		const { app, d, raw } = routingApp();
		const img = createImage(d, "home", 0, 0, "blob:1", "pic.png", 1.5);
		d.elements[img.id] = img;
		const r = new Routing(app);
		r.cardDblClick(img.id, ev());
		expect(raw.editing.beginEdit).not.toHaveBeenCalled();
	});

	it("other cards begin editing at the click point", () => {
		const { app, d, raw } = routingApp();
		const note = createNote(d, "home", 0, 0, "x");
		d.elements[note.id] = note;
		new Routing(app).cardDblClick(note.id, ev({ clientX: 7, clientY: 8 }));
		expect(raw.editing.beginEdit).toHaveBeenCalledWith(note.id, { x: 7, y: 8 }, undefined);
	});

	it("locked view blocks dbl-click handling", () => {
		const { app, d, raw } = routingApp();
		(raw as unknown as { lockedView: () => boolean }).lockedView = () => true;
		const note = createNote(d, "home", 0, 0, "x");
		d.elements[note.id] = note;
		new Routing(app).cardDblClick(note.id, ev());
		expect(raw.editing.beginEdit).not.toHaveBeenCalled();
	});
});
