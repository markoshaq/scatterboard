// DOM helpers shared by cards, chrome and app code. getSelection()
// and canvas 2d contexts are nullable in the DOM spec but always
// present in the app's documents; fail loudly rather than assert.

export function sel(): Selection {
	const s = getSelection();
	if (!s) throw new Error("scatterboard: no document selection");
	return s;
}

export function ctx2d(
	canvas: HTMLCanvasElement,
	options?: CanvasRenderingContext2DSettings,
): CanvasRenderingContext2D {
	const ctx = canvas.getContext("2d", options);
	if (!ctx) throw new Error("scatterboard: 2d context unavailable");
	return ctx;
}

// dataset values are strings; Number() matches the old `+ds.x!`
// coercion exactly, including NaN on a missing attribute.
export function numAttr(el: HTMLElement, name: string): number {
	return Number(el.dataset[name]);
}
