import { ctx2d } from "../../dom";
import { t } from "../../strings";
import { ICONS } from "../../ui/icons";
import { must } from "../../util";
import { type CropRect, cropImage, oriented } from "../imgops";
import { bakeAndPatch, mkAct, mkBar, mkBtn, mkSep, stageMax } from "./shared";
import type { ImgModeCtx } from "./types";

// Edit: canvas-backed preview of the oriented image; crop is a rect
// dragged in stage space, applied (with rot/flip) at Save time.
export function mountEdit(m: ImgModeCtx): () => void {
	let rotQ = 0;
	let flipH = false;
	let flipV = false;
	let crop: CropRect | null = null;
	let cropping = false;
	let stage = oriented(must(m.bmp), 0, false, false);

	const wrap = document.createElement("div");
	wrap.className = "im-edit-stage";
	const cv = document.createElement("canvas");
	const cropEl = document.createElement("div");
	cropEl.className = "im-crop";
	cropEl.style.display = "none";
	wrap.append(cv, cropEl);
	m.card.appendChild(wrap);

	function render() {
		const s = stageMax();
		const scale = Math.min(2, Math.min(s.w / stage.width, s.h / stage.height));
		cv.width = stage.width;
		cv.height = stage.height;
		cv.style.width = `${stage.width * scale}px`;
		cv.style.height = `${stage.height * scale}px`;
		ctx2d(cv).drawImage(stage, 0, 0);
		if (crop && crop.w >= 4 && crop.h >= 4) {
			cropEl.style.display = "";
			cropEl.style.left = `${crop.x * scale}px`;
			cropEl.style.top = `${crop.y * scale}px`;
			cropEl.style.width = `${crop.w * scale}px`;
			cropEl.style.height = `${crop.h * scale}px`;
		} else {
			cropEl.style.display = "none";
		}
	}

	function rebuild() {
		stage = oriented(must(m.bmp), rotQ, flipH, flipV);
		crop = null;
		render();
	}

	let dragEnd: (() => void) | null = null;
	wrap.addEventListener("pointerdown", (e) => {
		if (!cropping || e.button !== 0) return;
		e.preventDefault();
		const r = cv.getBoundingClientRect();
		const k = stage.width / Math.max(1, r.width);
		const x0 = Math.max(0, Math.min(stage.width, (e.clientX - r.left) * k));
		const y0 = Math.max(0, Math.min(stage.height, (e.clientY - r.top) * k));
		crop = { x: x0, y: y0, w: 0, h: 0 };
		const pid = e.pointerId;
		const move = (ev: PointerEvent) => {
			if (ev.pointerId !== pid) return;
			const x1 = Math.max(0, Math.min(stage.width, (ev.clientX - r.left) * k));
			const y1 = Math.max(0, Math.min(stage.height, (ev.clientY - r.top) * k));
			crop = {
				x: Math.min(x0, x1),
				y: Math.min(y0, y1),
				w: Math.abs(x1 - x0),
				h: Math.abs(y1 - y0),
			};
			render();
		};
		const up = (ev?: PointerEvent) => {
			if (ev && ev.pointerId !== pid) return;
			dragEnd = null;
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
			if (crop && (crop.w < 4 || crop.h < 4)) crop = null;
			render();
		};
		dragEnd = up;
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
	});

	const bar = mkBar(m);
	const cropBtn = mkBtn(bar, ICONS.crop, t("imCrop"), () => {
		cropping = !cropping;
		wrap.classList.toggle("cropping", cropping);
		cropBtn.classList.toggle("on", cropping);
		cropBtn.setAttribute("aria-pressed", String(cropping));
	});
	mkSep(bar);
	mkBtn(bar, ICONS.rotLeft, t("imRotLeft"), () => {
		rotQ = (rotQ + 1) % 4;
		rebuild();
	});
	// Mirrors apply in source space before the rotation: after an odd
	// quarter-turn a screen-horizontal flip is a source vertical one.
	mkBtn(bar, ICONS.flipH, t("imFlipH"), () => {
		if (rotQ % 2 === 1) flipV = !flipV;
		else flipH = !flipH;
		rebuild();
	});
	mkBtn(bar, ICONS.flipV, t("imFlipV"), () => {
		if (rotQ % 2 === 1) flipH = !flipH;
		else flipV = !flipV;
		rebuild();
	});
	mkSep(bar);
	mkAct(bar, t("drawCancel"), false, () => m.ctx.exit());
	mkAct(bar, t("drawSave"), true, () => {
		// Untouched image: Save exits without a re-encode.
		if (!crop && rotQ === 0 && !flipH && !flipV) {
			m.ctx.exit();
			return;
		}
		const out = crop && crop.w >= 4 && crop.h >= 4 ? cropImage(stage, crop) : stage;
		void bakeAndPatch(m, out, false);
	});

	render();
	// A mode swap mid crop-drag must not leak the window listeners.
	return () => dragEnd?.();
}
