// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { autoTitled, Editing } from "../src/app/editing";
import {
	createBoard,
	createBoardCard,
	createColumn,
	createEmbed,
	createHeading,
	createLink,
	createNote,
	createSwatch,
	createTodo,
	type Element,
	emptyDoc,
	type ID,
} from "../src/state/schema";
import { Store } from "../src/state/store";
import { fetchLinkPreview } from "../src/ui/unfurl";

vi.mock("../src/ui/unfurl", () => ({ fetchLinkPreview: vi.fn() }));
const mockUnfurl = vi.mocked(fetchLinkPreview);

function editingApp() {
	const d = emptyDoc();
	const home = createBoard({ id: "home", title: "H" });
	const b2 = createBoard({ id: "b2", title: "B2" });
	d.boards = { home, b2 };
	const store = new Store(d);
	const sel = new Set<ID>();
	const views = new Map<ID, Record<string, unknown>>();
	const app = {
		doc: d,
		store,
		boardId: "home" as ID | null,
		prefs: {} as { helpers?: Record<string, boolean>; unfurl?: boolean },
		sel,
		editingId: null as ID | null,
		lockedView: () => false,
		scheduleSave: vi.fn(),
		render: vi.fn(),
		requestRender: vi.fn(),
		rail: { setDisabled: vi.fn(), setActive: vi.fn() },
		converts: { convertToDocument: vi.fn() },
		selection: {
			selectOnly: vi.fn((id: ID) => sel.add(id)),
			setSelection: vi.fn(),
		},
		layer: {
			rectOf: (e: Element) => ({ x: e.x, y: e.y, w: e.w ?? 240, h: 100 }),
			members: () => [],
			view: (id: ID) => views.get(id),
		},
	};
	return { d, store, app: app as unknown as App, sel, views, raw: app };
}

function addEl(d: ReturnType<typeof emptyDoc>, el: Element) {
	d.elements[el.id] = el;
	return el;
}

describe("Editing.editingEl + refreshEditGate", () => {
	it("returns the editing element only for rail-editable types", () => {
		const { d, app, raw } = editingApp();
		const ed = new Editing(app);
		const note = addEl(d, createNote(d, "home", 0, 0, "x"));
		raw.editingId = note.id;
		expect(ed.editingEl()?.id).toBe(note.id);
		const link = addEl(d, createLink(d, "home", 0, 0, "https://x.test"));
		raw.editingId = link.id;
		expect(ed.editingEl()).toBeNull();
		raw.editingId = null;
		expect(ed.editingEl()).toBeNull();
	});

	it("refreshEditGate disables link/comment tools without a text selection", () => {
		const { d, app, raw } = editingApp();
		const ed = new Editing(app);
		const note = addEl(d, createNote(d, "home", 0, 0, "x"));
		raw.editingId = note.id;
		ed.refreshEditGate();
		expect(raw.rail.setDisabled).toHaveBeenCalledWith(["tx-link", "comment"]);
		// A non-editable type clears the gate entirely.
		const link = addEl(d, createLink(d, "home", 0, 0, "https://x.test"));
		raw.editingId = link.id;
		ed.refreshEditGate();
		expect(raw.rail.setDisabled).toHaveBeenLastCalledWith([]);
	});
});

