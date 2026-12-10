// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchLinkPreview } from "../src/ui/unfurl";

function mockFetch(html: string, ok = true) {
	const fn = vi.fn(
		async (_url: string, _init?: RequestInit) =>
			({ ok, body: null, text: async () => html }) as Response,
	);
	vi.stubGlobal("fetch", fn);
	return fn;
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("fetchLinkPreview", () => {
	it("extracts og:title, og:description and og:image", async () => {
		mockFetch(`<html><head>
			<meta property="og:title" content="OG Title">
			<meta property="og:description" content="OG Desc">
			<meta property="og:image" content="/img.png">
		</head></html>`);
		const res = await fetchLinkPreview("https://example.com/page");
		expect(res).toEqual({
			title: "OG Title",
			desc: "OG Desc",
			image: "https://example.com/img.png",
		});
	});

	it("falls back to <title> and name=description", async () => {
		mockFetch(`<html><head><title>Plain Title</title>
			<meta name="description" content="Plain desc"></head></html>`);
		const res = await fetchLinkPreview("https://example.com/");
		expect(res?.title).toBe("Plain Title");
		expect(res?.desc).toBe("Plain desc");
	});

	it("returns null on a non-ok response", async () => {
		mockFetch("nope", false);
		expect(await fetchLinkPreview("https://example.com/")).toBeNull();
	});

	it("returns null when the page has no usable meta", async () => {
		mockFetch("<html><head></head><body>nothing</body></html>");
		expect(await fetchLinkPreview("https://example.com/")).toBeNull();
	});

	it("skips non-http(s) og:image values but keeps the rest", async () => {
		mockFetch(`<html><head>
			<meta property="og:title" content="T">
			<meta property="og:image" content="javascript:alert(1)">
		</head></html>`);
		const res = await fetchLinkPreview("https://example.com/");
		expect(res?.title).toBe("T");
		expect(res?.image).toBeUndefined();
	});

	it("returns null when fetch rejects", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => Promise.reject(new Error("offline"))),
		);
		expect(await fetchLinkPreview("https://example.com/")).toBeNull();
	});

	it("requests through the allorigins proxy with the encoded url", async () => {
		const fn = mockFetch("<html><head><title>x</title></head></html>");
		await fetchLinkPreview("https://example.com/a b");
		expect(fn).toHaveBeenCalledWith(
			expect.stringContaining("api.allorigins.win/raw?url="),
			expect.objectContaining({ signal: expect.any(AbortSignal) }),
		);
		expect(fn.mock.calls[0]![0]).toContain(encodeURIComponent("https://example.com/a b"));
	});
});
