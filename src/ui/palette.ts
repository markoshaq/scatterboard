import type { App } from "../app";
import { COMMANDS, type Command, fuzzyScore } from "../app/commands";
import type { Board, Doc, ID } from "../state/schema";
import { t } from "../strings";
import { mountBoardIcon } from "./boardicons";
import { ICONS } from "./icons";
import {
	closeToolPopup,
	cycleKeys,
	focusBack,
	outro,
	popDismiss,
	pushDismiss,
	sheetGrab,
} from "./popup";
import { type SearchHit, searchDoc } from "./search";
import { kbd } from "./shortcutpanel";
import { mobileShell } from "./util";

// A palette result: anything a row can run, plus how it renders.
interface PalRow {
	icon: string;
	// Custom board icon value ('g:'/'c:'/'e:'/'b:'); wins over icon.
	boardIcon?: string;
	label: string;
	// Crumb path for boards, home board for cards.
	context?: string;
	hint?: string;
	run(): void;
}

interface PalSection {
	head: string;
	rows: PalRow[];
}

// Crumb path of a board's ancestors (root first), guarded against a
// corrupted parent graph the same way the boards panel is.
function crumbPath(doc: Doc, id: ID): string {
	const parts: string[] = [];
	const seen = new Set<ID>();
	let b = doc.boards[id];
	while (b && !seen.has(b.id)) {
		seen.add(b.id);
		parts.unshift(b.title || t("untitled"));
		b = b.parentId ? doc.boards[b.parentId] : undefined;
	}
	parts.pop();
	return parts.join(" / ");
}

function boardRow(app: App, b: Board): PalRow {
	const path = crumbPath(app.doc, b.id);
	return {
		...(b.icon !== undefined ? { boardIcon: b.icon } : {}),
		icon: ICONS.board,
		label: b.title || t("untitled"),
		...(path ? { context: path } : {}),
		run: () => app.routing.openBoard(b.id),
	};
}

// Fuzzy title match over the whole tree, best score first.
export function boardRows(app: App, q: string): PalRow[] {
	const out: { score: number; row: PalRow }[] = [];
	for (const b of Object.values(app.doc.boards)) {
		const score = fuzzyScore(b.title || t("untitled"), q);
		if (score < 0) continue;
		out.push({ score, row: boardRow(app, b) });
	}
	return out
		.sort((a, b) => b.score - a.score)
		.slice(0, 8)
		.map((s) => s.row);
}

// Card hits reuse the search panel's scan; newest first, capped.
function cardRows(app: App, q: string): PalRow[] {
	const hits = searchDoc(app.doc, q)
		.filter((h) => h.elementId)
		.sort((a, b) => b.modifiedAt - a.modifiedAt)
		.slice(0, 8);
	return hits.map((h: SearchHit) => {
		const where = h.unsorted ? t("unsortedTitle") : (h.boardTitle ?? "");
		return {
			icon: h.icon,
			label: h.snippet,
			...(where ? { context: where } : {}),
			run: () => app.panels.jumpToHit({ ...h, query: q }),
		};
	});
}

function commandRow(app: App, c: Command, anchor: HTMLElement): PalRow {
	return {
		icon: c.icon,
		label: t(c.label),
		...(c.hint ? { hint: kbd(c.hint) } : {}),
		run: () => c.run(app, anchor),
	};
}

// Fuzzy match over the registry; mutating commands drop out of a
// locked view so the palette stays navigation-only there.
export function actionRows(app: App, q: string, anchor: HTMLElement): PalRow[] {
	const locked = app.lockedView();
	const out: { score: number; row: PalRow }[] = [];
	for (const c of COMMANDS) {
		if (c.mutating && locked) continue;
		const score = fuzzyScore(`${t(c.label)} ${c.keywords ?? ""}`, q);
		if (score < 0) continue;
		out.push({ score, row: commandRow(app, c, anchor) });
	}
	return out
		.sort((a, b) => b.score - a.score)
		.slice(0, 8)
		.map((s) => s.row);
}

// No query: recently viewed boards, then the registry's top actions.
export function recentRows(app: App): PalRow[] {
	const out: PalRow[] = [];
	for (const id of app.prefs.recentBoards ?? []) {
		const b = app.doc.boards[id];
		if (!b) continue;
		out.push(boardRow(app, b));
		if (out.length >= 8) break;
	}
	return out;
}

// Menu-opening commands need a connected anchor after the palette is
// gone; a fixed invisible stand-in hosts their popups. inert keeps
// focus-back from landing on it.
let anchorEl: HTMLElement | null = null;
function paletteAnchor(): HTMLElement {
	if (!anchorEl?.isConnected) {
		anchorEl = document.createElement("div");
		anchorEl.setAttribute("inert", "");
		anchorEl.className = "pal-anchor";
		document.body.appendChild(anchorEl);
	}
	return anchorEl;
}

