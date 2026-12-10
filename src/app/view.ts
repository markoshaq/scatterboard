import type { App } from "../app";
import { unionRect } from "../canvas/hit";
import type { Rect } from "../canvas/viewport";
import type { Element } from "../state/schema";
import { t } from "../strings";
import { toast } from "../ui/toast";
import { mobileShell } from "../ui/util";

export class View {
	constructor(private a: App) {}

	private lastIz = 1;

	applyTransform() {
		// Snap the translate to the device-pixel grid: a fractional pan
		// offset puts every 1px border and text stem across two pixels.
		const dpr = devicePixelRatio || 1;
		const sx = Math.round(this.a.vp.x * dpr) / dpr;
		const sy = Math.round(this.a.vp.y * dpr) / dpr;
		this.a.docEl.style.transform = `translate(${sx}px, ${sy}px) scale(${this.a.vp.z})`;
		// Semantic zoom threshold: below ~20% card faces collapse to blocks.
		this.a.docEl.classList.toggle("far", this.a.vp.z < 0.2);
		// --iz restyles every counter-scaled node; only push it when the
		// inverse zoom moved enough to see, so zoom ticks stay cheap.
		const iz = 1 / this.a.vp.z;
		if (Math.abs(iz - this.lastIz) / this.lastIz > 0.08) {
			this.lastIz = iz;
			this.a.docEl.style.setProperty("--iz", String(iz));
		}
		this.a.topbar.setZoom(this.a.vp.z);
	}

	fitInsets() {
		// Usable box inside the chrome: on desktop, 76px rail + 16 gap on
		// the left, 44px topbar + 14 gap up top, zoom HUD reserved at the
		// bottom; on phones the bar plus the floating trash/well own the
		// bottom edge, so the inset measures the buttons' top rather than
		// trusting a constant (they ride 80px above the screen bottom).
		if (mobileShell()) {
			const top = document.querySelector(".rail-trash")?.getBoundingClientRect().top;
			return { l: 12, t: 52, r: 12, b: top ? innerHeight - top + 8 : 84 };
		}
		return { l: 92, t: 58, r: 24, b: 64 };
	}

	fitView() {
		const r = unionRect(this.a.layer.elements().map((e) => this.a.layer.rectOf(e)));
		this.a.vp.fit(r, this.fitInsets());
	}

	// Z with a selection frames the picked cards instead of the board.
	fitSelection() {
		const rects = [...this.a.sel]
			.map((id) => this.a.doc.elements[id])
			.filter((e): e is Element => !!e)
			.map((e) => this.a.layer.rectOf(e));
		this.a.vp.fit(unionRect(rects), this.fitInsets());
	}

	viewCenter() {
		return this.a.vp.toBoard(this.a.vp.vw / 2, this.a.vp.vh / 2);
	}

	// Centre the viewport on a board-space rect. snapTo also cancels a
	// running zoom tween; direct x/y writes would be overwritten each
	// frame until it settles.
	centerOn(r: Rect) {
		const vp = this.a.vp;
		vp.snapTo({
			x: vp.vw / 2 - (r.x + r.w / 2) * vp.z,
			y: vp.vh / 2 - (r.y + r.h / 2) * vp.z,
			z: vp.z,
		});
	}

	toggleGrid() {
		if (this.a.lockedView()) return;
		const board = this.a.board();
		if (!board) return;
		this.a.store.dispatch({ type: "board.patch", id: board.id, patch: { grid: !board.grid } });
		toast(board.grid ? t("gridOn") : t("gridOff"));
	}
}
