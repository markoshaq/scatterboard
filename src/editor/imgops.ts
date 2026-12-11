import { ctx2d } from "../dom";
import { imageBlob } from "../persist/blobs";
import { must } from "../util";

export interface CropRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

type RasterSrc = ImageBitmap | HTMLCanvasElement;

// createImageBitmap refuses svg in Chrome; an <img> element decodes it.
// The fallback draws into a canvas at the stored natural size (or the
// image's own, 300x150 last resort) and bitmaps that instead.
export async function decodeBitmap(blob: Blob, w = 0, h = 0): Promise<ImageBitmap | null> {
	try {
		return await createImageBitmap(blob);
	} catch {
		// svg and other img-only types land here
	}
	const url = URL.createObjectURL(blob);
	try {
		const img = new Image();
		img.src = url;
		await img.decode();
		const cw = w || img.naturalWidth || 300;
		const ch = h || img.naturalHeight || 150;
		const cv = document.createElement("canvas");
		cv.width = cw;
		cv.height = ch;
		ctx2d(cv).drawImage(img, 0, 0, cw, ch);
		return await createImageBitmap(cv);
	} catch {
		return null;
	} finally {
		URL.revokeObjectURL(url);
	}
}

export async function loadBitmap(ref: string): Promise<ImageBitmap | null> {
	const blob = await imageBlob(ref).catch(() => undefined);
	if (!blob) return null;
	return decodeBitmap(blob);
}

// Rotate CCW in quarter turns + mirror, rasterized at source resolution.
// Mirrors apply in source space before the rotation.
export function oriented(
	src: RasterSrc,
	rotQ: number,
	flipH: boolean,
	flipV: boolean,
): HTMLCanvasElement {
	const w = src.width;
	const h = src.height;
	const swap = rotQ % 2 === 1;
	const cv = document.createElement("canvas");
	cv.width = swap ? h : w;
	cv.height = swap ? w : h;
	const ctx = ctx2d(cv);
	ctx.translate(cv.width / 2, cv.height / 2);
	ctx.rotate((-rotQ * Math.PI) / 2);
	ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
	ctx.drawImage(src, -w / 2, -h / 2);
	return cv;
}

export function cropImage(src: RasterSrc, r: CropRect): HTMLCanvasElement {
	const w = Math.max(1, Math.round(r.w));
	const h = Math.max(1, Math.round(r.h));
	const cv = document.createElement("canvas");
	cv.width = w;
	cv.height = h;
	ctx2d(cv).drawImage(src, r.x, r.y, r.w, r.h, 0, 0, w, h);
	return cv;
}

export function canvasBlob(cv: HTMLCanvasElement, png: boolean): Promise<Blob | null> {
	return new Promise((res) =>
		cv.toBlob(res, png ? "image/png" : "image/jpeg", png ? undefined : 0.92),
	);
}

const BG_MAX_EDGE = 512;
const BG_DIST = 36;
const BG_SOFT_A = 150;

// Background mask over an RGBA pixel buffer (row-major, 4 bytes per
// pixel). `bg` marks pixels flooded inward from every edge through
// low-contrast neighbours; `soft` marks kept pixels touching the cut
// so their alpha can be reduced without a hard halo.
export function backgroundMask(
	px: Uint8ClampedArray,
	w: number,
	h: number,
): { bg: Uint8Array; soft: Uint8Array } {
	// Region growing: a neighbour joins the background when it is close
	// to the pixel it grows from AND close to that region's edge seed
	// colour (bounded drift so gradients flood but runaway blends stop).
	const bg = new Uint8Array(w * h);
	const seedAt = new Int32Array(w * h).fill(-1);
	const queue = new Int32Array(w * h);
	let qt = 0;
	const THR2 = BG_DIST * BG_DIST;
	const dist2 = (a: number, b: number) => {
		const dr = must(px[a]) - must(px[b]);
		const dg = must(px[a + 1]) - must(px[b + 1]);
		const db = must(px[a + 2]) - must(px[b + 2]);
		return dr * dr + dg * dg + db * db;
	};
	const grow = (i: number, seed: number) => {
		if (bg[i]) return;
		bg[i] = 1;
		seedAt[i] = seed;
		queue[qt++] = i;
	};
	for (let x = 0; x < w; x++) {
		grow(x, x);
		grow((h - 1) * w + x, (h - 1) * w + x);
	}
	for (let y = 0; y < h; y++) {
		grow(y * w, y * w);
		grow(y * w + w - 1, y * w + w - 1);
	}
	for (let qh = 0; qh < qt; qh++) {
		const i = must(queue[qh]);
		const x = i % w;
		const y = (i / w) | 0;
		const seed = must(seedAt[i]) * 4;
		const join = (n: number) => {
			if (bg[n]) return;
			const a = n * 4;
			if (must(px[a + 3]) < 16 || (dist2(a, i * 4) <= THR2 && dist2(a, seed) <= THR2 * 4))
				grow(n, must(seedAt[i]));
		};
		if (x > 0) join(i - 1);
		if (x < w - 1) join(i + 1);
		if (y > 0) join(i - w);
		if (y + 1 < h) join(i + w);
	}

	// Kept pixels touching the cut get partial alpha so edges don't halo.
	const soft = new Uint8Array(w * h);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const i = y * w + x;
			if (bg[i]) continue;
			if (
				(x > 0 && bg[i - 1]) ||
				(x < w - 1 && bg[i + 1]) ||
				(y > 0 && bg[i - w]) ||
				(y + 1 < h && bg[i + w])
			) {
				soft[i] = 1;
			}
		}
	}
	return { bg, soft };
}

// Client-side background cutout: downscale to <=512px, flood fill inward from
// every edge pixel through low-contrast neighbours, then knock the
// marked pixels out at full resolution with a 1px edge soften.
export function removeBackground(src: RasterSrc): HTMLCanvasElement {
	const w = src.width;
	const h = src.height;
	const s = Math.min(1, BG_MAX_EDGE / Math.max(w, h));
	const sw = Math.max(1, Math.round(w * s));
	const sh = Math.max(1, Math.round(h * s));
	const small = document.createElement("canvas");
	small.width = sw;
	small.height = sh;
	const sctx = ctx2d(small, { willReadFrequently: true });
	sctx.drawImage(src, 0, 0, sw, sh);
	const px = sctx.getImageData(0, 0, sw, sh).data;
	const { bg, soft } = backgroundMask(px, sw, sh);

	const out = document.createElement("canvas");
	out.width = w;
	out.height = h;
	const octx = ctx2d(out);
	octx.drawImage(src, 0, 0);
	const img = octx.getImageData(0, 0, w, h);
	const d = img.data;
	for (let y = 0; y < h; y++) {
		const sy = Math.min(sh - 1, (y * s) | 0);
		for (let x = 0; x < w; x++) {
			const m = sy * sw + Math.min(sw - 1, (x * s) | 0);
			const a = (y * w + x) * 4 + 3;
			if (bg[m]) d[a] = 0;
			else if (soft[m]) d[a] = Math.min(must(d[a]), BG_SOFT_A);
		}
	}
	octx.putImageData(img, 0, 0);
	return out;
}