export function openPalette(app: App): { close(): void } {
	closeToolPopup();
	const scrim = document.createElement("div");
	scrim.className = "pal-scrim";
	const box = document.createElement("div");
	box.className = mobileShell() ? "pal-box pal-sheet" : "pal-box";
	box.setAttribute("role", "dialog");
	box.setAttribute("aria-modal", "true");
	box.setAttribute("aria-label", t("scPalette"));
	const input = document.createElement("input");
	input.type = "text";
	input.name = "palette-query";
	input.className = "pal-input";
	input.placeholder = t("palettePh");
	input.autocomplete = "off";
	input.spellcheck = false;
	const results = document.createElement("div");
	results.className = "pal-results";
	box.append(input, results);
	scrim.appendChild(box);

	const anchor = paletteAnchor();
	const empty = document.createElement("div");
	empty.className = "pal-empty";
	empty.textContent = t("searchEmpty");

	const render = () => {
		const q = input.value.trim();
		const sections: PalSection[] = [];
		if (q) {
			const boards = boardRows(app, q);
			const cards = cardRows(app, q);
			const actions = actionRows(app, q, anchor);
			if (boards.length) sections.push({ head: t("projectsTitle"), rows: boards });
			if (cards.length) sections.push({ head: t("scGrpCards"), rows: cards });
			if (actions.length) sections.push({ head: t("paletteActions"), rows: actions });
		} else {
			const recents = recentRows(app);
			if (recents.length) sections.push({ head: t("recentHead"), rows: recents });
			const actions = actionRows(app, "", anchor);
			if (actions.length) sections.push({ head: t("paletteActions"), rows: actions });
		}
		results.textContent = "";
		if (!sections.length) {
			results.appendChild(empty);
			return;
		}
		for (const s of sections) {
			const head = document.createElement("div");
			head.className = "pal-group";
			head.textContent = s.head;
			results.appendChild(head);
			for (const r of s.rows) {
				const row = document.createElement("button");
				row.type = "button";
				row.className = "pal-row";
				const ic = document.createElement("span");
				ic.className = "pal-ric";
				if (r.boardIcon !== undefined) mountBoardIcon(ic, r.boardIcon, r.label);
				else ic.innerHTML = r.icon;
				const lab = document.createElement("span");
				lab.className = "pal-rl";
				lab.textContent = r.label;
				row.append(ic, lab);
				if (r.context) {
					const ctx = document.createElement("span");
					ctx.className = "pal-rc";
					ctx.textContent = r.context;
					row.appendChild(ctx);
				}
				if (r.hint) {
					const h = document.createElement("kbd");
					h.className = "pal-rh";
					h.textContent = r.hint;
					row.appendChild(h);
				}
				row.addEventListener("click", () => {
					handle.close();
					r.run();
				});
				results.appendChild(row);
			}
		}
	};

	// Large docs make every keystroke a full scan; the search panel
	// debounces the same way.
	let timer = 0;
	input.addEventListener("input", () => {
		window.clearTimeout(timer);
		timer = window.setTimeout(render, 80);
	});
	input.addEventListener("keydown", (e) => {
		// IME candidate keys belong to the input method: an Enter that
		// confirms a composition must not run a row.
		if (e.isComposing) return;
		// Other keys bubble to the box, where the shared popup navigator
		// walks the rows (ArrowDown escapes the text field, arrows and
		// Tab cycle, Enter activates a focused row natively).
		if (e.key === "Escape") {
			e.preventDefault();
			e.stopPropagation();
			handle.close();
			return;
		}
		if (e.key === "Enter") {
			e.preventDefault();
			e.stopPropagation();
			results.querySelector<HTMLElement>(".pal-row")?.click();
		}
	});
	box.addEventListener("keydown", (e) => cycleKeys(e, box));

	const opener = document.activeElement as HTMLElement | null;
	let closed = false;
	const handle = {
		close() {
			if (closed) return;
			closed = true;
			window.clearTimeout(timer);
			popDismiss(handle);
			focusBack(scrim, opener);
			outro(scrim);
		},
	};
	scrim.addEventListener("pointerdown", (e) => {
		if (e.target === scrim) handle.close();
	});
	box.addEventListener("pointerdown", (e) => e.stopPropagation());
	document.body.appendChild(scrim);
	if (box.classList.contains("pal-sheet")) sheetGrab(box, () => handle.close());
	pushDismiss(handle);
	render();
	input.focus();
	return handle;
}

// Cmd+K toggles: a second press while the palette holds focus must
// close it, not stack a second modal.
let openHandle: { close(): void } | null = null;

export function togglePalette(app: App): void {
	if (openHandle) {
		openHandle.close();
		return;
	}
	const handle = openPalette(app);
	openHandle = handle;
	const innerClose = handle.close;
	handle.close = () => {
		if (openHandle === handle) openHandle = null;
		innerClose();
	};
}
