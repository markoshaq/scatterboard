import type { ID, Label, PresentOpts } from "../state/schema";
import { t } from "../strings";
import { must } from "../util";
import { ICONS } from "./icons";
import { closeToolPopup, haspopup, openToolPopup, type ToolPopup } from "./popup";
import { type BlockStyle, HIGHLIGHTS, TEXT_COLORS } from "./richtext";
import { kbd } from "./shortcutpanel";

export const CARD_COLORS = [
	"#fdebee",
	"#fdf2e0",
	"#fef6d0",
	"#e9f5ec",
	"#e8f0fe",
	"#f3eafd",
	"#dff1ef",
	"#efefe9",
	"#f9dede",
	"#fbe0c8",
	"#e9f5c9",
	"#d8efef",
	"#dde4f7",
	"#efd9f2",
	"#ece4d4",
	"#e6e9f0",
];

export const LABEL_COLORS = [
	"#d6508f",
	"#e8734a",
	"#d9a62e",
	"#5f9e5f",
	"#3d84e0",
	"#8a5fd6",
	"#38a3a5",
	"#8d8d7a",
	"#d64545",
	"#d9c53d",
	"#7fb648",
	"#4fb3c9",
	"#6a7fd6",
	"#c75fa8",
	"#a07850",
	"#707a8c",
];

const EMOJI_GROUPS: { name: string; items: { e: string; k: string }[] }[] = [
	{
		name: "Reactions",
		items: [
			{ e: "👍", k: "thumbs up yes like approve" },
			{ e: "👎", k: "thumbs down no dislike" },
			{ e: "❤️", k: "heart love" },
			{ e: "🎉", k: "party celebrate congrats tada" },
			{ e: "🔥", k: "fire hot lit" },
			{ e: "👀", k: "eyes look see watch" },
			{ e: "✅", k: "check done tick" },
			{ e: "⭐", k: "star favorite" },
			{ e: "💡", k: "idea bulb light" },
			{ e: "🙌", k: "hands raised praise hooray" },
			{ e: "👏", k: "clap applause" },
			{ e: "💯", k: "hundred perfect score" },
		],
	},
	{
		name: "Faces",
		items: [
			{ e: "😄", k: "smile happy grin" },
			{ e: "😂", k: "laugh joy funny" },
			{ e: "😊", k: "smile blush pleased" },
			{ e: "😍", k: "love heart eyes" },
			{ e: "🤔", k: "think hmm question" },
			{ e: "😮", k: "wow surprised mouth" },
			{ e: "😢", k: "sad cry tear" },
			{ e: "😅", k: "sweat nervous laugh" },
			{ e: "🙃", k: "upside down silly" },
			{ e: "😴", k: "sleep tired zzz" },
			{ e: "🤯", k: "mind blown explode" },
			{ e: "😎", k: "cool sunglasses" },
		],
	},
	{
		name: "Things",
		items: [
			{ e: "🚀", k: "rocket launch ship" },
			{ e: "🎯", k: "target goal dart" },
			{ e: "📌", k: "pin pushpin" },
			{ e: "📎", k: "paperclip attach" },
			{ e: "⏰", k: "alarm clock time deadline" },
			{ e: "🐛", k: "bug issue" },
			{ e: "🧪", k: "test experiment beaker" },
			{ e: "🎨", k: "art palette design" },
			{ e: "🗺️", k: "map world" },
			{ e: "🏆", k: "trophy win award" },
			{ e: "⚠️", k: "warning alert" },
			{ e: "❓", k: "question help" },
		],
	},
	{
		name: "Nature",
		items: [
			{ e: "🌱", k: "plant seed grow sprout" },
			{ e: "🌲", k: "tree evergreen forest" },
			{ e: "🌵", k: "cactus desert" },
			{ e: "🌊", k: "wave ocean water" },
			{ e: "☀️", k: "sun sunny day" },
			{ e: "🌙", k: "moon night" },
			{ e: "⛰️", k: "mountain peak" },
			{ e: "🐈", k: "cat" },
			{ e: "🐕", k: "dog" },
			{ e: "🦊", k: "fox" },
			{ e: "🍄", k: "mushroom" },
			{ e: "🌸", k: "flower blossom cherry" },
		],
	},
];

// Emojis that accept a Fitzpatrick skin-tone modifier.
const TONEABLE = new Set(["👍", "👎", "🙌", "👏"]);
const TONES = ["", "🏻", "🏼", "🏽", "🏾", "🏿"];

function baseEmoji(e: string): string {
	for (const m of TONES.slice(1)) {
		if (e.endsWith(m)) return e.slice(0, -m.length);
	}
	return e;
}

