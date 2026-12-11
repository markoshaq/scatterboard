import { imageBlob } from "../persist/blobs";
import type { Element, ImageDoc } from "../state/schema";
import { imageDoc } from "../state/schema";
import { t } from "../strings";
import { must } from "../util";
import type { EditorHandle } from "./doceditor";
import { mountBg } from "./img/bgmode";
import { mountDraw } from "./img/drawmode";
import { mountEdit } from "./img/editmode";
import type { ImgEditorCtx, ImgModeCtx } from "./img/types";
import type { ImgMode } from "./imgmode";
import { decodeBitmap } from "./imgops";
import { openScrim } from "./shell";

export interface ImgEditorHandle extends EditorHandle {
	setMode(m: ImgMode): void;
}

// One image-editor overlay for the three rail modes: Draw on (annotate
// in natural pixel space), Edit (crop/rotate/flip baked on save) and
// Background (client-side cutout on a transparency checkerboard).
export function openImageEditor(el: Element, mode: ImgMode, ctx: ImgEditorCtx): ImgEditorHandle {
	const scrim = openScrim("ed-imwrap");
	const chips = document.createElement("div");
	chips.className = "im-chips";
	chips.setAttribute("role", "tablist");
	const chipBtns = new Map<ImgMode, HTMLButtonElement>();
	for (const [m, label] of [
		["draw", t("imModeDraw")],
		["edit", t("imModeEdit")],
		["bg", t("imModeBg")],
	] as [ImgMode, string][]) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "im-chip";
		b.setAttribute("role", "tab");
		b.textContent = label;
		b.addEventListener("click", () => {
			if (m === cur) return;
			ctx.nav(m);
		});
		chipBtns.set(m, b);
		chips.appendChild(b);
	}
	const card = document.createElement("div");
	card.className = "im-stage-card";
	const loading = document.createElement("div");
	loading.className = "im-loading";
	loading.textContent = t("imLoading");
	card.appendChild(loading);
	scrim.node.append(chips, card);

	let cur = mode;
	let closed = false;
	let unmount: (() => void) | null = null;
	const mctx: ImgModeCtx = {
		el,
		mode,
		ctx,
		bmp: null,
		url: null,
		png: true,
		natW: 0,
		natH: 0,
		card,
		scrim,
		toolsEl: null,
		pad: null,
	};

	// A missing/corrupt blob dead-ends every mode: kill the chips and
	// offer Cancel so the user is not stranded on Esc/Back alone.
	function missing() {
		loading.textContent = t("imageMissing");
		for (const b of chipBtns.values()) b.disabled = true;
		const cancel = document.createElement("button");
		cancel.type = "button";
		cancel.className = "im-chip";
		cancel.textContent = t("drawCancel");
		cancel.addEventListener("click", () => ctx.exit());
		chips.appendChild(cancel);
	}

	// The blob loads once; every mode mounts from the same bitmap.
	const c0 = imageDoc(el);
	if (c0) {
		void (async () => {
			const blob = await imageBlob(c0.blobRef).catch(() => undefined);
			if (!blob) {
				missing();
				return;
			}
			mctx.png = blob.type !== "image/jpeg";
			mctx.bmp = await decodeBitmap(blob, c0.natW ?? 0, c0.natH ?? 0);
			if (!mctx.bmp) {
				missing();
				return;
			}
			mctx.url = URL.createObjectURL(blob);
			mctx.natW = c0.natW ?? must(mctx.bmp).width;
			mctx.natH = c0.natH ?? must(mctx.bmp).height;
			if (closed) {
				URL.revokeObjectURL(mctx.url);
				mctx.url = null;
				must(mctx.bmp).close();
				mctx.bmp = null;
				return;
			}
			loading.remove();
			mount();
		})();
	} else {
		// A malformed element (type image, no image content) would
		// otherwise sit on the loading label with live chips forever.
		missing();
	}

	function mount() {
		unmount?.();
		unmount = null;
		mctx.toolsEl?.remove();
		mctx.toolsEl = null;
		card.textContent = "";
		for (const [m, b] of chipBtns) {
			b.classList.toggle("on", m === cur);
			b.setAttribute("aria-selected", String(m === cur));
		}
		if (!mctx.bmp || !mctx.url) return;
		if (cur === "draw") unmount = mountDraw(mctx);
		else if (cur === "edit") unmount = mountEdit(mctx);
		else unmount = mountBg(mctx);
	}

	// Draw-on strokes live in the pad until Save; mode chips commit
	// them so switching modes does not drop them.
	function commitDraw() {
		const c = ctx.doc();
		if (!mctx.pad || !c) return;
		const strokes = mctx.pad.peek();
		const next: ImageDoc = { ...c, natW: mctx.natW, natH: mctx.natH };
		if (strokes.length) next.strokes = strokes;
		else delete next.strokes;
		ctx.patch(next);
	}

	// DrawPad owns keys in draw mode; edit/bg Esc exits like Cancel. A
	// null pad (failed or pending blob load) means Esc exits here.
	const onKey = (e: KeyboardEvent) => {
		if (e.key !== "Escape" || (cur === "draw" && mctx.pad)) return;
		if (document.querySelector(".tool-pop")) return;
		e.preventDefault();
		e.stopPropagation();
		ctx.exit();
	};
	window.addEventListener("keydown", onKey, true);
	for (const [m, b] of chipBtns) {
		b.classList.toggle("on", m === cur);
		b.setAttribute("aria-selected", String(m === cur));
	}

	return {
		setMode(m: ImgMode) {
			if (m === cur) return;
			// Route-driven swaps (applyRoute on hashchange) must commit draw
			// strokes too, not just the chip clicks that used to own it.
			if (cur === "draw") commitDraw();
			cur = m;
			mount();
		},
		close() {
			closed = true;
			window.removeEventListener("keydown", onKey, true);
			unmount?.();
			mctx.toolsEl?.remove();
			if (mctx.url) URL.revokeObjectURL(mctx.url);
			mctx.bmp?.close();
			scrim.close();
		},
	};
}
