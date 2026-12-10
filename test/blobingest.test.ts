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
import { createBoard, emptyDoc, type Element } from "../src/state/schema";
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
