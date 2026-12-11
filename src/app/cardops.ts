import type { App } from "../app";
import { unionRect } from "../canvas/hit";
import type { Action } from "../state/actions";
import {
	createLine,
	type Element,
	type LineRoute,
	type LineWeight,
	lineDoc,
	nextMarker,
	nextZ,
	swatchDoc,
} from "../state/schema";
import { t } from "../strings";
import type { MenuItem } from "../ui/toolpopups";
import { must } from "../util";

// Operations the rail tools and context menu dispatch onto: selection
// layout (lock, z-order, align, distribute, connect), line styling
// (markers, dash, weight, route), and per-element toggles (swatch
// value, link/embed preview).
export class CardOps {
	constructor(private a: App) {}

	toggleLock(locked: boolean) {
		const actions: Action[] = this.a.selection.selectedEls().map((e) => ({
			type: "element.patch",
			id: e.id,
			patch: { locked },
		}));
		if (actions.length) this.a.store.dispatch({ type: "batch", actions });
	}

	zOrder(dir: "front" | "back") {
		if (this.a.lockedView()) return;
		const els = [...this.a.selection.selectedEls()].sort((a, b) => a.z - b.z);
		if (!els.length) return;
		let actions: Action[];
		if (dir === "front") {
			actions = els.map((e) => ({
				type: "element.patch" as const,
				id: e.id,
				patch: { z: nextZ(this.a.doc) },
			}));
		} else {
			const min = Math.min(...this.a.layer.elements().map((e) => e.z));
			actions = els.map((e, i) => ({
				type: "element.patch" as const,
				id: e.id,
				patch: { z: min - els.length + i },
			}));
		}
		this.a.store.dispatch({ type: "batch", actions });
	}

	alignSel(mode: "left" | "center-h" | "right" | "top" | "middle-v" | "bottom") {
		const els = this.a.selection.movableCards().filter((e) => !e.locked);
		if (els.length < 2) return;
		const rects = new Map(els.map((e) => [e.id, this.a.layer.rectOf(e)]));
		const u = must(unionRect([...rects.values()]));
		const actions: Action[] = els.map((e) => {
			const r = must(rects.get(e.id));
			const patch =
				mode === "left"
					? { x: Math.round(u.x) }
					: mode === "center-h"
						? { x: Math.round(u.x + (u.w - r.w) / 2) }
						: mode === "right"
							? { x: Math.round(u.x + u.w - r.w) }
							: mode === "top"
								? { y: Math.round(u.y) }
								: mode === "middle-v"
									? { y: Math.round(u.y + (u.h - r.h) / 2) }
									: { y: Math.round(u.y + u.h - r.h) };
			return { type: "element.patch" as const, id: e.id, patch };
		});
		this.a.store.dispatch({ type: "batch", actions });
	}

	distributeSel(axis: "h" | "v") {
		const els = this.a.selection.movableCards().filter((e) => !e.locked);
		if (els.length < 3) return;
		const rects = new Map(els.map((e) => [e.id, this.a.layer.rectOf(e)]));
		const sorted = [...els].sort((a, b) => {
			const ra = must(rects.get(a.id));
			const rb = must(rects.get(b.id));
			return axis === "h" ? ra.x - rb.x : ra.y - rb.y;
		});
		const u = must(unionRect([...rects.values()]));
		const span = axis === "h" ? u.w : u.h;
		const total = sorted.reduce(
			(n, e) => n + (axis === "h" ? must(rects.get(e.id)).w : must(rects.get(e.id)).h),
			0,
		);
		const gap = (span - total) / (sorted.length - 1);
		let pos = axis === "h" ? u.x : u.y;
		const actions: Action[] = [];
		for (const e of sorted) {
			const r = must(rects.get(e.id));
			actions.push({
				type: "element.patch",
				id: e.id,
				patch: axis === "h" ? { x: Math.round(pos) } : { y: Math.round(pos) },
			});
			pos += (axis === "h" ? r.w : r.h) + gap;
		}
		this.a.store.dispatch({ type: "batch", actions });
	}

	connectSel() {
		const els = this.a.selection.movableCards();
		if (els.length < 2 || !this.a.boardId) return;
		const sorted = [...els].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
		const actions: Action[] = [];
		for (let i = 0; i + 1 < sorted.length; i++) {
			const a = must(sorted[i]);
			const b = must(sorted[i + 1]);
			const ra = this.a.layer.rectOf(a);
			const rb = this.a.layer.rectOf(b);
			const line = createLine(
				this.a.doc,
				this.a.boardId,
				{ el: a.id, x: ra.x + ra.w / 2, y: ra.y + ra.h / 2 },
				{ el: b.id, x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 },
			);
			actions.push({ type: "element.create", el: line });
		}
		this.a.store.dispatch({ type: "batch", actions });
	}

	cycleMarker(el: Element, which: "from" | "to") {
		const c = lineDoc(el);
		if (!c) return;
		const cur = which === "from" ? c.fromMarker : c.toMarker;
		const next = nextMarker(cur);
		this.a.store.dispatch({
			type: "element.patch",
			id: el.id,
			patch: {
				content: { line: which === "from" ? { ...c, fromMarker: next } : { ...c, toMarker: next } },
			},
		});
	}

	toggleDashed(el: Element) {
		const c = lineDoc(el);
		if (!c) return;
		this.a.store.dispatch({
			type: "element.patch",
			id: el.id,
			patch: { content: { line: { ...c, dashed: !c.dashed } } },
		});
	}

	weightItems(el: Element): MenuItem[] {
		const c = lineDoc(el);
		const set = (weight: LineWeight) => {
			if (this.a.lockedView()) return;
			const e = this.a.doc.elements[el.id];
			const cur = e ? lineDoc(e) : null;
			if (!cur) return;
			this.a.store.dispatch({
				type: "element.patch",
				id: el.id,
				patch: { content: { line: { ...cur, weight } } },
			});
		};
		const opts: [LineWeight, string][] = [
			["thin", t("weightThin")],
			["medium", t("weightMedium")],
			["thick", t("weightThick")],
		];
		return opts.map(([w, label]) => ({ label, checked: c?.weight === w, onPick: () => set(w) }));
	}

	routeItems(el: Element): MenuItem[] {
		const c = lineDoc(el);
		const set = (route: LineRoute) => {
			if (this.a.lockedView()) return;
			const e = this.a.doc.elements[el.id];
			const cur = e ? lineDoc(e) : null;
			if (!cur) return;
			this.a.store.dispatch({
				type: "element.patch",
				id: el.id,
				patch: { content: { line: { ...cur, route } } },
			});
		};
		const opts: [LineRoute, string][] = [
			["straight", t("routeStraight")],
			["elbow", t("routeElbow")],
		];
		return opts.map(([r, label]) => ({
			label,
			checked: (c?.route ?? "straight") === r,
			onPick: () => set(r),
		}));
	}

	toggleShowValue(el: Element) {
		const c = swatchDoc(el);
		if (!c) return;
		this.a.store.dispatch({
			type: "element.patch",
			id: el.id,
			patch: { content: { swatch: { ...c, showValue: !c.showValue } } },
		});
	}

	togglePreview(el: Element) {
		const c = el.content;
		if ("link" in c) {
			this.a.store.dispatch({
				type: "element.patch",
				id: el.id,
				patch: { content: { link: { ...c.link, showPreview: !c.link.showPreview } } },
			});
		} else if ("embed" in c) {
			this.a.store.dispatch({
				type: "element.patch",
				id: el.id,
				patch: { content: { embed: { ...c.embed, showPreview: !c.embed.showPreview } } },
			});
		}
	}
}
