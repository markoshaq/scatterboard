// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	backgroundMask,
	canvasBlob,
	cropImage,
	decodeBitmap,
	loadBitmap,
	oriented,
	removeBackground,
} from "../src/editor/imgops";
import { imageBlob } from "../src/persist/blobs";

vi.mock("../src/persist/blobs", () => ({ imageBlob: vi.fn() }));
const imageBlobMock = vi.mocked(imageBlob);

type ImageDataLike = { data: Uint8ClampedArray; width: number; height: number };
type RecCtx = {
	translate: ReturnType<typeof vi.fn>;
	rotate: ReturnType<typeof vi.fn>;
	scale: ReturnType<typeof vi.fn>;
	drawImage: ReturnType<typeof vi.fn>;
	getImageData: ReturnType<typeof vi.fn>;
	putImageData: ReturnType<typeof vi.fn>;
};

// Every canvas created under test gets a recording 2d context; the
// ctxs array is in creation order. pixelsFor lets a test supply the
// ImageData getImageData returns (a fresh copy per call).
const ctxs: RecCtx[] = [];
let pixelsFor: ((w: number, h: number) => ImageDataLike) | null = null;

function recCtx(): RecCtx {
	return {
		translate: vi.fn(),
		rotate: vi.fn(),
		scale: vi.fn(),
		drawImage: vi.fn(),
		getImageData: vi.fn((_x: number, _y: number, w: number, h: number) =>
			pixelsFor ? pixelsFor(w, h) : { data: new Uint8ClampedArray(w * h * 4), width: w, height: h },
		),
		putImageData: vi.fn(),
	};
}

