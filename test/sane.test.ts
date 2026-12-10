import { describe, expect, it } from "vitest";
import { CONTENT_KEY, isSafeUrl, saneContent } from "../src/state/sane";
import type { ElementType, TypeContent } from "../src/state/schema";

const valid: Record<ElementType, TypeContent> = {
	note: { note: { text: "hello" } },
	column: { column: { title: "Col" } },
	board: { boardRef: "b1" },
	todo: { todo: { title: "T", showTitle: true, items: [] } },
	heading: { heading: { text: "H", level: 2 } },
	swatch: { swatch: { color: "#fff", caption: "", showValue: true } },
	line: {
		line: {
			from: { x: 0, y: 0 },
			to: { el: "e1", x: 5, y: 5 },
			fromMarker: "none",
			toMarker: "arrow",
			dashed: true,
			weight: "thick",
			route: "elbow",
			label: "",
		},
	},
	comment: { comment: { items: [{ id: "c1", text: "hi", createdAt: 1 }] } },
	link: { link: { url: "https://example.com", title: "", caption: "", showPreview: false } },
	embed: {
		embed: { kind: "video", url: "https://youtu.be/x", title: "", caption: "", showPreview: false },
	},
	image: { image: { blobRef: "b1", name: "a.png", caption: "", aspect: 1.5, natW: 10, natH: 15 } },
	file: { file: { blobRef: "b1", name: "f.pdf", size: 12, mime: "application/pdf", ext: "pdf" } },
	document: { document: { title: "", text: "", displayMode: "icon", caption: "" } },
	sketch: {
		sketch: {
			strokes: [
				{
					pts: [
						[0, 0],
						[1, 1],
					],
					color: "#000",
					size: 2,
					widths: [1, 2],
				},
			],
		},
	},
	annotation: { annotation: { strokes: [] } },
	table: { table: { title: "", caption: "", cells: [[{ text: "a" }, { text: "b" }]] } },
};

describe("isSafeUrl", () => {
	it("allows http, https and mailto", () => {
		expect(isSafeUrl("https://example.com")).toBe(true);
		expect(isSafeUrl("http://example.com/x?y=1")).toBe(true);
		expect(isSafeUrl("mailto:a@b.c")).toBe(true);
	});

	it("refuses scriptable and local schemes", () => {
		for (const u of [
			"javascript:alert(1)",
			"JaVaScRiPt:alert(1)",
			"data:text/html,<script>alert(1)</script>",
			"file:///etc/passwd",
			"vbscript:msgbox(1)",
			"blob:https://x/uuid",
			"ftp://example.com",
		]) {
			expect(isSafeUrl(u)).toBe(false);
		}
	});

	it("refuses relative urls and garbage", () => {
		expect(isSafeUrl("/path/only")).toBe(false);
		expect(isSafeUrl("not a url")).toBe(false);
		expect(isSafeUrl("")).toBe(false);
	});
});