export function openColorPopup(
	anchor: HTMLElement | DOMRect,
	onPick: (color: string | undefined) => void,
): ToolPopup {
	haspopup(anchor, "listbox");
	const node = document.createElement("div");
	node.className = "cp-body cp-picker";
	const grid = document.createElement("div");
	grid.className = "cp-grid";
	grid.setAttribute("role", "listbox");
	grid.setAttribute("aria-label", t("toolColor"));
	for (const c of CARD_COLORS) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "cp-swatch";
		b.style.background = c;
		b.title = c;
		b.setAttribute("aria-label", c);
		b.setAttribute("role", "option");
		b.setAttribute("aria-selected", "false");
		b.addEventListener("click", () => onPick(c));
		grid.appendChild(b);
	}
	node.appendChild(grid);
	// Native-picker escape hatch as its own row: inside the grid it
	// would leave a lone cell ragged against the 8-column layout.
	const custom = document.createElement("label");
	custom.className = "cp-customrow";
	custom.title = t("colorCustom");
	const chip = document.createElement("span");
	chip.className = "cp-customchip";
	const well = document.createElement("input");
	well.type = "color";
	well.name = "custom-color";
	well.value = "#fdf2e0";
	well.addEventListener("input", () => onPick(well.value));
	custom.append(chip, document.createTextNode(t("colorCustom")), well);
	const def = document.createElement("button");
	def.type = "button";
	def.className = "pop-row";
	def.textContent = t("colorDefault");
	def.addEventListener("click", () => onPick(undefined));
	node.append(custom, def);
	return openToolPopup(anchor, node);
}

