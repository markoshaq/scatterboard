// @vitest-environment happy-dom
// Ingest-time neutralization of script-capable blob types: a dropped
// html/svg/xhtml file must never persist with a type a blob: navigation
// would render as an active same-origin document.
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/persist/blobs", async (importActual) => {
	const actual = await importActual<typeof import("../src/persist/blobs")>();
	return { ...actual, putBlob: async () => {} };
});

import { ingestFiles } from "../src/ingest/files";
import { imageTypedBlob } from "../src/persist/blobs";
import { createBoard, type Element, emptyDoc } from "../src/state/schema";
import { Store } from "../src/state/store";

async function ingestOne(file: File): Promise<Element | null> {
	const doc = emptyDoc();
	doc.boards.home = createBoard({ id: "home", title: "Home" });
	const els: Element[] = [];
	const store = new Store(doc);
	await ingestFiles(
		[file],
		{ x: 0, y: 0 },
		{
			doc,
			boardId: "home",
			dispatch: (a) => {
				store.dispatch(a);
				if (a.type === "batch")
					for (const x of a.actions) if (x.type === "element.create") els.push(x.el);
			},
			select: () => {},
			parentFor: () => null,
		},
	);
	return els[0] ?? null;
}

describe("ingestFiles blob type neutralization", () => {
	it("stores a dropped html file with an octet-stream card mime", async () => {
		const el = await ingestOne(
			new File(["<script>1</script>"], "evil.html", { type: "text/html" }),
		);
		expect(el).toBeTruthy();
		expect(el && "file" in el.content && el.content.file.mime).toBe("application/octet-stream");
	});

	it("stores a dropped svg file with an octet-stream card mime", async () => {
		const el = await ingestOne(new File(["<svg/>"], "evil.svg", { type: "image/svg+xml" }));
		expect(el).toBeTruthy();
		expect(el && "file" in el.content && el.content.file.mime).toBe("application/octet-stream");
	});

	it("keeps harmless types untouched", async () => {
		const el = await ingestOne(new File(["%PDF-1.4"], "doc.pdf", { type: "application/pdf" }));
		expect(el && "file" in el.content && el.content.file.mime).toBe("application/pdf");
	});
});

describe("imageTypedBlob decode-time re-type", () => {
	const octet = (text: string) => new Blob([text], { type: "application/octet-stream" });

	it("re-types octet-stream svg bytes so image decoders accept them", async () => {
		const out = await imageTypedBlob(
			octet('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>'),
		);
		expect(out.type).toBe("image/svg+xml");
		expect(await out.text()).toContain("<svg");
	});

	it("tolerates leading whitespace and comments before the svg tag", async () => {
		const out = await imageTypedBlob(octet("  \n<!-- c -->\n<svg viewBox='0 0 1 1'/>"));
		expect(out.type).toBe("image/svg+xml");
	});

	it("leaves octet-stream html and binary bytes alone", async () => {
		for (const body of ["<html><body>hi</body></html>", "%PDF-1.4 binary"]) {
			const blob = octet(body);
			const out = await imageTypedBlob(blob);
			expect(out.type).toBe("application/octet-stream");
		}
	});

	it("passes already-typed blobs through unchanged", async () => {
		const png = new Blob(["x"], { type: "image/png" });
		expect(await imageTypedBlob(png)).toBe(png);
	});
});
