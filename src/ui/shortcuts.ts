import type { App } from "../app";
import { togglePalette } from "./palette";
import { dismissDepth } from "./popup";

function inTextField(e: KeyboardEvent): boolean {
	const t = e.target as HTMLElement;
	// A focused button is text-like only for its own activation keys:
	// swallowing everything would dead every shortcut while one holds
	// focus.
	if (t.tagName === "BUTTON") return e.key === " " || e.key === "Enter";
	return (
		t.isContentEditable ||
		t.tagName === "INPUT" ||
		t.tagName === "TEXTAREA" ||
		t.tagName === "SELECT"
	);
}

export function attachShortcuts(app: App) {
	window.addEventListener("keydown", (e) => {
		// Modal surfaces (element editor, board draw mode, shortcuts scrim)
		// own their keys.
		if (app.overlayOpen || document.querySelector(".short-scrim")) return;
		// Esc belongs to the topmost dismissable surface before it means
		// deselect or exit-presentation.
		if (e.key === "Escape" && dismissDepth()) return;
		// Cmd+K toggles the palette from anywhere an edit session does not
		// own the chord (inside one the rich-text keydown makes it a
		// link). Checked before the surface-ownership guard so the second
		// press closes it even when the palette itself holds focus.
		const meta = e.metaKey || e.ctrlKey;
		if (meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k" && !app.editingId) {
			e.preventDefault();
			togglePalette(app);
			return;
		}
		// A popup, panel, toast or open palette owns its keys: board
		// shortcuts must not act on the selection behind it.
		if (
			(e.target as HTMLElement | null)?.closest?.(
				".tool-pop, .due-pop, .side-panel, .toast, .pal-scrim",
			)
		)
			return;
		// IME composition keys belong to the input method: an Esc or Enter
		// that confirms a candidate must not end the edit session.
		if (e.isComposing) return;

		// History nav works even mid-edit.
		if (meta && !e.altKey && !e.shiftKey && (e.key === "[" || e.key === "]")) {
			e.preventDefault();
			if (e.key === "[") history.back();
			else history.forward();
			return;
		}

		// Cmd+Opt+P (Ctrl+Alt elsewhere) toggles presentation from anywhere;
		// e.code because Opt+P types a character on macOS.
		if (meta && e.altKey && e.code === "KeyP") {
			e.preventDefault();
			app.present.toggle();
			return;
		}

		if (inTextField(e)) {
			if (e.key === "Escape" && app.editingId) {
				e.preventDefault();
				app.editing.endEdit();
			} else if (e.key === "Escape" && app.presenting) {
				e.preventDefault();
				app.present.exit();
			} else if (e.key === "Enter" && meta && app.editingId) {
				e.preventDefault();
				app.creation.chainCreate();
			}
			return;
		}

		if (e.code === "Space" && !meta && !e.altKey) {
			app.spaceDown = true;
			document.body.classList.add("pan-mode");
			e.preventDefault();
			return;
		}

		if (meta && e.altKey && e.code === "KeyV") {
			e.preventDefault();
			app.clipboard.pasteStyles();
			return;
		}

		if (meta && !e.altKey) {
			const k = e.key.toLowerCase();
			if (e.shiftKey && e.key === "ArrowUp") {
				e.preventDefault();
				app.cardops.zOrder("front");
				return;
			}
			if (e.shiftKey && e.key === "ArrowDown") {
				e.preventDefault();
				app.cardops.zOrder("back");
				return;
			}
			if (k === "x") {
				e.preventDefault();
				app.clipboard.cutSelection();
				return;
			}
			if (k === "c") {
				e.preventDefault();
				app.clipboard.copySelection();
				return;
			}
			if (k === "v") {
				// The DOM paste event drives all pasting (internal clipboard,
				// OS files, URL text) via app.pasteExternal.
				return;
			}
			if (k === "z") {
				e.preventDefault();
				if (app.lockedView()) return;
				if (e.shiftKey) app.store.redo();
				else app.store.undo();
				return;
			}
			if (k === "y") {
				e.preventDefault();
				if (app.lockedView()) return;
				app.store.redo();
				return;
			}
			if (k === "a") {
				e.preventDefault();
				app.selection.selectAll();
				return;
			}
			if (e.shiftKey && k === "d") {
				e.preventDefault();
				app.settings.toggleTheme();
				return;
			}
			if (e.shiftKey && (e.key === "<" || e.key === ">")) {
				e.preventDefault();
				app.settings.stepUiScale(e.key === ">" ? 1 : -1);
				return;
			}
			if (k === "d" && !e.shiftKey) {
				e.preventDefault();
				app.clipboard.duplicateSelection();
				return;
			}
			if (k === "u") {
				e.preventDefault();
				app.routing.navUp();
				return;
			}
			if (k === "f") {
				e.preventDefault();
				app.panels.openSearch();
				return;
			}
			if (e.key === "=" || e.key === "+") {
				e.preventDefault();
				app.vp.zoomStep(1);
				return;
			}
			if (e.key === "-") {
				e.preventDefault();
				app.vp.zoomStep(-1);
				return;
			}
			if (e.key === "0") {
				e.preventDefault();
				app.vp.reset();
				return;
			}
			return;
		}

		if (e.altKey && !meta && e.code === "Backquote") {
			e.preventDefault();
			app.panels.fileToUnsorted();
			return;
		}

		// No other Alt combos: Alt+Arrow is browser Back/Forward and must
		// not fall into the plain-key nudge cases below.
		if (e.altKey) return;

		if (e.shiftKey && e.code === "KeyD") {
			e.preventDefault();
			app.routing.enterDrawMode();
			return;
		}

		// Card-level keyboard nav (no edit session owns the keys): Tab
		// walks the cards in reading order, Enter opens the card for
		// editing, arrows select the nearest card via app.nudge.
		const cardEl = e.target instanceof HTMLElement ? e.target.closest(".card") : null;
		if (!app.editingId && cardEl) {
			if (e.key === "Tab") {
				e.preventDefault();
				app.selection.stepCard(e.shiftKey ? -1 : 1);
				return;
			}
			if (
				e.key === "Enter" &&
				e.target === cardEl &&
				cardEl instanceof HTMLElement &&
				cardEl.dataset.id
			) {
				e.preventDefault();
				app.editing.beginEdit(cardEl.dataset.id);
				return;
			}
		}

		switch (e.key) {
			case "Delete":
			case "Backspace":
				e.preventDefault();
				app.deletion.deleteSelection();
				break;
			case "Escape":
				// Exiting presentation wins over deselect.
				if (app.presenting) app.present.exit();
				else app.selection.clearSelection();
				break;
			case "z":
			case "Z":
				if (app.sel.size) app.view.fitSelection();
				else app.view.fitView();
				break;
			case "i":
			case "I":
				app.eyedrop();
				break;
			case "/":
				e.preventDefault();
				app.openShortcuts();
				break;
			case "ArrowLeft":
				e.preventDefault();
				if (app.presenting && !e.shiftKey) app.present.step(-1);
				else app.selection.nudge(e.shiftKey ? -10 : -1, 0);
				break;
			case "ArrowRight":
				e.preventDefault();
				if (app.presenting && !e.shiftKey) app.present.step(1);
				else app.selection.nudge(e.shiftKey ? 10 : 1, 0);
				break;
			case "ArrowUp":
				e.preventDefault();
				if (app.presenting && !e.shiftKey) app.present.step(-1);
				else app.selection.nudge(0, e.shiftKey ? -10 : -1);
				break;
			case "ArrowDown":
				e.preventDefault();
				if (app.presenting && !e.shiftKey) app.present.step(1);
				else app.selection.nudge(0, e.shiftKey ? 10 : 1);
				break;
		}
	});

	window.addEventListener("keyup", (e) => {
		if (e.code === "Space") {
			app.spaceDown = false;
			document.body.classList.remove("pan-mode");
		}
	});

	window.addEventListener("blur", () => {
		app.spaceDown = false;
		document.body.classList.remove("pan-mode");
	});
}
