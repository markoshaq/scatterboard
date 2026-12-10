// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { CardOps } from "../src/app/cardops";
import { Selection } from "../src/app/selection";
import type { Rect } from "../src/canvas/viewport";
import {
	createBoard,
	createColumn,
	createComment,
	createEmbed,
	createLine,
	createLink,
	createNote,
	createSwatch,
	type Element,
	emptyDoc,
	type ID,
} from "../src/state/schema";
import { Store } from "../src/state/store";

function harness() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "H" });
	d.boards = { home };
	const store = new Store(d);
	const els: Element[] = [];
	const rects = new Map<ID, Rect>();
	const memberMap = new Map<ID, Element[]>();
	const views = new Map<ID, { node: HTMLElement }>();
	let locked = false;
	const app = {
		doc: d,
		store,
		boardId: "home" as ID | null,
		sel: new Set<ID>(),
		filterIds: new Set<ID>(),
		lockedView: () => locked,
		requestRender: vi.fn(),
		renderScene: vi.fn(),
		render: vi.fn(),
		announce: vi.fn(),
		vp: { viewRect: () => ({ x: 0, y: 0, w: 1000, h: 800 }) },
		view: { centerOn: vi.fn() },
		panels: { snippetFor: () => "snippet" },
		layer: {
			elements: () => els,
			members: (id: ID) => memberMap.get(id) ?? [],
			rectOf: (e: Element) => rects.get(e.id) ?? { x: e.x, y: e.y, w: e.w ?? 240, h: 100 },
			view: (id: ID) => views.get(id),
		},
	};
	const a = app as unknown as App;
	(a as unknown as { selection: Selection }).selection = new Selection(a);
	return {
		d,
		store,
		app: a,
		raw: app,
		els,
		rects,
		memberMap,
		views,
		setLocked: (v: boolean) => {
			locked = v;
		},
	};
}

function put(
	d: ReturnType<typeof emptyDoc>,
	el: Element,
	els: Element[],
	rects?: Map<ID, Rect>,
	r?: Rect,
) {
	d.elements[el.id] = el;
	els.push(el);
	if (rects && r) rects.set(el.id, r);
	return el;
}

describe("Selection basics", () => {
	it("selectOnly replaces the selection and clears filters, skipping redundant renders", () => {
		const { app, raw } = harness();
		const n1 = put(app.doc, createNote(app.doc, "home", 0, 0), [], new Map());
		// elements list unused here; sel works off doc.elements
		const s = app.selection;
		s.selectOnly(n1.id);
		expect([...app.sel]).toEqual([n1.id]);
		expect(raw.requestRender).toHaveBeenCalledTimes(1);
		s.selectOnly(n1.id);
		expect(raw.requestRender).toHaveBeenCalledTimes(1);
		app.filterIds.add("x");
		s.selectOnly(n1.id);
		expect(app.filterIds.size).toBe(0);
		expect(raw.requestRender).toHaveBeenCalledTimes(2);
	});

	it("toggleSelect adds and removes; clearSelection no-ops when empty", () => {
		const { app, raw } = harness();
		const n = createNote(app.doc, "home", 0, 0);
		app.doc.elements[n.id] = n;
		const s = app.selection;
		const calls = () => raw.requestRender.mock.calls.length;
		const before = calls();
		s.clearSelection();
		expect(calls()).toBe(before);
		s.toggleSelect(n.id);
		expect(app.sel.has(n.id)).toBe(true);
		s.toggleSelect(n.id);
		expect(app.sel.has(n.id)).toBe(false);
		s.setSelection([n.id]);
		expect(app.sel.has(n.id)).toBe(true);
		s.clearSelection();
		expect(app.sel.size).toBe(0);
	});

	it("selectedEls resolves ids and drops missing elements", () => {
		const { app } = harness();
		const n = createNote(app.doc, "home", 0, 0);
		app.doc.elements[n.id] = n;
		app.sel = new Set([n.id, "ghost"]);
		expect(app.selection.selectedEls().map((e) => e.id)).toEqual([n.id]);
	});

	it("movableCards excludes lines, members and anchored comments", () => {
		const { app, els, memberMap } = harness();
		const col = createColumn(app.doc, "home", 0, 0, "C");
		const member = createNote(app.doc, "home", 0, 0);
		member.parentId = col.id;
		const anchored = createComment(app.doc, "home", 0, 0, member.id);
		anchored.anchorId = member.id;
		const free = createNote(app.doc, "home", 0, 0);
		const line = createLine(app.doc, "home", { x: 0, y: 0 }, { x: 9, y: 9 });
		for (const e of [col, member, anchored, free, line]) app.doc.elements[e.id] = e;
		els.push(col, free, line);
		memberMap.set(col.id, [member]);
		app.sel = new Set([col.id, member.id, anchored.id, free.id, line.id]);
		expect(
			app.selection
				.movableCards()
				.map((e) => e.id)
				.sort(),
		).toEqual([col.id, free.id].sort());
	});

	it("selectAll walks columns recursively", () => {
		const { app, els, memberMap } = harness();
		const col = createColumn(app.doc, "home", 0, 0, "C");
		const inner = createColumn(app.doc, "home", 0, 0, "I");
		inner.parentId = col.id;
		const deep = createNote(app.doc, "home", 0, 0);
		deep.parentId = inner.id;
		const free = createNote(app.doc, "home", 400, 0);
		for (const e of [col, inner, deep, free]) app.doc.elements[e.id] = e;
		els.push(col, free);
		memberMap.set(col.id, [inner]);
		memberMap.set(inner.id, [deep]);
		app.selection.selectAll();
		expect([...app.sel].sort()).toEqual([col.id, inner.id, deep.id, free.id].sort());
	});

	it("marqueeSelect intersects rects; additive keeps prior hits", () => {
		const { app, els, rects } = harness();
		const a = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 0,
			y: 0,
			w: 50,
			h: 50,
		});
		const b = put(app.doc, createNote(app.doc, "home", 200, 200), els, rects, {
			x: 200,
			y: 200,
			w: 50,
			h: 50,
		});
		app.selection.setMarquee({ x1: -10, y1: -10, x2: 100, y2: 100 });
		app.selection.marqueeSelect(false);
		expect([...app.sel]).toEqual([a.id]);
		app.selection.setMarquee({ x1: 150, y1: 150, x2: 400, y2: 400 });
		app.selection.marqueeSelect(true);
		expect([...app.sel].sort()).toEqual([a.id, b.id].sort());
	});
});