(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => {
	const ctx = recCtx();
	ctxs.push(ctx);
	return ctx;
};

class FakeImage {
	static nw = 800;
	static nh = 600;
	static failDecode = false;
	src = "";
	naturalWidth = FakeImage.nw;
	naturalHeight = FakeImage.nh;
	async decode() {
		if (FakeImage.failDecode) throw new Error("decode failed");
	}
}

const fakeSrc = (w: number, h: number) => ({ width: w, height: h }) as unknown as HTMLCanvasElement;

beforeEach(() => {
	ctxs.length = 0;
	pixelsFor = null;
	imageBlobMock.mockReset();
	FakeImage.nw = 800;
	FakeImage.nh = 600;
	FakeImage.failDecode = false;
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("oriented", () => {
	it("keeps source dimensions and skips rotation at rotQ 0", () => {
		const src = fakeSrc(100, 50);
		const cv = oriented(src, 0, false, false);
		expect(cv.width).toBe(100);
		expect(cv.height).toBe(50);
		const ctx = ctxs[0]!;
		expect(ctx.translate).toHaveBeenCalledWith(50, 25);
		expect(ctx.rotate.mock.calls[0]![0]).toBeCloseTo(0);
		expect(ctx.scale).toHaveBeenCalledWith(1, 1);
		expect(ctx.drawImage).toHaveBeenCalledWith(src, -50, -25);
	});

	it("swaps dimensions and rotates a quarter turn", () => {
		const src = fakeSrc(100, 50);
		const cv = oriented(src, 1, false, false);
		expect(cv.width).toBe(50);
		expect(cv.height).toBe(100);
		const ctx = ctxs[0]!;
		expect(ctx.translate).toHaveBeenCalledWith(25, 50);
		expect(ctx.rotate.mock.calls[0]![0]).toBeCloseTo(-Math.PI / 2);
		expect(ctx.drawImage).toHaveBeenCalledWith(src, -50, -25);
	});

	it("rotates a half turn without swapping", () => {
		const src = fakeSrc(100, 50);
		const cv = oriented(src, 2, false, false);
		expect(cv.width).toBe(100);
		expect(cv.height).toBe(50);
		expect(ctxs[0]!.rotate.mock.calls[0]![0]).toBeCloseTo(-Math.PI);
	});

	it("rotates three quarters the other way", () => {
		const src = fakeSrc(100, 50);
		const cv = oriented(src, 3, false, false);
		expect(cv.width).toBe(50);
		expect(cv.height).toBe(100);
		expect(ctxs[0]!.rotate.mock.calls[0]![0]).toBeCloseTo((-3 * Math.PI) / 2);
	});

	it("applies horizontal and vertical mirrors as negative scale", () => {
		const src = fakeSrc(100, 50);
		oriented(src, 0, true, false);
		expect(ctxs[0]!.scale).toHaveBeenCalledWith(-1, 1);
		oriented(src, 0, false, true);
		expect(ctxs[1]!.scale).toHaveBeenCalledWith(1, -1);
		oriented(src, 0, true, true);
		expect(ctxs[2]!.scale).toHaveBeenCalledWith(-1, -1);
	});
});

describe("cropImage", () => {
	it("crops to the rounded size and passes the source rect through", () => {
		const src = fakeSrc(100, 50);
		const cv = cropImage(src, { x: 10.4, y: 20.6, w: 30.4, h: 40.6 });
		expect(cv.width).toBe(30);
		expect(cv.height).toBe(41);
		expect(ctxs[0]!.drawImage).toHaveBeenCalledWith(src, 10.4, 20.6, 30.4, 40.6, 0, 0, 30, 41);
	});

	it("clamps degenerate crop sizes to 1px", () => {
		const cv = cropImage(fakeSrc(10, 10), { x: 0, y: 0, w: 0, h: -4 });
		expect(cv.width).toBe(1);
		expect(cv.height).toBe(1);
	});
});

describe("canvasBlob", () => {
	it("encodes png or jpeg via toBlob", async () => {
		(HTMLCanvasElement.prototype as unknown as { toBlob: unknown }).toBlob = function (
			this: HTMLCanvasElement,
			cb: (b: Blob | null) => void,
			type?: string,
		) {
			cb(new Blob(["x"], { type: type ?? "image/png" }));
		};
		const cv = document.createElement("canvas");
		expect((await canvasBlob(cv, true))?.type).toBe("image/png");
		expect((await canvasBlob(cv, false))?.type).toBe("image/jpeg");
	});
});

describe("decodeBitmap", () => {
	it("returns the bitmap directly when createImageBitmap works", async () => {
		const bmp = { width: 4, height: 4 } as ImageBitmap;
		const cib = vi.fn(async () => bmp);
		vi.stubGlobal("createImageBitmap", cib);
		const blob = new Blob(["x"]);
		expect(await decodeBitmap(blob)).toBe(bmp);
		expect(cib).toHaveBeenCalledWith(blob);
	});

	it("falls back to image decode + canvas for svg-only blobs", async () => {
		const bmp = { width: 1, height: 1 } as ImageBitmap;
		const cib = vi.fn().mockRejectedValueOnce(new Error("svg")).mockResolvedValueOnce(bmp);
		vi.stubGlobal("createImageBitmap", cib);
		vi.stubGlobal("Image", FakeImage);
		const revoke = vi.fn();
		Object.assign(URL, { createObjectURL: vi.fn(() => "blob:fake"), revokeObjectURL: revoke });
		const blob = new Blob(["<svg/>"], { type: "image/svg+xml" });
		expect(await decodeBitmap(blob, 400, 300)).toBe(bmp);
		// The fallback drew the decoded image into a canvas at the
		// requested size, then re-bitmapped that canvas.
		expect(ctxs[0]!.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 400, 300);
		const cvArg = cib.mock.calls[1]![0] as HTMLCanvasElement;
		expect(cvArg.width).toBe(400);
		expect(cvArg.height).toBe(300);
		expect(revoke).toHaveBeenCalledWith("blob:fake");
	});

	it("uses the image's natural size when no override is given", async () => {
		const bmp = { width: 1, height: 1 } as ImageBitmap;
		const cib = vi.fn().mockRejectedValueOnce(new Error("svg")).mockResolvedValueOnce(bmp);
		vi.stubGlobal("createImageBitmap", cib);
		vi.stubGlobal("Image", FakeImage);
		Object.assign(URL, { createObjectURL: vi.fn(() => "blob:n"), revokeObjectURL: vi.fn() });
		await decodeBitmap(new Blob(["x"]));
		expect(ctxs[0]!.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 800, 600);
	});

	it("returns null when both decode paths fail", async () => {
		vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("no")));
		vi.stubGlobal("Image", FakeImage);
		FakeImage.failDecode = true;
		const revoke = vi.fn();
		Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: revoke });
		expect(await decodeBitmap(new Blob(["x"]))).toBeNull();
		expect(revoke).toHaveBeenCalledWith("blob:x");
	});
});

describe("loadBitmap", () => {
	it("returns null for a missing blob", async () => {
		imageBlobMock.mockResolvedValue(undefined);
		expect(await loadBitmap("b1")).toBeNull();
	});

	it("decodes a stored blob", async () => {
		const bmp = { width: 2, height: 2 } as ImageBitmap;
		vi.stubGlobal(
			"createImageBitmap",
			vi.fn(async () => bmp),
		);
		imageBlobMock.mockResolvedValue(new Blob(["x"]));
		expect(await loadBitmap("b1")).toBe(bmp);
	});

	it("returns null when the blob store fails", async () => {
		imageBlobMock.mockRejectedValue(new Error("idb"));
		expect(await loadBitmap("b1")).toBeNull();
	});
});

// RGBA helpers for backgroundMask tests.
type Rgba = [number, number, number, number];
const WHITE: Rgba = [255, 255, 255, 255];
const RED: Rgba = [255, 0, 0, 255];
const CLEAR: Rgba = [0, 0, 0, 0];

