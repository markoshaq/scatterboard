// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { letterIcons, mountBoardIcon, recommendedIcons, searchIcons } from "../src/ui/boardicons";

vi.mock("../src/persist/blobs", () => ({
	imageBlobUrl: vi.fn(() => Promise.resolve("blob:fake")),
}));

describe("board icon search", () => {
	it("searchIcons matches keyword tags and empty query returns all", () => {
		const hits = searchIcons("goal");
		expect(hits.length).toBeGreaterThan(0);
		expect(hits.every((i) => i.kw.includes("goal") || i.kw.some((k) => k.includes("goal")))).toBe(
			true,
		);
		expect(searchIcons("")).toHaveLength(60);
		expect(searchIcons("zzz-no-match")).toHaveLength(0);
	});

	it("recommendedIcons flattens word matches, deduped and capped", () => {
		const rec = recommendedIcons("game launch week");
		expect(rec.length).toBeGreaterThan(0);
		expect(rec.length).toBeLessThanOrEqual(18);
		const ids = rec.map((i) => i.id);
		expect(new Set(ids).size).toBe(ids.length);
		// Every glyph carries its own id as the first keyword.
		expect(rec.every((i) => i.kw[0] === i.id)).toBe(true);
	});

	it("letterIcons builds monogram, initials and digits", () => {
		expect(letterIcons("My Board")).toEqual([
			"MB",
			"M",
			"B",
			...Array.from({ length: 10 }, (_, i) => String(i)),
		]);
		expect(letterIcons("solo")).toEqual(["S", ...Array.from({ length: 10 }, (_, i) => String(i))]);
	});
});

describe("mountBoardIcon", () => {
	it("renders g: glyphs as inline svg", () => {
		const host = document.createElement("div");
		mountBoardIcon(host, "g:flag", "Launch");
		expect(host.dataset.icon).toBe("g:flag");
		expect(host.innerHTML).toContain("<svg");
		expect(host.innerHTML).toContain("viewBox");
	});

	it("renders c:/e: values as text", () => {
		const host = document.createElement("div");
		mountBoardIcon(host, "c:AB", "Title");
		expect(host.textContent).toBe("AB");
		mountBoardIcon(host, "e:X1", "Title");
		expect(host.textContent).toBe("X1");
	});

	it("falls back to the title initial for empty or unknown icons", () => {
		const host = document.createElement("div");
		mountBoardIcon(host, undefined, "hello world");
		expect(host.textContent).toBe("H");
		mountBoardIcon(host, "g:nope", "hello");
		expect(host.textContent).toBe("H");
		mountBoardIcon(host, "", "");
		expect(host.textContent).toBe("?");
	});

	it("renders b: blob icons as an img once the blob resolves", async () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		mountBoardIcon(host, "b:abc123", "T");
		expect(host.classList.contains("bicon-img")).toBe(true);
		await vi.waitFor(() => expect(host.querySelector("img")).not.toBeNull());
		expect(host.querySelector("img")?.src).toBe("blob:fake");
		host.remove();
	});
});
