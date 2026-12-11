// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { BoardExport } from "../src/app/export";
import { exportBoard, parseBoardExport } from "../src/export/boardio";
import { putBlob } from "../src/persist/blobs";
import {
	createBoard,
	createBoardCard,
	createFile,
	createImage,
	createNote,
	type Doc,
	type Element,
	emptyDoc,
	type ID,
	noteText,
	UNSORTED,
} from "../src/state/schema";
import { Store } from "../src/state/store";
import { makeFakeIdb } from "./helpers/fakeidb";

const dlText = vi.fn();
const dlBlob = vi.fn();
const toastMock = vi.fn();

vi.mock("../src/draw/strokes", async (importActual) => {
	const actual = await importActual<typeof import("../src/draw/strokes")>();
	return { ...actual, downloadTextFile: (...args: unknown[]) => dlText(...args) };
});
vi.mock("../src/export/download", async (importActual) => {
	const actual = await importActual<typeof import("../src/export/download")>();
	return { ...actual, downloadBlob: (...args: unknown[]) => dlBlob(...args) };
});
vi.mock("../src/ui/toast", () => ({
	toast: (...args: unknown[]) => toastMock(...args),
	busy: vi.fn(() => () => {}),
	hint: vi.fn(),
	choice: vi.fn(),
	dismissEl: vi.fn(),
}));

vi.stubGlobal("indexedDB", makeFakeIdb());

function baseApp(title = "Sprint Plan!") {
	const d = emptyDoc();
	d.boards.home = createBoard({ id: "home", title });
	const store = new Store(d);
	const raw = {
		doc: d,
		store,
		boardId: "home" as ID | null,
		locked: false,
		board: () => (raw.boardId ? d.boards[raw.boardId] : undefined),
		lockedView: () => raw.locked,
		editing: { endEdit: vi.fn() },
		saver: { markExported: vi.fn(), scheduleSave: vi.fn(), flush: async () => {} },
		routing: {
			openBoard: vi.fn((id: ID) => {
				raw.boardId = id;
			}),
		},
		panels: { snippetFor: () => "snip" },
		layer: {
			elements: () => [] as Element[],
			members: () => [] as Element[],
			rectOf: (e: Element) => ({ x: e.x, y: e.y, w: e.w ?? 240, h: 100 }),
			view: () => undefined,
			pin: new Set<ID>(),
		},
		resolvedLines: () => [],
		overlays: {},
		clipboard: { copySet: () => [] as Element[] },
		prefs: {},
	};
	const app = raw as unknown as App;
	return { d, store, raw, app, ex: new BoardExport(app) };
}

function put(d: Doc, el: Element) {
	d.elements[el.id] = el;
	return el;
}

function mediaNames(ex: BoardExport, boardId: ID | null = null, subs = false): string[] {
	return ex
		.boardMedia(boardId, subs)
		.map((e) =>
			"image" in e.content ? e.content.image.name : "file" in e.content ? e.content.file.name : "",
		)
		.sort();
}

beforeEach(() => {
	dlText.mockClear();
	dlBlob.mockClear();
	toastMock.mockClear();
});

describe("exportFileBase", () => {
	it("slugifies the board title", () => {
		const { ex } = baseApp("Sprint Plan!");
		expect(ex.exportFileBase()).toBe("sprint-plan");
	});

	it("falls back to 'board' without a titled board", () => {
		const { ex, raw } = baseApp();
		raw.boardId = null;
		expect(ex.exportFileBase()).toBe("board");
	});
});

describe("boardMedia", () => {
	function seed() {
		const ctx = baseApp();
		const { d } = ctx;
		d.boards.sub = createBoard({ id: "sub", title: "Sub", parentId: "home" });
		d.boards.grand = createBoard({ id: "grand", title: "Grand", parentId: "sub" });
		put(d, createNote(d, "home", 0, 0, "note"));
		put(d, createImage(d, "home", 0, 0, "b1", "photo.png", 1.5));
		put(d, createFile(d, "home", 0, 0, "b2", "doc.pdf", 10, "application/pdf"));
		put(d, createImage(d, "sub", 0, 0, "b3", "sub.png", 1));
		put(d, createImage(d, "grand", 0, 0, "b4", "grand.png", 1));
		const filed = put(d, createImage(d, "home", 0, 0, "b5", "filed.png", 1));
		filed.parentId = UNSORTED;
		return ctx;
	}

	it("returns only blob media on the given board", () => {
		const { ex } = seed();
		expect(mediaNames(ex, "home")).toEqual(["doc.pdf", "photo.png"]);
		expect(mediaNames(ex, "sub")).toEqual(["sub.png"]);
	});

	it("excludes notes, unsorted filings and other boards", () => {
		const { ex } = seed();
		const names = mediaNames(ex, "home");
		expect(names).not.toContain("note");
		expect(names).not.toContain("filed.png");
		expect(names).not.toContain("sub.png");
		expect(names).not.toContain("grand.png");
	});

	it("walks the whole subtree only with subs", () => {
		const { ex } = seed();
		expect(mediaNames(ex, "home", true)).toEqual(["doc.pdf", "grand.png", "photo.png", "sub.png"]);
		expect(mediaNames(ex, "sub", true)).toEqual(["grand.png", "sub.png"]);
	});

	it("returns nothing without a board", () => {
		const { ex, raw } = seed();
		raw.boardId = null;
		expect(ex.boardMedia()).toEqual([]);
		expect(ex.boardMedia(null)).toEqual([]);
	});
});