describe("Selection.stepCard + nudge", () => {
	it("dir 0 picks the card nearest the viewport centre", () => {
		const { app, els, rects } = harness();
		const far = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 0,
			y: 0,
			w: 100,
			h: 100,
		});
		const near = put(app.doc, createNote(app.doc, "home", 400, 300), els, rects, {
			x: 400,
			y: 300,
			w: 100,
			h: 100,
		});
		const s = app.selection;
		s.stepCard(0);
		expect([...app.sel]).toEqual([near.id]);
		expect(app.announce).toHaveBeenCalled();
		expect(far.id).not.toBe(near.id);
	});

	it("dir +1 walks reading order from the focused card", () => {
		const { app, els, rects, views } = harness();
		const n1 = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 0,
			y: 0,
			w: 100,
			h: 100,
		});
		const n2 = put(app.doc, createNote(app.doc, "home", 200, 0), els, rects, {
			x: 200,
			y: 0,
			w: 100,
			h: 100,
		});
		put(app.doc, createNote(app.doc, "home", 0, 200), els, rects, { x: 0, y: 200, w: 100, h: 100 });
		const card = document.createElement("div");
		card.className = "card";
		card.dataset.id = n1.id;
		const inner = document.createElement("button");
		card.appendChild(inner);
		document.body.appendChild(card);
		const node = document.createElement("div");
		views.set(n2.id, { node });
		inner.focus();
		app.selection.stepCard(1);
		expect([...app.sel]).toEqual([n2.id]);
		expect(node.isConnected).toBe(false); // focus target need not be mounted
		card.remove();
	});

	it("nudge patches movable cards and routes empty selection to stepCard", () => {
		const { app, els, rects, raw } = harness();
		const n = put(app.doc, createNote(app.doc, "home", 10, 20), els, rects);
		const step = vi.spyOn(app.selection, "stepCard");
		app.selection.nudge(5, -5);
		expect(step).toHaveBeenCalledWith(0);
		app.sel = new Set([n.id]);
		app.selection.nudge(5, -5);
		expect(app.doc.elements[n.id]!.x).toBe(15);
		expect(app.doc.elements[n.id]!.y).toBe(15);
		raw.requestRender.mockClear();
	});

	it("nudge respects locked view", () => {
		const { app, setLocked } = harness();
		const n = createNote(app.doc, "home", 0, 0);
		app.doc.elements[n.id] = n;
		app.sel = new Set([n.id]);
		const rev = app.store.rev;
		setLocked(true);
		app.selection.nudge(1, 1);
		expect(app.store.rev).toBe(rev);
	});
});

