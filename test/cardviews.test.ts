// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Viewport } from "../src/canvas/viewport";
import { CardsLayer } from "../src/cards/layer";
import type { CardEvents } from "../src/cards/note";
import {
	createBoard,
	createBoardCard,
	createColumn,
	createComment,
	createDocument,
	createEmbed,
	createFile,
	createHeading,
	createImage,
	createLink,
	createNote,
	createSketch,
	createSwatch,
	createTable,
	createTodo,
	type Doc,
	type Element,
	emptyDoc,
} from "../src/state/schema";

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

function doc(): Doc {
	const d = emptyDoc();
	d.boards.home = createBoard({ id: "home", title: "Home" });
	d.boards.work = createBoard({ id: "work", title: "Work" });
	return d;
}

function harness(d: Doc) {
	let rev = 0;
	const vp = new Viewport();
	vp.vw = 4000;
	vp.vh = 3000;
	const layer = new CardsLayer(d, vp, events, () => rev);
	layer.boardId = "home";
	document.body.appendChild(layer.node);
	return {
		layer,
		sync: () => {
			rev++;
			layer.sync(new Set(), null, false);
		},
	};
}

function mount(d: Doc, els: Element[]) {
	for (const e of els) d.elements[e.id] = e;
	const { layer, sync } = harness(d);
	sync();
	return layer;
}

describe("card view smoke mounts", () => {
	it("mounts every canvas card type with its content", () => {
		const d = doc();
		const note = createNote(d, "home", 0, 0, "note body");
		const heading = createHeading(d, "home", 300, 0, 2);
		if ("heading" in heading.content) {
			heading.content = { heading: { text: "Big Head", level: 2 } };
		}
		const todo = createTodo(d, "home", 600, 0);
		if ("todo" in todo.content) {
			todo.content = {
				todo: {
					...todo.content.todo,
					title: "My List",
					items: [{ id: "i1", text: "first task", done: false }],
				},
			};
		}
		const column = createColumn(d, "home", 900, 0, "Col Title");
		const member = createNote(d, "home", 0, 0, "inside col");
		member.parentId = column.id;
		const boardCard = createBoardCard(d, "home", "work", 1200, 0);
		const link = createLink(d, "home", 1500, 0, "https://example.com");
		const embed = createEmbed(d, "home", "video", 1800, 0);
		if ("embed" in embed.content) {
			embed.content = {
				embed: { ...embed.content.embed, url: "https://youtu.be/abc", title: "Vid" },
			};
		}
		const image = createImage(d, "home", 2100, 0, "blob:1", "pic.png", 1.5);
		const file = createFile(d, "home", 2400, 0, "blob:2", "doc.pdf", 1234, "application/pdf");
		const docEl = createDocument(d, "home", 2700, 0);
		if ("document" in docEl.content) {
			docEl.content = {
				document: { title: "Doc Title", text: "body text", displayMode: "icon", caption: "" },
			};
		}
		const sketch = createSketch(d, "home", 3000, 0);
		const swatch = createSwatch(d, "home", 3300, 0, "#12ab34");
		const table = createTable(d, "home", 3600, 0);
		const freeComment = createComment(d, "home", 3900, 0);
		if ("comment" in freeComment.content) {
			freeComment.content = {
				comment: { items: [{ id: "c1", text: "free comment", createdAt: 1 }] },
			};
		}
		const layer = mount(d, [
			note,
			heading,
			todo,
			column,
			member,
			boardCard,
			link,
			embed,
			image,
			file,
			docEl,
			sketch,
			swatch,
			table,
			freeComment,
		]);
		const view = (id: string) => layer.view(id);
		for (const el of [
			note,
			heading,
			todo,
			column,
			boardCard,
			link,
			embed,
			image,
			file,
			docEl,
			sketch,
			swatch,
			table,
			freeComment,
		]) {
			expect(view(el.id), el.type).toBeTruthy();
		}
		// Members mount inside their column view's DOM.
		const memberView = layer.view(member.id);
		expect(memberView).toBeTruthy();
		expect(layer.view(column.id)!.node.contains(memberView!.node)).toBe(true);
		expect(layer.node.textContent).toContain("note body");
		expect(layer.node.textContent).toContain("Big Head");
		expect(layer.node.textContent).toContain("Col Title");
		expect(layer.node.textContent).toContain("Work");
	});

	it("update() refreshes mounted content without remounting", () => {
		const d = doc();
		const n = createNote(d, "home", 0, 0, "before");
		const layer = mount(d, [n]);
		const v = layer.view(n.id)!;
		const node = v.node;
		n.content = { note: { text: "after" } };
		// Force the same rev path a store emit would take: sync.
		layer.sync(new Set([n.id]), null, false);
		expect(layer.view(n.id)!.node).toBe(node);
		expect(layer.node.textContent).toContain("after");
	});

	it("beginEdit/endEdit round-trips through the note view", () => {
		const d = doc();
		const n = createNote(d, "home", 0, 0, "edit me");
		const layer = mount(d, [n]);
		const v = layer.view(n.id)!;
		v.beginEdit?.({ x: 1, y: 1 });
		// Simulate typing into the contenteditable surface.
		const surface = v.editSurface?.();
		expect(surface).toBeTruthy();
		if (surface) {
			surface.textContent = "edited text";
		}
		const text = v.endEdit?.();
		expect(text).toBe("edited text");
	});
});