export function parseHexColor(s: string): string | undefined {
	const v = s.trim().replace(/^#/, "");
	const full = /^[0-9a-fA-F]{6}$/.test(v)
		? v
		: /^[0-9a-fA-F]{3}$/.test(v)
			? [...v].map((c) => c + c).join("")
			: null;
	return full ? `#${full.toLowerCase()}` : undefined;
}

function hexToChannels(hex: string): [number, number, number] {
	const n = Number.parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// r,g,b are 0..255; returns h in 0..360, s and v in 0..1.
function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max(rn, gn, bn);
	const min = Math.min(rn, gn, bn);
	const d = max - min;
	const s = max === 0 ? 0 : d / max;
	let h = 0;
	if (d !== 0) {
		if (max === rn) h = 60 * (((gn - bn) / d) % 6);
		else if (max === gn) h = 60 * ((bn - rn) / d + 2);
		else h = 60 * ((rn - gn) / d + 4);
	}
	return [((h % 360) + 360) % 360, s, max];
}

function hexToHsv(hex: string): [number, number, number] {
	const [r, g, b] = hexToChannels(hex);
	return rgbToHsv(r, g, b);
}

function hsvToHex(h: number, s: number, v: number): string {
	h = ((h % 360) + 360) % 360;
	const c = v * s;
	const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
	const m = v - c;
	let r = 0;
	let g = 0;
	let b = 0;
	if (h < 60) [r, g, b] = [c, x, 0];
	else if (h < 120) [r, g, b] = [x, c, 0];
	else if (h < 180) [r, g, b] = [0, c, x];
	else if (h < 240) [r, g, b] = [0, x, c];
	else if (h < 300) [r, g, b] = [x, 0, c];
	else [r, g, b] = [c, 0, x];
	const to = (n: number) =>
		Math.round((n + m) * 255)
			.toString(16)
			.padStart(2, "0");
	return `#${to(r)}${to(g)}${to(b)}`;
}

// Pointer drag on a track: fractions clamped to 0..1, move updates
// live and the optional end callback fires once on release.
function dragTrack(el: HTMLElement, onMove: (fx: number, fy: number) => void, onEnd?: () => void) {
	const apply = (e: PointerEvent) => {
		const r = el.getBoundingClientRect();
		onMove(
			Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
			Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
		);
	};
	el.addEventListener("pointerdown", (e) => {
		if (e.button !== 0) return;
		e.preventDefault();
		el.setPointerCapture(e.pointerId);
		apply(e);
		const move = (ev: PointerEvent) => {
			if (ev.pointerId === e.pointerId) apply(ev);
		};
		const up = (ev: PointerEvent) => {
			if (ev.pointerId !== e.pointerId) return;
			el.removeEventListener("pointermove", move);
			el.removeEventListener("pointerup", up);
			el.removeEventListener("pointercancel", up);
			onEnd?.();
		};
		el.addEventListener("pointermove", move);
		el.addEventListener("pointerup", up);
		el.addEventListener("pointercancel", up);
	});
}

export interface ColorPickerOpts {
	// Preset swatches shown first; the fields below cover anything else.
	colors: string[];
	current?: string | undefined;
	// Adds a "Default" row that reports undefined (clears the colour).
	allowClear?: boolean;
	onPick(color: string | undefined): void;
}

// Saturation/value square + hue slider + synced R/G/B and #RRGGBB
// fields + preset swatches. Drags and field edits preview live; the
// pick only commits on release, swatch click or field change, so each
// gesture lands as one undo step.
export function buildColorPicker(opts: ColorPickerOpts): HTMLElement {
	const node = document.createElement("div");
	node.className = "cp-body cp-picker";

	let hsv = rgbToHsv(255, 255, 255);
	const liveHex = () => hsvToHex(hsv[0], hsv[1], hsv[2]);
	const emit = () => opts.onPick(liveHex());

	const grid = document.createElement("div");
	grid.className = "cp-grid";
	const swatches: HTMLButtonElement[] = [];
	for (const c of opts.colors) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "cp-swatch";
		b.style.background = c;
		b.dataset.color = c;
		b.title = c;
		b.setAttribute("aria-label", c);
		b.addEventListener("click", () => commitHex(c));
		grid.appendChild(b);
		swatches.push(b);
	}
	node.appendChild(grid);

	const sv = document.createElement("div");
	sv.className = "cp-sv";
	sv.tabIndex = 0;
	sv.setAttribute("role", "slider");
	sv.setAttribute("aria-label", t("pickerField"));
	const svDot = document.createElement("span");
	svDot.className = "cp-sv-dot";
	sv.appendChild(svDot);
	node.appendChild(sv);

	const hue = document.createElement("div");
	hue.className = "cp-hue";
	hue.tabIndex = 0;
	hue.setAttribute("role", "slider");
	hue.setAttribute("aria-label", t("pickerHue"));
	const hueDot = document.createElement("span");
	hueDot.className = "cp-hue-dot";
	hue.appendChild(hueDot);
	node.appendChild(hue);

	const fields = document.createElement("div");
	fields.className = "cp-fields";
	const prev = document.createElement("span");
	prev.className = "cp-prev";
	fields.appendChild(prev);
	const nums: HTMLInputElement[] = [];
	const hexIn = document.createElement("input");

	// Full visual sync from hsv; skip flags keep the field being typed
	// in from being rewritten under the caret.
	function render(skip?: { hex?: boolean; num?: HTMLInputElement }) {
		const hex = liveHex();
		const [h, s, v] = hsv;
		sv.style.background = `linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, rgba(255,255,255,0)), hsl(${h}, 100%, 50%)`;
		svDot.style.left = `${s * 100}%`;
		svDot.style.top = `${(1 - v) * 100}%`;
		svDot.style.background = hex;
		sv.setAttribute("aria-valuenow", String(Math.round(v * 100)));
		sv.setAttribute("aria-valuetext", hex);
		hueDot.style.left = `${(h / 360) * 100}%`;
		hueDot.style.background = `hsl(${h}, 100%, 50%)`;
		hue.setAttribute("aria-valuenow", String(Math.round(h)));
		hue.setAttribute("aria-valuetext", hex);
		prev.style.background = hex;
		const [r, g, b] = hexToChannels(hex);
		for (const [i, n] of nums.entries()) {
			if (n !== skip?.num) n.value = String([r, g, b][i]);
		}
		if (!skip?.hex) hexIn.value = hex.toUpperCase();
		for (const sw of swatches) {
			sw.classList.toggle("cp-on", sw.dataset.color?.toLowerCase() === hex);
		}
	}
	const applyHex = (hex: string, skip?: { hex?: boolean; num?: HTMLInputElement }) => {
		hsv = hexToHsv(hex);
		render(skip);
	};
	const commitHex = (hex: string) => {
		applyHex(hex);
		opts.onPick(hex);
	};

	dragTrack(
		sv,
		(fx, fy) => {
			hsv = [hsv[0], fx, 1 - fy];
			render();
		},
		emit,
	);
	dragTrack(
		hue,
		(fx) => {
			hsv = [fx * 360, hsv[1], hsv[2]];
			render();
		},
		emit,
	);

	// Arrow keys nudge saturation/value or hue; each press emits, and
	// the consumer's colour burst folds a held key into one undo step.
	sv.addEventListener("keydown", (e) => {
		const step = e.shiftKey ? 0.1 : 0.02;
		const [h, s, v] = hsv;
		let ns = s;
		let nv = v;
		if (e.key === "ArrowLeft") ns = s - step;
		else if (e.key === "ArrowRight") ns = s + step;
		else if (e.key === "ArrowUp") nv = v + step;
		else if (e.key === "ArrowDown") nv = v - step;
		else return;
		e.preventDefault();
		hsv = [h, Math.min(1, Math.max(0, ns)), Math.min(1, Math.max(0, nv))];
		render();
		emit();
	});
	hue.addEventListener("keydown", (e) => {
		const step = e.shiftKey ? 10 : 2;
		const [h, s, v] = hsv;
		let nh = h;
		if (e.key === "ArrowLeft") nh = h - step;
		else if (e.key === "ArrowRight") nh = h + step;
		else if (e.key === "Home") nh = 0;
		else if (e.key === "End") nh = 360;
		else return;
		e.preventDefault();
		hsv = [((nh % 360) + 360) % 360, s, v];
		render();
		emit();
	});

	const rgbRow = document.createElement("div");
	rgbRow.className = "cp-rgb";
	for (const [i, label] of (["pickerRed", "pickerGreen", "pickerBlue"] as const).entries()) {
		const wrap = document.createElement("label");
		wrap.className = "cp-ch";
		const tag = document.createElement("span");
		tag.textContent = "RGB".charAt(i);
		const inp = document.createElement("input");
		inp.type = "number";
		inp.min = "0";
		inp.max = "255";
		inp.inputMode = "numeric";
		inp.setAttribute("aria-label", t(label));
		const validChannels = () =>
			nums.every((n) => n.value.trim() !== "" && Number.isFinite(Number(n.value)));
		inp.addEventListener("input", () => {
			if (!validChannels()) return;
			const [r, g, b] = nums.map((n) => Number(n.value)) as [number, number, number];
			hsv = rgbToHsv(r, g, b);
			render({ num: inp });
		});
		inp.addEventListener("change", () => {
			if (!validChannels()) {
				render();
				return;
			}
			const [r, g, b] = nums.map((n) => Number(n.value)) as [number, number, number];
			hsv = rgbToHsv(r, g, b);
			render();
			emit();
		});
		inp.addEventListener("keydown", (e) => {
			if (e.key === "Enter") (e.target as HTMLElement).blur();
		});
		wrap.append(tag, inp);
		rgbRow.appendChild(wrap);
		nums.push(inp);
	}

	const hexWrap = document.createElement("label");
	hexWrap.className = "cp-hexwrap";
	hexIn.type = "text";
	hexIn.className = "cp-hex";
	hexIn.placeholder = "#FFFFFF";
	hexIn.autocomplete = "off";
	hexIn.spellcheck = false;
	hexIn.setAttribute("aria-label", t("pickerHex"));
	hexIn.addEventListener("input", () => {
		const c = parseHexColor(hexIn.value);
		if (c) applyHex(c, { hex: true });
	});
	hexIn.addEventListener("change", () => {
		const c = parseHexColor(hexIn.value);
		if (c) commitHex(c);
		else render();
	});
	hexIn.addEventListener("keydown", (e) => {
		if (e.key === "Enter") (e.target as HTMLElement).blur();
	});
	hexWrap.appendChild(hexIn);
	fields.appendChild(hexWrap);
	node.append(fields, rgbRow);

	if (opts.allowClear) {
		const def = document.createElement("button");
		def.type = "button";
		def.className = "pop-row";
		def.textContent = t("colorDefault");
		def.addEventListener("click", () => opts.onPick(undefined));
		node.appendChild(def);
	}

	applyHex(opts.current ? (parseHexColor(opts.current) ?? "#ffffff") : "#ffffff");
	return node;
}

