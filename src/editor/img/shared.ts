import { putBlob } from "../../persist/blobs";
import { type ImageDoc, uid } from "../../state/schema";
import { t } from "../../strings";
import { toast } from "../../ui/toast";
import { mkToolbarBtn } from "../../ui/toolbar";
import { mobileShell } from "../../ui/util";
import { canvasBlob } from "../imgops";
import type { ImgModeCtx } from "./types";

export function stageMax(): { w: number; h: number } {
	const narrow = mobileShell();
	return {
		w: Math.max(1, Math.min(880, innerWidth - (narrow ? 32 : 240))),
		h: Math.max(1, innerHeight - (narrow ? 150 : 220)),
	};
}

export function fitScale(m: ImgModeCtx): number {
	const s = stageMax();
	return Math.min(2, Math.min(s.w / m.natW, s.h / m.natH));
}

export function mkBar(m: ImgModeCtx): HTMLElement {
	const bar = document.createElement("div");
	bar.className = "draw-tools";
	m.scrim.node.appendChild(bar);
	m.toolsEl = bar;
	return bar;
}

export function mkBtn(
	bar: HTMLElement,
	icon: string,
	label: string,
	onClick: () => void,
): HTMLButtonElement {
	return mkToolbarBtn(bar, icon, label, onClick);
}

export function mkAct(
	bar: HTMLElement,
	label: string,
	save: boolean,
	onClick: () => void,
): HTMLButtonElement {
	const b = document.createElement("button");
	b.type = "button";
	b.className = `dt-act${save ? " dt-save" : ""}`;
	b.textContent = label;
	b.addEventListener("click", onClick);
	bar.appendChild(b);
	return b;
}

export function mkSep(bar: HTMLElement) {
	const s = document.createElement("span");
	s.className = "dt-sep";
	bar.appendChild(s);
}

// Rasterize `out`, store it and patch the element onto the new blob.
// Transform saves drop draw-on strokes (they no longer align).
export async function bakeAndPatch(
	m: ImgModeCtx,
	out: HTMLCanvasElement,
	keepStrokes: boolean,
	asPng = false,
) {
	const c = m.ctx.doc();
	if (!c) {
		m.ctx.exit();
		return;
	}
	const blob = await canvasBlob(out, asPng || m.png);
	if (!blob) {
		m.ctx.exit();
		return;
	}
	const ref = uid();
	try {
		await putBlob(ref, blob);
	} catch {
		toast(t("imageMissing"), "err");
		return;
	}
	const next: ImageDoc = {
		...c,
		blobRef: ref,
		aspect: out.width / out.height,
		natW: out.width,
		natH: out.height,
	};
	if (!keepStrokes) delete next.strokes;
	m.ctx.patch(next);
	m.ctx.exit();
}