describe("CardOps selection ops", () => {
	it("toggleLock patches locked on every selected element", () => {
		const { app } = harness();
		const a = createNote(app.doc, "home", 0, 0);
		const b = createNote(app.doc, "home", 0, 0);
		app.doc.elements = { [a.id]: a, [b.id]: b };
		app.sel = new Set([a.id, b.id]);
		new CardOps(app).toggleLock(true);
		expect(app.doc.elements[a.id]!.locked).toBe(true);
		expect(app.doc.elements[b.id]!.locked).toBe(true);
		new CardOps(app).toggleLock(false);
		expect(app.doc.elements[a.id]!.locked).toBe(false);
	});

	it("zOrder front raises above everything, back drops below the minimum", () => {
		const { app, els, store } = harness();
		const low = put(app.doc, createNote(app.doc, "home", 0, 0), els);
		const mid = put(app.doc, createNote(app.doc, "home", 0, 0), els);
		const other = put(app.doc, createNote(app.doc, "home", 0, 0), els);
		const zLow0 = low.z;
		const zMid = mid.z;
		const zOther = other.z;
		app.sel = new Set([low.id]);
		const ops = new CardOps(app);
		ops.zOrder("front");
		const zFront = app.doc.elements[low.id]!.z;
		expect(zFront).toBeGreaterThan(zOther);
		ops.zOrder("back");
		const zBack = app.doc.elements[low.id]!.z;
		expect(zBack).toBeLessThan(zFront);
		expect(zBack).toBeLessThan(zMid);
		store.undo();
		store.undo();
		expect(app.doc.elements[low.id]!.z).toBe(zLow0);
	});

	it("alignSel aligns to the union rect and skips locked cards", () => {
		const { app, els, rects } = harness();
		const a = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 0,
			y: 0,
			w: 100,
			h: 50,
		});
		const b = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 300,
			y: 200,
			w: 100,
			h: 50,
		});
		const lockedEl = put(app.doc, createNote(app.doc, "home", 777, 0), els, rects, {
			x: 500,
			y: 0,
			w: 100,
			h: 50,
		});
		lockedEl.locked = true;
		app.sel = new Set([a.id, b.id, lockedEl.id]);
		new CardOps(app).alignSel("left");
		expect(app.doc.elements[a.id]!.x).toBe(0);
		expect(app.doc.elements[b.id]!.x).toBe(0);
		expect(app.doc.elements[lockedEl.id]!.x).toBe(777);
		new CardOps(app).alignSel("center-h");
		// union is x 0..400 w 400; each 100-wide card centers at x=150.
		expect(app.doc.elements[a.id]!.x).toBe(150);
		expect(app.doc.elements[b.id]!.x).toBe(150);
		new CardOps(app).alignSel("bottom");
		expect(app.doc.elements[a.id]!.y).toBe(200);
		expect(app.doc.elements[b.id]!.y).toBe(200);
	});

	it("alignSel needs 2+ cards and distributeSel needs 3+", () => {
		const { app, store } = harness();
		const a = createNote(app.doc, "home", 0, 0);
		const b = createNote(app.doc, "home", 0, 0);
		app.doc.elements = { [a.id]: a, [b.id]: b };
		app.sel = new Set([a.id, b.id]);
		const ops = new CardOps(app);
		const rev0 = store.rev;
		ops.distributeSel("h");
		expect(store.rev).toBe(rev0);
		ops.alignSel("left");
		expect(store.rev).toBeGreaterThan(rev0);
		app.sel = new Set([a.id]);
		const rev1 = store.rev;
		ops.alignSel("left");
		ops.distributeSel("v");
		expect(store.rev).toBe(rev1);
	});

	it("distributeSel spreads cards with equal gaps", () => {
		const { app, els, rects } = harness();
		const a = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 0,
			y: 0,
			w: 100,
			h: 50,
		});
		const b = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 500,
			y: 0,
			w: 100,
			h: 50,
		});
		const c = put(app.doc, createNote(app.doc, "home", 0, 0), els, rects, {
			x: 900,
			y: 0,
			w: 100,
			h: 50,
		});
		app.sel = new Set([a.id, b.id, c.id]);
		new CardOps(app).distributeSel("h");
		// union x 0..1000 w 1000, total widths 300, gap 350:
		// positions 0, 450, 900 -> b lands at 450.
		expect(app.doc.elements[a.id]!.x).toBe(0);
		expect(app.doc.elements[b.id]!.x).toBe(450);
		expect(app.doc.elements[c.id]!.x).toBe(900);
	});

	it("connectSel chains lines between consecutive cards", () => {
		const { app, els, store } = harness();
		const a = put(app.doc, createNote(app.doc, "home", 0, 0), els);
		const b = put(app.doc, createNote(app.doc, "home", 300, 0), els);
		const c = put(app.doc, createNote(app.doc, "home", 600, 0), els);
		app.sel = new Set([a.id, b.id, c.id]);
		new CardOps(app).connectSel();
		const lines = Object.values(app.doc.elements).filter((e) => e.type === "line");
		expect(lines).toHaveLength(2);
		store.undo();
		expect(Object.values(app.doc.elements).filter((e) => e.type === "line")).toHaveLength(0);
	});
});