export function openColorPicker(anchor: HTMLElement | DOMRect, opts: ColorPickerOpts): ToolPopup {
	haspopup(anchor, "dialog");
	return openToolPopup(anchor, buildColorPicker(opts));
}

interface LabelsApi {
	labels(): Label[];
	applied(id: ID): "all" | "some" | "none";
	onToggle(id: ID): void;
	onCreate(name: string): void;
	onDelete(id: ID): void;
	onRecolor(id: ID, color: string): void;
}

export function openLabelsPopup(anchor: HTMLElement | DOMRect, api: LabelsApi): ToolPopup {
	haspopup(anchor, "dialog");
	const node = document.createElement("div");
	node.className = "lp-body";
	const list = document.createElement("div");
	list.className = "lp-list";

	function renderList() {
		list.textContent = "";
		for (const label of api.labels()) {
			const row = document.createElement("label");
			row.className = "lp-row";
			const box = document.createElement("input");
			box.type = "checkbox";
			box.name = "label-toggle";
			const state = api.applied(label.id);
			box.checked = state === "all";
			box.indeterminate = state === "some";
			box.addEventListener("change", () => {
				api.onToggle(label.id);
				renderList();
			});
			const dot = document.createElement("button");
			dot.type = "button";
			dot.className = "lp-dot lp-colorbtn";
			dot.style.background = label.color;
			dot.title = t("recolorLabel");
			dot.setAttribute("aria-label", `${t("recolorLabel")}: ${label.name}`);
			dot.addEventListener("click", (e) => {
				e.preventDefault();
				e.stopPropagation();
				openColorPicker(dot, {
					colors: LABEL_COLORS,
					current: label.color,
					onPick: (c) => {
						if (c) api.onRecolor(label.id, c);
					},
				});
			});
			const name = document.createElement("span");
			name.className = "lp-name";
			name.textContent = label.name;
			const del = document.createElement("button");
			del.type = "button";
			del.className = "lp-del";
			del.innerHTML = ICONS.close;
			del.title = t("deleteLabel");
			del.setAttribute("aria-label", t("deleteLabel"));
			del.addEventListener("click", (e) => {
				e.preventDefault();
				api.onDelete(label.id);
				renderList();
			});
			row.append(box, dot, name, del);
			list.appendChild(row);
		}
		if (!api.labels().length) {
			const empty = document.createElement("div");
			empty.className = "lp-empty";
			empty.textContent = t("noLabels");
			list.appendChild(empty);
		}
	}

	const add = document.createElement("div");
	add.className = "lp-add";
	const input = document.createElement("input");
	input.type = "text";
	input.name = "new-label";
	input.placeholder = t("labelNamePh");
	input.addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Enter" && input.value.trim()) {
			api.onCreate(input.value.trim());
			input.value = "";
			renderList();
		}
	});
	add.appendChild(input);
	node.append(list, add);
	renderList();
	return openToolPopup(anchor, node);
}