function raster(w: number, h: number, fill: (x: number, y: number) => Rgba): Uint8ClampedArray {
	const px = new Uint8ClampedArray(w * h * 4);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const [r, g, b, a] = fill(x, y);
			const i = (y * w + x) * 4;
			px[i] = r;
			px[i + 1] = g;
			px[i + 2] = b;
			px[i + 3] = a;
		}
	}
	return px;
}

describe("backgroundMask", () => {
	it("marks a uniform image as all background", () => {
		const { bg, soft } = backgroundMask(
			raster(4, 4, () => WHITE),
			4,
			4,
		);
		expect([...bg]).toEqual(new Array(16).fill(1));
		expect([...soft]).toEqual(new Array(16).fill(0));
	});

	it("keeps a contrasting pixel and softens it", () => {
		const { bg, soft } = backgroundMask(
			raster(5, 5, (x, y) => (x === 2 && y === 2 ? RED : WHITE)),
			5,
			5,
		);
		const i = 2 * 5 + 2;
		expect(bg[i]).toBe(0);
		expect(soft[i]).toBe(1);
		expect(bg[0]).toBe(1);
	});

	it("keeps a block interior while softening only its edge", () => {
		const { bg, soft } = backgroundMask(
			raster(7, 7, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? RED : WHITE)),
			7,
			7,
		);
		const at = (x: number, y: number) => y * 7 + x;
		// The 3x3 block is kept; its perimeter touches the cut.
		expect(bg[at(2, 2)]).toBe(0);
		expect(soft[at(2, 2)]).toBe(1);
		expect(soft[at(4, 4)]).toBe(1);
		// The block centre is kept and not softened.
		expect(bg[at(3, 3)]).toBe(0);
		expect(soft[at(3, 3)]).toBe(0);
		// Surrounding white is all background.
		expect(bg[at(0, 0)]).toBe(1);
		expect(bg[at(6, 6)]).toBe(1);
	});

	it("seeds every edge pixel, so edge-touching regions are all background", () => {
		// Both halves touch the border: each floods inward from its own
		// edge seeds, so the hard boundary between them never matters.
		const { bg, soft } = backgroundMask(
			raster(4, 4, (x) => (x < 2 ? WHITE : [0, 0, 0, 255])),
			4,
			4,
		);
		expect([...bg]).toEqual(new Array(16).fill(1));
		expect([...soft]).toEqual(new Array(16).fill(0));
	});

	it("floods around an interior wall that never touches the edge", () => {
		// 7x7 white with a black vertical bar at x=3, y=1..5: fully
		// interior, so white floods around its ends on both sides.
		const { bg, soft } = backgroundMask(
			raster(7, 7, (x, y) => (x === 3 && y >= 1 && y <= 5 ? [0, 0, 0, 255] : WHITE)),
			7,
			7,
		);
		const at = (x: number, y: number) => y * 7 + x;
		expect(bg[at(0, 3)]).toBe(1);
		expect(bg[at(6, 3)]).toBe(1);
		expect(bg[at(3, 3)]).toBe(0);
		expect(soft[at(3, 3)]).toBe(1);
		expect(soft[at(3, 0)]).toBe(0); // white above the bar is background
	});

	it("treats transparent pixels as background", () => {
		const { bg, soft } = backgroundMask(
			raster(3, 3, (x, y) => (x === 1 && y === 1 ? CLEAR : WHITE)),
			3,
			3,
		);
		expect(bg[4]).toBe(1);
		expect([...soft].every((s) => s === 0)).toBe(true);
	});
});

describe("removeBackground", () => {
	it("cuts the background and softens kept edges at full resolution", () => {
		// 7x7 white field with a 3x3 red block at the centre.
		const px = raster(7, 7, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 ? RED : WHITE));
		pixelsFor = () => ({ data: new Uint8ClampedArray(px), width: 7, height: 7 });
		const src = fakeSrc(7, 7);
		const out = removeBackground(src);
		expect(out.width).toBe(7);
		expect(out.height).toBe(7);
		// ctxs[0] is the downscale pass, ctxs[1] the full-res output.
		expect(ctxs[0]!.drawImage).toHaveBeenCalledWith(src, 0, 0, 7, 7);
		expect(ctxs[1]!.putImageData).toHaveBeenCalledTimes(1);
		const written = ctxs[1]!.putImageData.mock.calls[0]![0] as ImageDataLike;
		const alpha = (x: number, y: number) => written.data[(y * 7 + x) * 4 + 3]!;
		expect(alpha(0, 0)).toBe(0); // background cut out
		expect(alpha(3, 3)).toBe(255); // block centre kept
		expect(alpha(2, 2)).toBe(150); // block edge softened
		expect(alpha(3, 2)).toBe(150);
	});
});