describe("saneContent", () => {
	it("accepts a valid payload for every element type", () => {
		for (const [type, content] of Object.entries(valid) as [ElementType, TypeContent][]) {
			expect(saneContent(content, type), type).toBe(true);
		}
	});

	it("requires exactly the one content key for the type", () => {
		expect(saneContent({}, "note")).toBe(false);
		expect(saneContent(null, "note")).toBe(false);
		expect(saneContent("note", "note")).toBe(false);
		expect(saneContent(["note"], "note")).toBe(false);
		// Right payload under the wrong key.
		expect(saneContent({ column: { title: "x" } }, "note")).toBe(false);
		// Extra keys are refused: the shape must be exact.
		expect(saneContent({ note: { text: "a" }, extra: 1 }, "note")).toBe(false);
		expect(saneContent({ note: { text: "a" }, column: { title: "b" } }, "note")).toBe(false);
	});

	it("rejects content whose inner shape is wrong", () => {
		expect(saneContent({ note: { text: 42 } }, "note")).toBe(false);
		expect(saneContent({ heading: { text: "h", level: 3 } }, "heading")).toBe(false);
		expect(saneContent({ column: {} }, "column")).toBe(false);
		expect(saneContent({ boardRef: 7 }, "board")).toBe(false);
		expect(saneContent({ swatch: { color: "#fff" } }, "swatch")).toBe(false);
		expect(saneContent({ comment: { items: [{ id: "c", text: "t" }] } }, "comment")).toBe(false);
		expect(
			saneContent(
				{ link: { url: "javascript:x", title: "", caption: "", showPreview: false } },
				"link",
			),
		).toBe(false);
		expect(
			saneContent(
				{ embed: { kind: "page", url: "https://x", title: "", caption: "", showPreview: false } },
				"embed",
			),
		).toBe(false);
		expect(
			saneContent({ image: { blobRef: "", name: "a", caption: "", aspect: 1 } }, "image"),
		).toBe(false);
		expect(
			saneContent({ file: { blobRef: "b", name: "f", size: "1", mime: "m", ext: "e" } }, "file"),
		).toBe(false);
		expect(
			saneContent(
				{ document: { title: "", text: "", displayMode: "huge", caption: "" } },
				"document",
			),
		).toBe(false);
		expect(saneContent({ sketch: { strokes: "none" } }, "sketch")).toBe(false);
	});

	it("validates todo items field by field", () => {
		const base = { title: "", showTitle: false };
		const item = { id: "i1", text: "x", done: false };
		expect(
			saneContent(
				{ todo: { ...base, items: [{ ...item, dueAt: 123, recur: { f: "week", n: 2 } }] } },
				"todo",
			),
		).toBe(true);
		expect(
			saneContent({ todo: { ...base, items: [{ ...item, recur: { f: "day", n: 0 } }] } }, "todo"),
		).toBe(false);
		expect(
			saneContent(
				{ todo: { ...base, items: [{ ...item, recur: { f: "fortnight", n: 1 } }] } },
				"todo",
			),
		).toBe(false);
		expect(
			saneContent({ todo: { ...base, items: [{ ...item, assignee: "other" }] } }, "todo"),
		).toBe(false);
		expect(saneContent({ todo: { ...base, items: [{ ...item, reactions: [1] }] } }, "todo")).toBe(
			false,
		);
		expect(saneContent({ todo: { ...base, items: [{ text: "x", done: false }] } }, "todo")).toBe(
			false,
		);
	});

	it("validates line markers, weight, route and endpoints", () => {
		const line = valid.line as unknown as { line: Record<string, unknown> };
		expect(saneContent(valid.line, "line")).toBe(true);
		expect(saneContent({ line: { ...line.line, fromMarker: "spear" } }, "line")).toBe(false);
		expect(saneContent({ line: { ...line.line, weight: "bold" } }, "line")).toBe(false);
		expect(saneContent({ line: { ...line.line, route: "diagonal" } }, "line")).toBe(false);
		expect(saneContent({ line: { ...line.line, from: { x: "0", y: 0 } } }, "line")).toBe(false);
		expect(saneContent({ line: { ...line.line, label: 9 } }, "line")).toBe(false);
	});

	it("validates strokes including widths length", () => {
		const stroke = {
			pts: [
				[0, 0],
				[1, 1],
			],
			color: "#000",
			size: 2,
		};
		expect(saneContent({ sketch: { strokes: [stroke] } }, "sketch")).toBe(true);
		expect(saneContent({ sketch: { strokes: [{ ...stroke, widths: [1] }] } }, "sketch")).toBe(
			false,
		);
		expect(
			saneContent({ sketch: { strokes: [{ ...stroke, widths: ["a", "b"] }] } }, "sketch"),
		).toBe(false);
		expect(
			saneContent({ sketch: { strokes: [{ ...stroke, pts: [[0], [1, 1]] }] } }, "sketch"),
		).toBe(false);
	});

	it("requires a non-empty rectangular table grid with matching widths", () => {
		const t0 = { title: "", caption: "" };
		expect(saneContent({ table: { ...t0, cells: [[{ text: "a" }]] } }, "table")).toBe(true);
		expect(saneContent({ table: { ...t0, cells: [] } }, "table")).toBe(false);
		expect(saneContent({ table: { ...t0, cells: [[]] } }, "table")).toBe(false);
		expect(
			saneContent(
				{ table: { ...t0, cells: [[{ text: "a" }], [{ text: "b" }, { text: "c" }]] } },
				"table",
			),
		).toBe(false);
		expect(
			saneContent({ table: { ...t0, cells: [[{ text: "a" }]], widths: [100, 200] } }, "table"),
		).toBe(false);
		expect(
			saneContent({ table: { ...t0, cells: [[{ text: "a" }]], widths: [100, "x"] } }, "table"),
		).toBe(false);
		expect(
			saneContent({ table: { ...t0, cells: [[{ text: "a", type: "bogus" }]] } }, "table"),
		).toBe(false);
		expect(
			saneContent({ table: { ...t0, cells: [[{ text: "a", alignH: "justify" }]] } }, "table"),
		).toBe(false);
	});

	it("maps every element type to its content key", () => {
		for (const type of Object.keys(valid) as ElementType[]) {
			const key = CONTENT_KEY[type];
			expect(Object.keys(valid[type])).toEqual([key]);
		}
	});
});