export function openReactionsPopup(
	anchor: HTMLElement | DOMRect,
	active: () => Set<string>,
	onToggle: (emoji: string) => void,
): ToolPopup {
	haspopup(anchor, "dialog");
	const node = document.createElement("div");
	node.className = "rp-body";

	const search = document.createElement("input");
	search.type = "text";
	search.name = "reaction-search";
	search.className = "rp-search";
	search.placeholder = t("reactSearchPh");
	const toneRow = document.createElement("div");
	toneRow.className = "rp-tones";
	const list = document.createElement("div");
	list.className = "rp-list";
	node.append(search, toneRow, list);

	let tone = "";

	function render() {
		list.textContent = "";
		const act = active();
		const bases = new Set([...act].map(baseEmoji));
		const q = search.value.trim().toLowerCase();
		for (const g of EMOJI_GROUPS) {
			const items = g.items.filter((it) => !q || it.k.includes(q) || it.e.includes(q));
			if (!items.length) continue;
			const head = document.createElement("div");
			head.className = "rp-group";
			head.textContent = g.name;
			const grid = document.createElement("div");
			grid.className = "rp-grid";
			for (const it of items) {
				const shown = tone && TONEABLE.has(it.e) ? it.e + tone : it.e;
				const b = document.createElement("button");
				b.type = "button";
				b.className = "rp-emoji";
				b.textContent = shown;
				const on = act.has(shown) || bases.has(it.e);
				b.classList.toggle("on", on);
				b.setAttribute("aria-pressed", String(on));
				b.addEventListener("click", () => {
					onToggle(shown);
					render();
				});
				grid.appendChild(b);
			}
			list.append(head, grid);
		}
		if (!list.children.length) {
			const none = document.createElement("div");
			none.className = "rp-group";
			none.textContent = t("iconNone");
			list.appendChild(none);
		}
	}

	toneRow.setAttribute("role", "radiogroup");
	toneRow.setAttribute("aria-label", t("reactTone"));
	TONES.forEach((m) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "rp-tone";
		b.textContent = m ? `👋${m}` : "👋";
		b.title = t("reactTone");
		b.setAttribute("aria-label", t("reactTone"));
		b.setAttribute("role", "radio");
		b.setAttribute("aria-checked", String(m === tone));
		b.classList.toggle("on", m === tone);
		b.addEventListener("click", () => {
			tone = m;
			toneRow.querySelectorAll(".rp-tone").forEach((x) => {
				x.classList.remove("on");
				x.setAttribute("aria-checked", "false");
			});
			b.classList.add("on");
			b.setAttribute("aria-checked", "true");
			render();
		});
		toneRow.appendChild(b);
	});

	search.addEventListener("input", render);
	search.addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Escape") closeToolPopup();
	});
	render();
	const pop = openToolPopup(anchor, node, true);
	if (!(anchor instanceof DOMRect)) search.focus();
	return pop;
}

export interface MenuItem {
	label: string;
	icon?: string;
	checked?: boolean;
	hint?: string;
	// Read-only footer row (card metadata): renders as text, not a button.
	info?: boolean;
	// Section head: renders as .ts-head, not a button.
	head?: boolean;
	onPick(): void;
}

export function openMenuPopup(
	anchor: HTMLElement | DOMRect,
	items: MenuItem[],
	keepSelection = false,
	below = false,
): ToolPopup {
	haspopup(anchor, "menu");
	const node = document.createElement("div");
	node.className = "menu-body";
	node.setAttribute("role", "menu");
	if (keepSelection) node.addEventListener("pointerdown", (e) => e.preventDefault());
	const pop = openToolPopup(anchor, node, below);
	for (const item of items) {
		if (item.head) {
			const h = document.createElement("div");
			h.className = "ts-head";
			h.textContent = item.label;
			node.appendChild(h);
			continue;
		}
		if (item.info) {
			const row = document.createElement("div");
			row.className = "pop-info";
			row.textContent = item.label;
			node.appendChild(row);
			continue;
		}
		const row = document.createElement("button");
		row.type = "button";
		row.className = "pop-row";
		if (item.checked !== undefined) {
			row.setAttribute("role", "menuitemcheckbox");
			row.setAttribute("aria-checked", String(item.checked));
		} else {
			row.setAttribute("role", "menuitem");
		}
		if (item.icon) {
			const ic = document.createElement("span");
			ic.className = "pop-icon";
			ic.innerHTML = item.icon;
			row.appendChild(ic);
		}
		const lab = document.createElement("span");
		lab.className = "pop-label";
		lab.textContent = item.label;
		row.appendChild(lab);
		if (item.hint) {
			const hint = document.createElement("span");
			hint.className = "pop-hint";
			hint.textContent = item.hint;
			row.appendChild(hint);
		}
		if (item.checked) {
			const ck = document.createElement("span");
			ck.className = "pop-check";
			ck.innerHTML = ICONS.check;
			row.appendChild(ck);
		}
		row.addEventListener("click", () => {
			pop.close();
			item.onPick();
		});
		node.appendChild(row);
	}
	return pop;
}

