import { DrawPad } from "../../draw/pad";
import type { Stroke } from "../../state/schema";
import { must } from "../../util";
import { fitScale } from "./shared";
import type { ImgModeCtx } from "./types";

// Draw on: the image is the pad background, strokes live in the
// image's natural pixel space (svg viewBox does the scaling).
export function mountDraw(m: ImgModeCtx): () => void {
	const s = fitScale(m);
	const stage = document.createElement("div");
	stage.className = "im-pad";
	stage.style.width = `${m.natW * s}px`;
	stage.style.height = `${m.natH * s}px`;
	const img = document.createElement("img");
	img.src = must(m.url);
	img.draggable = false;
	img.alt = "";
	stage.appendChild(img);
	m.card.appendChild(stage);
	const p = new DrawPad({
		initial: m.ctx.doc()?.strokes ?? [],
		ink: m.ctx.ink,
		onInkToggle: m.ctx.onInkToggle,
		onSave: (strokes: Stroke[]) => {
			const c = m.ctx.doc();
			if (c) m.ctx.patch({ ...c, strokes, natW: m.natW, natH: m.natH });
			m.ctx.exit();
		},
		onCancel: () => m.ctx.exit(),
	});
	m.pad = p;
	p.mount({
		surface: stage,
		svgParent: stage,
		project: (e) => {
			const r = stage.getBoundingClientRect();
			return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
		},
		tol: 7 / s,
		viewBox: `0 0 ${m.natW} ${m.natH}`,
	});
	m.toolsEl = p.tools;
	m.scrim.node.appendChild(p.tools);
	return () => {
		if (m.pad === p) m.pad = null;
		p.destroy();
	};
}