describe("Editing.beginEdit/endEdit", () => {
	it("beginEdit selects, groups and delegates to the card view", () => {
		const { d, app, raw, sel, views } = editingApp();
		const note = addEl(d, createNote(d, "home", 0, 0, "x"));
		const beginEdit = vi.fn();
		views.set(note.id, { beginEdit, editing: false });
		const ed = new Editing(app);
		ed.beginEdit(note.id, { x: 3, y: 4 }, "body");
		expect(raw.editingId).toBe(note.id);
		expect(sel.has(note.id)).toBe(true);
		expect(beginEdit).toHaveBeenCalledWith({ x: 3, y: 4 }, "body");
		expect(raw.render).toHaveBeenCalled();
		// A second beginEdit on the same id just refocuses.
		ed.beginEdit(note.id);
		expect(beginEdit).toHaveBeenCalledTimes(2);
	});

	it("endEdit commits view text through commitEditText and closes the group", () => {
		const { d, app, raw, store, views } = editingApp();
		const note = addEl(d, createNote(d, "home", 0, 0, "old"));
		views.set(note.id, {
			editing: true,
			endEdit: () => "fresh text",
			readHtml: () => "<p>fresh</p>",
		});
		const ed = new Editing(app);
		raw.editingId = note.id;
		ed.endEdit();
		expect(raw.editingId).toBeNull();
		const c = d.elements[note.id]!.content;
		expect("note" in c && c.note.text).toBe("fresh text");
		expect("note" in c && c.note.html).toBe("<p>fresh</p>");
		// Undo restores the pre-edit text.
		store.undo();
		const c2 = d.elements[note.id]!.content;
		expect("note" in c2 && c2.note.text).toBe("old");
	});

	it("locked view blocks beginEdit", () => {
		const { d, app, raw } = editingApp();
		(raw as unknown as { lockedView: () => boolean }).lockedView = () => true;
		const note = addEl(d, createNote(d, "home", 0, 0, "x"));
		new Editing(app).beginEdit(note.id);
		expect(raw.editingId).toBeNull();
	});
});

describe("Editing.commitEditText per type", () => {
	it("patches column, heading, swatch and board-card titles", () => {
		const { d, app } = editingApp();
		const ed = new Editing(app);
		const col = addEl(d, createColumn(d, "home", 0, 0, "old col"));
		ed.commitEditText(col, "new col");
		expect(d.elements[col.id]!.content).toEqual({ column: { title: "new col" } });

		const h = addEl(d, createHeading(d, "home", 0, 0, 2));
		ed.commitEditText(h, "head text");
		const hc = d.elements[h.id]!.content;
		expect("heading" in hc && hc.heading).toEqual({ text: "head text", level: 2 });

		const sw = addEl(d, createSwatch(d, "home", 0, 0, "#ff0000"));
		ed.commitEditText(sw, "cap");
		const sc = d.elements[sw.id]!.content;
		expect("swatch" in sc && sc.swatch.caption).toBe("cap");

		const card = addEl(d, createBoardCard(d, "home", "b2", 0, 0));
		ed.commitEditText(card, "Renamed Board");
		expect(d.boards.b2!.title).toBe("Renamed Board");
	});

	it("no-ops when the text is unchanged", () => {
		const { d, store, app } = editingApp();
		const ed = new Editing(app);
		const col = addEl(d, createColumn(d, "home", 0, 0, "same"));
		const rev = store.rev;
		ed.commitEditText(col, "same");
		expect(store.rev).toBe(rev);
	});
});

describe("Editing.onTextInput", () => {
	it("writes heading/swatch/column/board content and ignores other types", () => {
		const { d, app } = editingApp();
		const ed = new Editing(app);
		const h = addEl(d, createHeading(d, "home", 0, 0, 1));
		ed.onTextInput(h.id, "H text", "<b>H</b>");
		const hc = d.elements[h.id]!.content;
		expect("heading" in hc && hc.heading.html).toBe("<b>H</b>");

		const sw = addEl(d, createSwatch(d, "home", 0, 0));
		ed.onTextInput(sw.id, "sw cap");
		const sc = d.elements[sw.id]!.content;
		expect("swatch" in sc && sc.swatch.caption).toBe("sw cap");

		const col = addEl(d, createColumn(d, "home", 0, 0, "c0"));
		ed.onTextInput(col.id, "c1");
		expect(d.elements[col.id]!.content).toEqual({ column: { title: "c1" } });

		const card = addEl(d, createBoardCard(d, "home", "b2", 0, 0));
		ed.onTextInput(card.id, "Card Title");
		expect(d.boards.b2!.title).toBe("Card Title");

		const todo = addEl(d, createTodo(d, "home", 0, 0));
		const rev = app.store ? (app as unknown as { store: Store }).store.rev : 0;
		ed.onTextInput(todo.id, "ignored");
		expect((app as unknown as { store: Store }).store.rev).toBe(rev);
	});

	it("sanitizes html before storing", () => {
		const { d, app } = editingApp();
		const ed = new Editing(app);
		const n = addEl(d, createNote(d, "home", 0, 0, "x"));
		ed.onTextInput(n.id, "hi", "<img src=x onerror=alert(1)><b>ok</b>");
		const c = d.elements[n.id]!.content;
		const html = "note" in c ? c.note.html : "";
		expect(html).not.toContain("onerror");
		expect(html).not.toContain("<img");
		expect(html).toContain("<b>");
	});
});