interface TextStyleApi {
	current(): BlockStyle | null;
	onStyle(s: BlockStyle): void;
	onColor(c: string | null): void;
	onHighlight(c: string | null): void;
}

const STYLE_ROWS: [BlockStyle, string][] = [
	["h2", t("styleLarge")],
	["h3", t("styleHeading")],
	["p", t("styleNormal")],
	["small", t("styleSmall")],
	["code", t("styleCode")],
	["callout", t("styleCallout")],
	["quote", t("styleQuote")],
];

function swatchRow(
	colors: (string | null)[],
	onPick: (c: string | null) => void,
	label: string,
): HTMLElement {
	const grid = document.createElement("div");
	grid.className = "ts-swatches";
	grid.setAttribute("role", "listbox");
	grid.setAttribute("aria-label", label);
	for (const c of colors) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "cp-swatch";
		if (c === null) b.classList.add("cp-none");
		else b.style.background = c;
		b.title = c ?? t("colorDefault");
		b.setAttribute("aria-label", c ?? t("colorDefault"));
		b.setAttribute("role", "option");
		b.setAttribute("aria-selected", "false");
		b.addEventListener("click", () => onPick(c));
		grid.appendChild(b);
	}
	return grid;
}

// Edit-rail text style popup: block style rows + colour and highlight rows.
export function openTextStylePopup(anchor: HTMLElement | DOMRect, api: TextStyleApi): ToolPopup {
	haspopup(anchor, "dialog");
	const node = document.createElement("div");
	node.className = "ts-body";
	// Keep the editing surface's selection while swatches/rows are clicked.
	node.addEventListener("pointerdown", (e) => e.preventDefault());
	const pop = openToolPopup(anchor, node);
	const cur = api.current();
	const styleGroup = document.createElement("div");
	styleGroup.setAttribute("role", "radiogroup");
	styleGroup.setAttribute("aria-label", t("toolTextStyle"));
	for (const [style, label] of STYLE_ROWS) {
		const row = document.createElement("button");
		row.type = "button";
		row.className = "pop-row";
		row.setAttribute("role", "radio");
		row.setAttribute("aria-checked", String(cur === style));
		const lab = document.createElement("span");
		lab.className = "pop-label";
		lab.textContent = label;
		row.appendChild(lab);
		if (cur === style) {
			const ck = document.createElement("span");
			ck.className = "pop-check";
			ck.innerHTML = ICONS.check;
			row.appendChild(ck);
		}
		row.addEventListener("click", () => {
			api.onStyle(style);
			pop.close();
		});
		styleGroup.appendChild(row);
	}
	node.appendChild(styleGroup);
	const colorHead = document.createElement("div");
	colorHead.className = "ts-head";
	colorHead.textContent = t("textColor");
	const hlHead = document.createElement("div");
	hlHead.className = "ts-head";
	hlHead.textContent = t("textHighlight");
	node.append(
		colorHead,
		swatchRow(TEXT_COLORS, api.onColor, t("textColor")),
		hlHead,
		swatchRow(HIGHLIGHTS, api.onHighlight, t("textHighlight")),
	);
	return pop;
}

interface CellAlignApi {
	h: string | undefined;
	v: string | undefined;
	onH(h: "left" | "center" | "right"): void;
	onV(v: "top" | "middle" | "bottom"): void;
}

