import { describe, expect, it } from "vitest";
import { embedSrc, providerOf, urlTitle } from "../src/net/embeds";

describe("embedSrc edge cases", () => {
	it("handles youtube live/embed paths and rejects lookalike hosts", () => {
		expect(embedSrc("video", "https://www.youtube.com/live/abc123XYZ")).toContain("abc123XYZ");
		expect(embedSrc("video", "https://m.youtube.com/watch?v=abc123XYZ")).toContain("abc123XYZ");
		// notyoutube.com must not match the youtube.com suffix rule.
		expect(embedSrc("video", "https://notyoutube.com/watch?v=abc123XYZ")).toBeNull();
		expect(embedSrc("video", "https://youtube.com.evil.example/watch?v=abc123XYZ")).toBeNull();
	});

	it("parses vimeo numeric ids only", () => {
		expect(embedSrc("video", "https://vimeo.com/video/123456")).toContain(
			"player.vimeo.com/video/123456",
		);
		expect(embedSrc("video", "https://vimeo.com/123456789")).toContain("123456789");
		expect(embedSrc("video", "https://vimeo.com/abc")).toBeNull();
	});

	it("builds map embeds from place, search and q params", () => {
		// mapQuery prefers coordinates when the url carries them.
		expect(embedSrc("map", "https://www.google.com/maps/place/Torre+Eiffel/@48.8,2.3")).toContain(
			"48.8%2C2.3",
		);
		expect(embedSrc("map", "https://www.google.com/maps/place/Torre+Eiffel")).toContain(
			"Torre%20Eiffel",
		);
		expect(embedSrc("map", "https://maps.google.co.uk/maps/search/Belgrade")).toContain("Belgrade");
		expect(embedSrc("map", "https://www.google.com/maps?q=coffee+shop")).toContain("coffee%20shop");
		// A bare short-link url still embeds.
		expect(embedSrc("map", "https://maps.app.goo.gl/xyz")).toBeTruthy();
	});
});

describe("urlTitle", () => {
	it("prefers the place name over coordinates", () => {
		expect(urlTitle("https://www.google.com/maps/place/Golden+Gate+Bridge/@37.8,-122.4")).toBe(
			"Golden Gate Bridge",
		);
		expect(urlTitle("https://www.google.com/maps/search/Central+Park")).toBe("Central Park");
		expect(urlTitle("https://www.google.com/maps?q=Tokyo+Tower")).toBe("Tokyo Tower");
	});

	it("falls back to coordinates and rejects non-maps urls", () => {
		expect(urlTitle("https://www.google.com/maps/@40.7,-74.0,12z")).toBe("40.7,-74.0");
		expect(urlTitle("https://example.com/maps/place/X")).toBeNull();
		expect(urlTitle("not a url")).toBeNull();
	});
});

describe("providerOf", () => {
	it("recognises providers per embed kind", () => {
		expect(providerOf("video", "https://youtu.be/abc123XYZ")).toBe("youtube");
		expect(providerOf("video", "https://vimeo.com/123456")).toBe("vimeo");
		expect(providerOf("audio", "https://open.spotify.com/album/x1")).toBe("spotify");
		expect(providerOf("audio", "https://soundcloud.com/a/b")).toBe("soundcloud");
		expect(providerOf("map", "https://maps.app.goo.gl/xyz")).toBe("maps");
	});

	it("returns null for mismatched kinds and unknown hosts", () => {
		expect(providerOf("video", "https://open.spotify.com/track/x")).toBeNull();
		expect(providerOf("audio", "https://youtube.com/watch?v=x")).toBeNull();
		expect(providerOf("map", "https://example.com")).toBeNull();
	});
});