describe("Editing.syncGroupActions", () => {
	it("patches same-group notes on the same board only", () => {
		const { d, app } = editingApp();
		const ed = new Editing(app);
		const n1 = addEl(d, createNote(d, "home", 0, 0, "a"));
		const n2 = addEl(d, createNote(d, "home", 0, 0, "b"));
		const n3 = addEl(d, createNote(d, "b2", 0, 0, "c"));
		const other = addEl(d, createNote(d, "home", 0, 0, "d"));
		for (const n of [n1, n2, n3]) n.syncGroup = "g1";
		other.syncGroup = "g2";
		const actions = ed.syncGroupActions(n1, { text: "sync" });
		expect(actions.map((a) => (a.type === "element.patch" ? a.id : ""))).toEqual(
			expect.arrayContaining([n2.id]),
		);
		expect(actions).toHaveLength(1);
	});
});

describe("Editing helper offers", () => {
	beforeEach(() => {
		for (const t of document.querySelectorAll(".toast")) t.remove();
		vi.clearAllMocks();
	});

	it("maybeOfferDocument fires once per long note and converts on accept", () => {
		const { d, app, raw } = editingApp();
		const ed = new Editing(app);
		const long = "word ".repeat(100);
		const n = addEl(d, createNote(d, "home", 0, 0, long));
		ed.maybeOfferDocument(n);
		ed.maybeOfferDocument(n);
		expect(raw.prefs.helpers?.[`doc:${n.id}`]).toBe(true);
		expect(raw.scheduleSave).toHaveBeenCalled();
		const toasts = document.querySelectorAll(".toast");
		expect(toasts).toHaveLength(1);
		toasts[0]!.querySelector<HTMLButtonElement>(".toast-act")!.click();
		expect(raw.converts.convertToDocument).toHaveBeenCalledWith(
			expect.objectContaining({ id: n.id }),
		);
	});

	it("maybeOfferDocument ignores short notes", () => {
		const { d, app, raw } = editingApp();
		const ed = new Editing(app);
		const n = addEl(d, createNote(d, "home", 0, 0, "short"));
		ed.maybeOfferDocument(n);
		expect(document.querySelectorAll(".toast")).toHaveLength(0);
		expect(raw.prefs.helpers).toBeUndefined();
	});

	it("maybeOfferTodoTitle offers once a list has 3+ items and no title", () => {
		const { d, app, raw } = editingApp();
		const ed = new Editing(app);
		const t = addEl(d, createTodo(d, "home", 0, 0));
		if ("todo" in t.content) {
			t.content = {
				todo: {
					...t.content.todo,
					items: [
						{ id: "1", text: "a", done: false },
						{ id: "2", text: "b", done: false },
						{ id: "3", text: "c", done: false },
					],
				},
			};
		}
		const td = "todo" in t.content ? t.content.todo : null;
		if (td) ed.maybeOfferTodoTitle(t, td);
		expect(raw.prefs.helpers?.[`title:${t.id}`]).toBe(true);
		const act = document.querySelector<HTMLButtonElement>(".toast-act");
		expect(act).not.toBeNull();
		act!.click();
		const c = d.elements[t.id]!.content;
		expect("todo" in c && c.todo.showTitle).toBe(true);
	});

	it("offerSyncCopies groups source and clone on accept, strips on decline", () => {
		const { d, app } = editingApp();
		const ed = new Editing(app);
		const src = addEl(d, createNote(d, "home", 0, 0, "src"));
		const clone = addEl(d, createNote(d, "home", 0, 0, "clone"));
		ed.offerSyncCopies([{ src, clone }]);
		document.querySelector<HTMLButtonElement>(".toast-act")!.click();
		const s = d.elements[src.id]!;
		const c = d.elements[clone.id]!;
		expect(s.syncGroup).toBeDefined();
		expect(c.syncGroup).toBe(s.syncGroup);

		// Decline path: a clone that already carries a group loses it.
		const src2 = addEl(d, createNote(d, "home", 0, 0, "src2"));
		const clone2 = addEl(d, createNote(d, "home", 0, 0, "clone2"));
		clone2.syncGroup = "old";
		ed.offerSyncCopies([{ src: src2, clone: clone2 }]);
		document.querySelector(".toast-x")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
		expect(d.elements[clone2.id]!.syncGroup).toBeUndefined();
	});
});