// Table cell alignment: two groups, horizontal then vertical.
export function openCellAlignPopup(anchor: HTMLElement | DOMRect, api: CellAlignApi): ToolPopup {
	haspopup(anchor, "dialog");
	const node = document.createElement("div");
	node.className = "menu-body";
	const pop = openToolPopup(anchor, node);
	const group = (label: string, rows: [string, string, () => void][]) => {
		const grp = document.createElement("div");
		grp.setAttribute("role", "radiogroup");
		grp.setAttribute("aria-label", label);
		const head = document.createElement("div");
		head.className = "ts-head";
		head.setAttribute("role", "presentation");
		head.textContent = label;
		grp.appendChild(head);
		for (const [text, cur, pick] of rows) {
			const row = document.createElement("button");
			row.type = "button";
			row.className = "pop-row";
			row.setAttribute("role", "radio");
			row.setAttribute("aria-checked", String(!!cur));
			const lab = document.createElement("span");
			lab.className = "pop-label";
			lab.textContent = text;
			row.appendChild(lab);
			if (cur) {
				const ck = document.createElement("span");
				ck.className = "pop-check";
				ck.innerHTML = ICONS.check;
				row.appendChild(ck);
			}
			row.addEventListener("click", () => {
				pop.close();
				pick();
			});
			grp.appendChild(row);
		}
		node.appendChild(grp);
	};
	const h = api.h ?? "left";
	const v = api.v ?? "top";
	group(t("alignHGroup"), [
		[t("alignLeft"), h === "left" ? "x" : "", () => api.onH("left")],
		[t("alignCenter"), h === "center" ? "x" : "", () => api.onH("center")],
		[t("alignRight"), h === "right" ? "x" : "", () => api.onH("right")],
	]);
	group(t("alignVGroup"), [
		[t("alignTop"), v === "top" ? "x" : "", () => api.onV("top")],
		[t("alignMiddle"), v === "middle" ? "x" : "", () => api.onV("middle")],
		[t("alignBottom"), v === "bottom" ? "x" : "", () => api.onV("bottom")],
	]);
	return pop;
}

// Single-field hyperlink popup; Enter commits an anchor around the selection.
export function openLinkPopup(
	anchor: HTMLElement | DOMRect,
	onCommit: (url: string) => void,
): ToolPopup {
	haspopup(anchor, "dialog");
	const node = document.createElement("div");
	node.className = "lk-body";
	const input = document.createElement("input");
	input.type = "url";
	input.name = "link-url";
	input.className = "lk-input";
	input.placeholder = t("linkPh");
	node.appendChild(input);
	const pop = openToolPopup(anchor, node);
	input.addEventListener("keydown", (e) => {
		e.stopPropagation();
		if (e.key === "Enter") {
			const v = input.value.trim();
			if (v) onCommit(v);
			pop.close();
		}
	});
	input.focus();
	return pop;
}

// Link info popup: shows the card's URL with a copy row.
export function openLinkInfoPopup(
	anchor: HTMLElement | DOMRect,
	url: string,
	onCopy: () => void,
): ToolPopup {
	haspopup(anchor, "dialog");
	const node = document.createElement("div");
	node.className = "li-body";
	const text = document.createElement("div");
	text.className = "li-url";
	text.textContent = url;
	text.title = url;
	text.setAttribute("aria-label", url);
	const copy = document.createElement("button");
	copy.type = "button";
	copy.className = "pop-row";
	const ic = document.createElement("span");
	ic.className = "pop-icon";
	ic.innerHTML = ICONS.txLink;
	const lab = document.createElement("span");
	lab.className = "pop-label";
	lab.textContent = t("copyUrl");
	copy.append(ic, lab);
	copy.addEventListener("click", () => {
		onCopy();
		pop.close();
	});
	node.append(text, copy);
	const pop = openToolPopup(anchor, node);
	return pop;
}

interface ViewMenuApi {
	presentOpts(): PresentOpts;
	onToggle(key: keyof PresentOpts): void;
	grid(): boolean;
	onToggleGrid(): void;
	minimap(): boolean;
	onToggleMinimap(): void;
	undoArrows(): boolean;
	onToggleUndoArrows(): void;
	guideAlpha(): number;
	onGuideAlpha(v: number): void;
	onPresent(): void;
	onFit(): void;
}

