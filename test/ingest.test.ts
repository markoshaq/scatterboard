import { describe, expect, it, vi } from "vitest";
import { fmtSize, ingestFiles, ingestPaste, parseUrlText } from "../src/ingest/files";
import { getBlob } from "../src/persist/blobs";
import { type Element, emptyDoc } from "../src/state/schema";
import { makeFakeIdb } from "./helpers/fakeidb";

vi.stubGlobal("indexedDB", makeFakeIdb());

describe("fmtSize", () => {
	it("formats bytes, KB and MB with trimmed decimals", () => {
		expect(fmtSize(0)).toBe("0 B");
		expect(fmtSize(512)).toBe("512 B");
		expect(fmtSize(1023)).toBe("1023 B");
		expect(fmtSize(1024)).toBe("1 KB");
		expect(fmtSize(1536)).toBe("1.5 KB");
		expect(fmtSize(1024 * 1024)).toBe("1 MB");
		expect(fmtSize(2.4 * 1024 * 1024)).toBe("2.4 MB");
	});
});

describe("parseUrlText", () => {
	it("accepts http(s) urls and bare domains", () => {
		expect(parseUrlText("https://example.com/x?y=1")).toBe("https://example.com/x?y=1");
		expect(parseUrlText("http://a.b")).toBe("http://a.b/");
		expect(parseUrlText("example.com")).toBe("https://example.com/");
		expect(parseUrlText("  example.com  ")).toBe("https://example.com/");
		expect(parseUrlText("localhost:3000/dev")).toBe("https://localhost:3000/dev");
		expect(parseUrlText("localhost")).toBe("https://localhost/");
	});

	it("rejects non-web schemes, whitespace and junk", () => {
		expect(parseUrlText("javascript:alert(1)")).toBeNull();
		expect(parseUrlText("mailto:a@b.c")).toBeNull();
		expect(parseUrlText("file:///etc/passwd")).toBeNull();
		expect(parseUrlText("two words.com")).toBeNull();
		expect(parseUrlText("")).toBeNull();
		expect(parseUrlText("   ")).toBeNull();
		expect(parseUrlText("notaurl")).toBeNull();
		expect(parseUrlText("x".repeat(2100))).toBeNull();
	});
});

describe("ingestPaste", () => {
	const paste = (opts: { files?: File[]; text?: string }) =>
		ingestPaste({
			clipboardData: {
				files: opts.files ?? [],
				getData: (t: string) => (t === "text/plain" ? (opts.text ?? "") : ""),
			},
		} as unknown as ClipboardEvent);

	it("prefers files over text", () => {
		const f = new File(["x"], "a.png", { type: "image/png" });
		const out = paste({ files: [f], text: "https://example.com" });
		expect(out.files).toEqual([f]);
		expect(out.url).toBeNull();
	});

	it("parses a url when no files are present", () => {
		expect(paste({ text: "example.com" }).url).toBe("https://example.com/");
		expect(paste({ text: "not a url" }).url).toBeNull();
		expect(paste({}).url).toBeNull();
		expect(paste({}).files).toEqual([]);
	});
});

describe("ingestFiles", () => {
	function api() {
		return {
			doc: emptyDoc(),
			boardId: "home",
			dispatch: vi.fn(),
			select: vi.fn(),
			parentFor: () => null,
		};
	}
	const created = (a: ReturnType<typeof api>): Element[] =>
		(a.dispatch.mock.calls[0]![0] as { actions: { el: Element }[] }).actions.map((x) => x.el);

	it("turns a dropped csv into a table card in one batch", async () => {
		const a = api();
		const csv = new File(["name,qty\napples,3\npears,5\n"], "fruit.csv", { type: "text/csv" });
		await ingestFiles([csv], { x: 10, y: 20 }, a);
		const els = created(a);
		expect(els).toHaveLength(1);
		expect(els[0]!.type).toBe("table");
		const table = (els[0]!.content as { table: { cells: { text: string }[][]; title: string } })
			.table;
		expect(table.title).toBe("fruit");
		expect(table.cells.map((r) => r.map((c) => c.text))).toEqual([
			["name", "qty"],
			["apples", "3"],
			["pears", "5"],
		]);
		expect(a.select).toHaveBeenCalledWith([els[0]!.id]);
	});

	it("lands generic files as file cards with the blob stored", async () => {
		const a = api();
		const f = new File(["hello"], "notes.txt", { type: "text/plain" });
		await ingestFiles([f], { x: 0, y: 0 }, a);
		const els = created(a);
		expect(els).toHaveLength(1);
		const file = (els[0]!.content as { file: { blobRef: string; name: string; mime: string } })
			.file;
		expect(file.name).toBe("notes.txt");
		expect(file.mime).toBe("text/plain");
		expect(await getBlob(file.blobRef)).toBeInstanceOf(Blob);
	});

	it("neutralizes script-capable types before storing", async () => {
		const a = api();
		const html = new File(["<script>alert(1)</script>"], "x.html", { type: "text/html" });
		await ingestFiles([html], { x: 0, y: 0 }, a);
		const els = created(a);
		const file = (els[0]!.content as { file: { mime: string } }).file;
		expect(file.mime).toBe("application/octet-stream");
	});

	it("stacks multiple files with an offset and skips empty input", async () => {
		const a = api();
		await ingestFiles([], { x: 0, y: 0 }, a);
		expect(a.dispatch).not.toHaveBeenCalled();
		const files = [
			new File(["1"], "a.txt", { type: "text/plain" }),
			new File(["2"], "b.txt", { type: "text/plain" }),
		];
		await ingestFiles(files, { x: 100, y: 200 }, a);
		const els = created(a);
		expect(els).toHaveLength(2);
		expect(els[0]!.x).toBe(100);
		expect(els[1]!.x).toBe(124);
	});
});