describe("Editing.enrichLink + enrichEmbed", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockUnfurl.mockResolvedValue(null);
	});

	it("autoTitled accepts empty, host and url-derived titles only", () => {
		expect(autoTitled("", "https://example.com/a")).toBe(true);
		expect(autoTitled("example.com", "https://example.com/a")).toBe(true);
		expect(autoTitled("custom name", "https://example.com/a")).toBe(false);
	});

	it("enrichLink fills title/desc/image on an auto-titled link", async () => {
		const { d, app } = editingApp();
		const ed = new Editing(app);
		const link = addEl(d, createLink(d, "home", 0, 0, "https://example.com/page"));
		mockUnfurl.mockResolvedValue({
			title: "Fetched",
			desc: "Desc",
			image: "https://img.test/x.png",
		});
		ed.enrichLink(link.id, "https://example.com/page");
		expect(mockUnfurl).toHaveBeenCalledWith("https://example.com/page");
		await vi.waitFor(() => {
			const c = d.elements[link.id]!.content;
			expect("link" in c && c.link.title).toBe("Fetched");
		});
		const c = d.elements[link.id]!.content;
		if ("link" in c) {
			expect(c.link.desc).toBe("Desc");
			expect(c.link.image).toBe("https://img.test/x.png");
		}
	});

	it("enrichLink keeps a user-typed title but fills empty fields", async () => {
		const { d, app } = editingApp();
		const ed = new Editing(app);
		const link = addEl(d, createLink(d, "home", 0, 0, "https://example.com/page"));
		if ("link" in link.content) {
			link.content = { link: { ...link.content.link, title: "Mine" } };
		}
		mockUnfurl.mockResolvedValue({ title: "Fetched", desc: "Desc" });
		ed.enrichLink(link.id, "https://example.com/page");
		await vi.waitFor(() => {
			const c = d.elements[link.id]!.content;
			expect("link" in c && c.link.desc).toBe("Desc");
		});
		const c = d.elements[link.id]!.content;
		if ("link" in c) expect(c.link.title).toBe("Mine");
	});

	it("enrichLink respects the unfurl pref and offline state", () => {
		const { d, app, raw } = editingApp();
		raw.prefs.unfurl = false;
		const ed = new Editing(app);
		const link = addEl(d, createLink(d, "home", 0, 0, "https://example.com/page"));
		ed.enrichLink(link.id, "https://example.com/page");
		expect(mockUnfurl).not.toHaveBeenCalled();
	});

	it("enrichEmbed patches only the title, ignoring the unfurl pref", async () => {
		const { d, app, raw } = editingApp();
		raw.prefs.unfurl = false;
		const ed = new Editing(app);
		const emb = addEl(d, createEmbed(d, "home", "video", 0, 0));
		if ("embed" in emb.content) {
			emb.content = { embed: { ...emb.content.embed, url: "https://youtu.be/x" } };
		}
		mockUnfurl.mockResolvedValue({ title: "Embed Title" });
		ed.enrichEmbed(emb.id, "https://youtu.be/x");
		await vi.waitFor(() => {
			const c = d.elements[emb.id]!.content;
			expect("embed" in c && c.embed.title).toBe("Embed Title");
		});
	});
});