// Topbar View menu: present entry, the per-board dot-grid toggle and
// the presentation toggles. Check rows keep the popup open and flip
// their check in place.
export function openViewMenu(anchor: HTMLElement, api: ViewMenuApi): ToolPopup {
	haspopup(anchor, "menu");
	const node = document.createElement("div");
	node.className = "menu-body";
	node.setAttribute("role", "menu");
	const pop = openToolPopup(anchor, node, true);

	const row = (label: string, icon: string, itemRole = "menuitem") => {
		const r = document.createElement("button");
		r.type = "button";
		r.className = "pop-row";
		r.setAttribute("role", itemRole);
		const ic = document.createElement("span");
		ic.className = "pop-icon";
		ic.innerHTML = icon;
		const lab = document.createElement("span");
		lab.className = "pop-label";
		lab.textContent = label;
		r.append(ic, lab);
		node.appendChild(r);
		return r;
	};
	const toggleRow = (label: string, icon: string, checked: () => boolean, onPick: () => void) => {
		const r = row(label, icon, "menuitemcheckbox");
		const ck = document.createElement("span");
		ck.className = "pop-check";
		ck.innerHTML = ICONS.check;
		const sync = () => {
			const on = checked();
			ck.style.visibility = on ? "visible" : "hidden";
			r.setAttribute("aria-checked", String(on));
		};
		sync();
		r.appendChild(ck);
		r.addEventListener("click", () => {
			onPick();
			sync();
		});
	};
	const head = (label: string) => {
		const h = document.createElement("div");
		h.className = "ts-head";
		h.setAttribute("role", "presentation");
		h.textContent = label;
		node.appendChild(h);
	};

	const present = row(t("viewPresent"), ICONS.play);
	const hint = document.createElement("span");
	hint.className = "pop-hint";
	hint.textContent = kbd("Cmd+Opt+P");
	present.appendChild(hint);
	present.addEventListener("click", () => {
		pop.close();
		api.onPresent();
	});

	const fit = row(t("fitBoard"), ICONS.fit);
	fit.addEventListener("click", () => {
		pop.close();
		api.onFit();
	});

	head(t("setCanvas"));
	toggleRow(t("viewGrid"), ICONS.dots, api.grid, api.onToggleGrid);
	toggleRow(t("viewMinimap"), ICONS.minimap, api.minimap, api.onToggleMinimap);
	toggleRow(t("setUndoArrows"), ICONS.undo, api.undoArrows, api.onToggleUndoArrows);

	// Alignment guides: a segmented row inside the menu, same pattern as
	// settings but compact.
	const guideRow = document.createElement("div");
	guideRow.className = "seg seg-menu";
	guideRow.setAttribute("role", "radiogroup");
	guideRow.setAttribute("aria-label", t("setGuides"));
	const guideOpts: [number, string][] = [
		[1, t("guideFull")],
		[0.5, t("guideFaint")],
		[0, t("guideHidden")],
	];
	const guideBtns = guideOpts.map(([v, label]) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "seg-btn";
		b.setAttribute("role", "radio");
		b.textContent = label;
		b.addEventListener("click", () => {
			api.onGuideAlpha(v);
			syncGuides();
		});
		guideRow.appendChild(b);
		return [b, v] as const;
	});
	const syncGuides = () => {
		const cur = api.guideAlpha();
		for (const [b, v] of guideBtns) {
			const on = v === cur;
			b.classList.toggle("on", on);
			b.setAttribute("aria-checked", String(on));
		}
	};
	syncGuides();
	node.appendChild(guideRow);

	head(t("viewPresenting"));
	toggleRow(
		t("focusSelected"),
		ICONS.selTool,
		() => !!api.presentOpts().focus,
		() => api.onToggle("focus"),
	);
	toggleRow(
		t("hideComments"),
		ICONS.comment,
		() => !!api.presentOpts().comments,
		() => api.onToggle("comments"),
	);
	toggleRow(
		t("preventEditing"),
		ICONS.lock,
		() => !!api.presentOpts().edit,
		() => api.onToggle("edit"),
	);

	return pop;
}

interface MobileMenuApi {
	onFit(): void;
	onView(anchor: HTMLElement): void;
	onExport(anchor: HTMLElement): void;
	onAgent(anchor: HTMLElement): void;
	onSettings(anchor: HTMLElement): void;
	onHelp(anchor: HTMLElement): void;
}

// Phone topbar overflow: the five trailing controls collapse into one
// button whose menu rows forward to the popups they used to open.
export function openMobileMenu(anchor: HTMLElement, api: MobileMenuApi): ToolPopup {
	const items: MenuItem[] = [
		{ label: t("fitBoard"), icon: ICONS.fit, onPick: () => api.onFit() },
		{ label: t("viewMenu"), icon: ICONS.cardView, onPick: () => api.onView(anchor) },
		{ label: t("exportMenu"), icon: ICONS.export, onPick: () => api.onExport(anchor) },
		{ label: t("setAgent"), icon: ICONS.bot, onPick: () => api.onAgent(anchor) },
		{ label: t("settingsTitle"), icon: ICONS.gear, onPick: () => api.onSettings(anchor) },
		{ label: t("helpTitle"), icon: ICONS.help, onPick: () => api.onHelp(anchor) },
	];
	return openMenuPopup(anchor, items, false, true);
}

interface HelpApi {
	onShortcuts(): void;
	onAbout(anchor: HTMLElement): void;
	// Install row appears only while a captured beforeinstallprompt lives.
	canInstall?(): boolean;
	onInstall?(): void;
}

// Topbar help menu: shortcuts, issue reporting and About.
export function openHelpMenu(anchor: HTMLElement, api: HelpApi): ToolPopup {
	const items: MenuItem[] = [
		{ label: t("shortcutsTitle"), hint: "/", icon: ICONS.kbd, onPick: () => api.onShortcuts() },
	];
	if (api.canInstall?.())
		items.push({
			label: t("installApp"),
			icon: ICONS.download,
			onPick: () => must(api.onInstall)(),
		});
	items.push(
		{
			label: t("helpIssue"),
			icon: ICONS.ext,
			onPick: () =>
				window.open("https://github.com/markoshaq/scatterboard/issues", "_blank", "noopener"),
		},
		{ label: t("setAbout"), icon: ICONS.info, onPick: () => api.onAbout(anchor) },
	);
	return openMenuPopup(anchor, items, false, true);
}
