export function mkToolbarBtn(
	bar: HTMLElement,
	icon: string,
	label: string,
	onClick: () => void,
): HTMLButtonElement {
	const b = document.createElement("button");
	b.type = "button";
	b.className = "dt-btn";
	b.title = label;
	b.setAttribute("aria-label", label);
	b.innerHTML = icon;
	b.addEventListener("pointerdown", (e) => e.preventDefault());
	b.addEventListener("click", onClick);
	bar.appendChild(b);
	return b;
}