describe("CardOps line + element toggles", () => {
	function lineEl(app: App) {
		const el = createLine(app.doc, "home", { x: 0, y: 0 }, { x: 50, y: 50 });
		app.doc.elements[el.id] = el;
		return el;
	}

	it("cycleMarker advances from/to markers independently", () => {
		const { app, store } = harness();
		const el = lineEl(app);
		const ops = new CardOps(app);
		const c0 = app.doc.elements[el.id]!.content;
		const from0 = "line" in c0 ? c0.line.fromMarker : undefined;
		ops.cycleMarker(el, "from");
		const c1 = app.doc.elements[el.id]!.content;
		if ("line" in c1) expect(c1.line.fromMarker).not.toBe(from0);
		ops.cycleMarker(el, "to");
		const c2 = app.doc.elements[el.id]!.content;
		if ("line" in c2) expect(c2.line.toMarker).toBeDefined();
		store.undo();
		store.undo();
	});

	it("toggleDashed flips the dash flag", () => {
		const { app } = harness();
		const el = lineEl(app);
		const ops = new CardOps(app);
		ops.toggleDashed(el);
		let c = app.doc.elements[el.id]!.content;
		expect("line" in c && c.line.dashed).toBe(true);
		ops.toggleDashed(app.doc.elements[el.id]!);
		c = app.doc.elements[el.id]!.content;
		expect("line" in c && c.line.dashed).toBe(false);
	});

	it("weightItems and routeItems check the current value and patch on pick", () => {
		const { app } = harness();
		const el = lineEl(app);
		const ops = new CardOps(app);
		const weights = ops.weightItems(el);
		expect(weights).toHaveLength(3);
		const current = weights.findIndex((i) => i.checked);
		expect(current).toBeGreaterThanOrEqual(0);
		weights[(current + 1) % 3]!.onPick();
		let c = app.doc.elements[el.id]!.content;
		if ("line" in c) expect(c.line.weight).toBeDefined();
		const routes = ops.routeItems(el);
		expect(routes).toHaveLength(2);
		routes[1]!.onPick(); // elbow
		c = app.doc.elements[el.id]!.content;
		if ("line" in c) expect(c.line.route).toBe("elbow");
	});

	it("toggleShowValue flips swatch value display; togglePreview flips link/embed", () => {
		const { app } = harness();
		const ops = new CardOps(app);
		const sw = createSwatch(app.doc, "home", 0, 0, "#123456");
		app.doc.elements[sw.id] = sw;
		ops.toggleShowValue(sw);
		let c = app.doc.elements[sw.id]!.content;
		expect("swatch" in c && c.swatch.showValue).toBe(false);

		const link = createLink(app.doc, "home", 0, 0, "https://x.test");
		app.doc.elements[link.id] = link;
		ops.togglePreview(link);
		c = app.doc.elements[link.id]!.content;
		expect("link" in c && c.link.showPreview).toBe(false);

		const emb = createEmbed(app.doc, "home", "video", 0, 0);
		app.doc.elements[emb.id] = emb;
		ops.togglePreview(emb);
		c = app.doc.elements[emb.id]!.content;
		expect("embed" in c && c.embed.showPreview).toBe(false);

		const note = createNote(app.doc, "home", 0, 0);
		app.doc.elements[note.id] = note;
		const rev = app.store.rev;
		ops.togglePreview(note);
		ops.toggleShowValue(note);
		expect(app.store.rev).toBe(rev);
	});
});
