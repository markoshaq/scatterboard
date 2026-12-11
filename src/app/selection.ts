import type { App } from "../app";
import { normRect, rectsIntersect } from "../canvas/hit";
import { cardAriaLabel } from "../cards/factory";
import type { Element, ID } from "../state/schema";
import { must } from "../util";

export class Selection {
	constructor(private a: App) {}

	marquee: { x1: number; y1: number; x2: number; y2: number } | null = null;

	selectOnly(id: ID) {
		if (this.a.sel.size === 1 && this.a.sel.has(id) && !this.a.filterIds.size) return;
		this.a.filterIds.clear();
		this.a.sel = new Set([id]);
		this.a.requestRender();
	}

	toggleSelect(id: ID) {
		this.a.filterIds.clear();
		if (this.a.sel.has(id)) this.a.sel.delete(id);
		else this.a.sel.add(id);
		this.a.requestRender();
	}

	setSelection(ids: Iterable<ID>) {
		this.a.filterIds.clear();
		this.a.sel = new Set(ids);
		this.a.requestRender();
	}

	clearSelection() {
		if (!this.a.sel.size && !this.a.filterIds.size) return;
		this.a.filterIds.clear();
		this.a.sel.clear();
		this.a.requestRender();
	}

	selectAll() {
		// Column members count as selected too: a select-all delete must
		// reach inside columns or the column delete spills them back out.
		const all = new Set<ID>();
		const walk = (id: ID) => {
			if (all.has(id)) return;
			all.add(id);
			for (const m of this.a.layer.members(id)) walk(m.id);
		};
		for (const e of this.a.layer.elements()) walk(e.id);
		this.setSelection(all);
	}

	marqueeSelect(additive: boolean) {
		if (!this.marquee) return;
		this.a.filterIds.clear();
		const r = normRect(this.marquee.x1, this.marquee.y1, this.marquee.x2, this.marquee.y2);
		const hits = this.a.layer.elements().filter((e) => rectsIntersect(this.a.layer.rectOf(e), r));
		const next = additive ? new Set(this.a.sel) : new Set<ID>();
		for (const e of hits) next.add(e.id);
		this.a.sel = next;
		// setMarquee only repaints the canvas now; selection still wants
		// the full pass for card classes and the rail.
		this.a.requestRender();
	}

	setMarquee(m: { x1: number; y1: number; x2: number; y2: number } | null) {
		this.marquee = m;
		// Marquee is canvas-only state: repaint the scene directly instead
		// of running the full card/overlay pass per pointermove.
		this.a.renderScene();
	}

	selectedEls(): Element[] {
		return [...this.a.sel].map((id) => this.a.doc.elements[id]).filter((e): e is Element => !!e);
	}

	movableCards(): Element[] {
		return this.selectedEls().filter(
			(e) =>
				e.type !== "line" &&
				e.parentId === null &&
				!(e.type === "comment" && e.anchorId !== undefined),
		);
	}

	// Keyboard card nav: dir 0 picks the card nearest the viewport
	// centre (the arrow-key entry when nothing is selected), ±1 walks
	// the cards in reading order from the focused one.
	stepCard(dir: -1 | 0 | 1) {
		const els = this.a.layer
			.elements()
			.filter(
				(e) =>
					e.type !== "line" &&
					e.type !== "annotation" &&
					!(e.type === "comment" && e.anchorId !== undefined),
			)
			.map((e) => ({ e, r: this.a.layer.rectOf(e) }))
			.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
		if (!els.length) return;
		let target: Element;
		if (dir === 0) {
			const vr = this.a.vp.viewRect();
			const cx = vr.x + vr.w / 2;
			const cy = vr.y + vr.h / 2;
			let best = must(els[0]);
			let bd = Infinity;
			for (const c of els) {
				const d = (c.r.x + c.r.w / 2 - cx) ** 2 + (c.r.y + c.r.h / 2 - cy) ** 2;
				if (d < bd) {
					bd = d;
					best = c;
				}
			}
			target = best.e;
		} else {
			const curCard =
				document.activeElement instanceof HTMLElement
					? document.activeElement.closest(".card")
					: null;
			const cur = curCard instanceof HTMLElement ? curCard.dataset.id : undefined;
			const i = els.findIndex((c) => c.e.id === cur);
			// No focused card: step in from the reading-order edge, same
			// as present.step, instead of modulo-wrapping to len-2.
			target = must(
				els[i < 0 ? (dir === 1 ? 0 : els.length - 1) : (i + dir + els.length) % els.length],
			).e;
		}
		const r = this.a.layer.rectOf(target);
		if (!rectsIntersect(r, this.a.vp.viewRect())) this.a.view.centerOn(r);
		this.selectOnly(target.id);
		// Render now so the view mounts before it takes focus.
		this.a.render();
		this.a.layer.view(target.id)?.node.focus({ preventScroll: true });
		// The card's own aria-label names only the type; add its title.
		this.a.announce(`${cardAriaLabel(target)}: ${this.a.panels.snippetFor(target)}`);
	}

	nudge(dx: number, dy: number) {
		// Arrows with no selection enter keyboard card nav instead.
		if (!this.a.sel.size) {
			this.stepCard(0);
			return;
		}
		if (this.a.lockedView()) return;
		this.a.store.dispatch({
			type: "batch",
			actions: this.movableCards()
				.filter((e) => !e.locked)
				.map((e) => ({
					type: "element.patch" as const,
					id: e.id,
					patch: { x: e.x + dx, y: e.y + dy },
				})),
		});
	}
}
