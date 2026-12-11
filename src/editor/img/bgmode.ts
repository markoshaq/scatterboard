import { ctx2d } from "../../dom";
import { t } from "../../strings";
import { ICONS } from "../../ui/icons";
import { must } from "../../util";
import { removeBackground } from "../imgops";
import { bakeAndPatch, fitScale, mkAct, mkBar, mkSep } from "./shared";
import type { ImgModeCtx } from "./types";

// Background: checkerboard preview with a remove-background toggle;
// the cutout is computed once per session and baked on Save.
export function mountBg(m: ImgModeCtx): () => void {
	const s = fitScale(m);
	const wrap = document.createElement("div");
	wrap.className = "im-checker";
	const img = document.createElement("img");
	img.src = must(m.url);
	img.draggable = false;
	img.alt = "";
	img.style.width = `${m.natW * s}px`;
	img.style.height = `${m.natH * s}px`;
	const outCv = document.createElement("canvas");
	outCv.width = m.natW;
	outCv.height = m.natH;
	outCv.style.width = `${m.natW * s}px`;
	outCv.style.height = `${m.natH * s}px`;
	outCv.style.display = "none";
	wrap.append(img, outCv);
	m.card.appendChild(wrap);

	let cutout: HTMLCanvasElement | null = null;
	let on = false;
	const bar = mkBar(m);
	const sw = document.createElement("button");
	sw.type = "button";
	sw.className = "im-switch";
	const box = document.createElement("span");
	box.className = "set-box";
	box.innerHTML = ICONS.check;
	const lab = document.createElement("span");
	lab.textContent = t("imRemoveBg");
	sw.append(box, lab);
	sw.addEventListener("click", () => {
		if (!m.bmp) return;
		if (!cutout) {
			cutout = removeBackground(m.bmp);
			outCv.width = cutout.width;
			outCv.height = cutout.height;
			ctx2d(outCv).drawImage(cutout, 0, 0);
		}
		on = !on;
		box.classList.toggle("on", on);
		sw.setAttribute("aria-pressed", String(on));
		img.style.display = on ? "none" : "";
		outCv.style.display = on ? "" : "none";
	});
	bar.appendChild(sw);
	mkSep(bar);
	mkAct(bar, t("drawCancel"), false, () => m.ctx.exit());
	mkAct(bar, t("drawSave"), true, () => {
		if (!on || !cutout) {
			m.ctx.exit();
			return;
		}
		void bakeAndPatch(m, cutout, true, true);
	});
	return () => {};
}