describe("exportLinear", () => {
	it("downloads markdown, plain text and word html under the board slug", () => {
		const { d, ex } = baseApp();
		put(d, createNote(d, "home", 0, 0, "hello export"));
		ex.exportLinear("md");
		expect(dlText).toHaveBeenCalledWith(
			"sprint-plan.md",
			expect.stringContaining("hello export"),
			"text/markdown",
		);
		ex.exportLinear("txt");
		expect(dlText).toHaveBeenCalledWith("sprint-plan.txt", expect.any(String));
		ex.exportLinear("doc");
		expect(dlText).toHaveBeenCalledWith(
			"sprint-plan.doc",
			expect.any(String),
			"application/msword",
		);
	});

	it("commits edits, marks exported and toasts", () => {
		const { raw, ex } = baseApp();
		ex.exportLinear("md");
		expect(raw.editing.endEdit).toHaveBeenCalled();
		expect(raw.saver.markExported).toHaveBeenCalled();
		expect(toastMock).toHaveBeenCalledWith(expect.any(String), "ok");
	});

	it("expands sub-boards only when exportSubs is on", () => {
		const { d, ex } = baseApp();
		d.boards.sub = createBoard({ id: "sub", title: "Sub", parentId: "home" });
		put(d, createBoardCard(d, "home", "sub", 0, 0));
		put(d, createNote(d, "sub", 0, 0, "inner note"));
		ex.exportLinear("md");
		expect(dlText.mock.calls[0]![1]).not.toContain("inner note");
		ex.exportSubs = true;
		ex.exportLinear("md");
		expect(dlText.mock.calls[1]![1]).toContain("inner note");
	});

	it("does nothing without an active board", () => {
		const { raw, ex } = baseApp();
		raw.boardId = null;
		ex.exportLinear("md");
		expect(dlText).not.toHaveBeenCalled();
	});
});

describe("exportJson", () => {
	it("downloads the board subtree as versioned json", () => {
		const { d, raw, ex } = baseApp();
		put(d, createNote(d, "home", 0, 0, "json note"));
		ex.exportJson();
		const [name, text, mime] = dlText.mock.calls.at(-1)!;
		expect(name).toBe("sprint-plan.json");
		expect(mime).toBe("application/json");
		const parsed = parseBoardExport(text as string);
		expect(parsed?.board).toBe("home");
		expect(parsed?.elements.some((e) => e.type === "note")).toBe(true);
		expect(raw.editing.endEdit).toHaveBeenCalled();
		expect(raw.saver.markExported).toHaveBeenCalled();
	});

	it("does nothing without an active board", () => {
		const { raw, ex } = baseApp();
		raw.boardId = null;
		ex.exportJson();
		expect(dlText).not.toHaveBeenCalled();
	});
});

describe("mediaZip", () => {
	it("zips board media with deduped stored names", async () => {
		const { d, ex } = baseApp();
		await putBlob("zb1", new Blob(["aaa"], { type: "image/png" }));
		await putBlob("zb2", new Blob(["bbb"], { type: "image/png" }));
		put(d, createImage(d, "home", 0, 0, "zb1", "photo.png", 1));
		put(d, createImage(d, "home", 0, 0, "zb2", "photo.png", 1));
		const blob = await ex.mediaZip("home");
		expect(blob).not.toBeNull();
		expect(blob!.type).toBe("application/zip");
		const text = await blob!.text();
		expect(text).toContain("photo.png");
		expect(text).toContain("photo 2.png");
	});

	it("skips missing blobs and returns null when nothing is stored", async () => {
		const { d, ex } = baseApp();
		put(d, createImage(d, "home", 0, 0, "ghost", "g.png", 1));
		expect(await ex.mediaZip("home")).toBeNull();
		await putBlob("zb3", new Blob(["x"]));
		put(d, createImage(d, "home", 0, 0, "zb3", "real.png", 1));
		expect(await ex.mediaZip("home")).not.toBeNull();
	});

	it("includes sub-board media only with subs", async () => {
		const { d, ex } = baseApp();
		d.boards.sub = createBoard({ id: "sub", title: "Sub", parentId: "home" });
		await putBlob("zb4", new Blob(["s"]));
		put(d, createImage(d, "sub", 0, 0, "zb4", "sub.png", 1));
		expect(await ex.mediaZip("home")).toBeNull();
		expect(await ex.mediaZip("home", true)).not.toBeNull();
	});

	it("strips path separators from stored names", async () => {
		const { d, ex } = baseApp();
		await putBlob("zb5", new Blob(["x"]));
		put(d, createFile(d, "home", 0, 0, "zb5", "../evil\\name.pdf", 3, "application/pdf"));
		const blob = await ex.mediaZip("home");
		const text = await blob!.text();
		expect(text).toContain("..evilname.pdf");
		expect(text).not.toContain("../evil");
	});
});

describe("exportFilesZip", () => {
	it("downloads the media archive and marks exported", async () => {
		const { d, raw, ex } = baseApp();
		await putBlob("zb6", new Blob(["x"]));
		put(d, createImage(d, "home", 0, 0, "zb6", "a.png", 1));
		await ex.exportFilesZip();
		expect(dlBlob).toHaveBeenCalledWith("sprint-plan-files.zip", expect.any(Blob));
		expect(raw.saver.markExported).toHaveBeenCalled();
	});

	it("toasts an error when the board has no media", async () => {
		const { raw, ex } = baseApp();
		await ex.exportFilesZip();
		expect(dlBlob).not.toHaveBeenCalled();
		expect(raw.saver.markExported).not.toHaveBeenCalled();
		expect(toastMock).toHaveBeenCalledWith(expect.any(String), "err");
	});
});

describe("importBoardText", () => {
	function exportPayload(): string {
		const src = emptyDoc();
		src.boards.b1 = createBoard({ id: "b1", title: "Imported" });
		const note = createNote(src, "b1", 10, 20, "imported note");
		src.elements[note.id] = note;
		const text = exportBoard(src, "b1");
		expect(text).toBeTruthy();
		return text!;
	}

	it("imports a board export as one undoable batch under home", () => {
		const { d, store, raw, ex } = baseApp();
		const bid = ex.importBoardText(exportPayload());
		expect(bid).toBeTruthy();
		expect(d.boards[bid!]?.parentId).toBe("home");
		expect(d.boards[bid!]?.title).toBe("Imported");
		// A host board card on home points at the imported root.
		const card = Object.values(d.elements).find(
			(e) => e.boardId === "home" && "boardRef" in e.content,
		);
		expect(card && "boardRef" in card.content && card.content.boardRef).toBe(bid);
		// The note landed on the imported board under a fresh id.
		const note = Object.values(d.elements).find((e) => e.boardId === bid);
		expect(note && noteText(note)).toBe("imported note");
		expect(note!.id).not.toBe("e1");
		expect(raw.routing.openBoard).toHaveBeenCalledWith(bid);
		// The whole import is a single undo entry.
		store.undo();
		expect(d.boards[bid!]).toBeUndefined();
	});

	it("returns null for unparseable payloads", () => {
		const { store, ex } = baseApp();
		const rev = store.rev;
		expect(ex.importBoardText("not json")).toBeNull();
		expect(ex.importBoardText("{}")).toBeNull();
		expect(store.rev).toBe(rev);
	});

	it("honours an explicit host board id", () => {
		const { d, ex } = baseApp();
		d.boards.other = createBoard({ id: "other", title: "Other" });
		const bid = ex.importBoardText(exportPayload(), "other");
		expect(bid).toBeTruthy();
		expect(d.boards[bid!]?.parentId).toBe("other");
		expect(ex.importBoardText(exportPayload(), "missing")).toBeNull();
	});

	it("round-trips a board through exportJson and importBoardText", () => {
		const { d, ex } = baseApp();
		put(d, createNote(d, "home", 0, 0, "round trip"));
		ex.exportJson();
		const text = dlText.mock.calls.at(-1)![1] as string;
		const bid = ex.importBoardText(text);
		expect(bid).toBeTruthy();
		expect(d.boards[bid!]?.parentId).toBe("home");
		const copies = Object.values(d.elements).filter(
			(e) => e.boardId === bid && noteText(e) === "round trip",
		);
		expect(copies).toHaveLength(1);
		// The original stays put: import is a copy, not a move.
		expect(
			Object.values(d.elements).filter((e) => e.boardId === "home" && noteText(e) === "round trip"),
		).toHaveLength(1);
	});
});
