import type { App } from "../app";
import type { EditorHandle } from "../editor/doceditor";
import type { ImgEditorHandle } from "../editor/imgeditor";
import { type ImgMode, imgModeFromHash, imgModeParam } from "../editor/imgmode";
import {
	boardRefOf,
	createAnnotation,
	documentDoc,
	EDITOR_TYPES,
	type Element,
	type ID,
	imageDoc,
	sketchDoc,
} from "../state/schema";
import { t } from "../strings";
import { closeToolPopup } from "../ui/popup";
import { scrubContent } from "../ui/sanitize";
import type { Crumb } from "../ui/topbar";
import { must } from "../util";

// Hash routing (#/b/<board>, #/e/<element>) plus the overlay editors it
// mounts: document/sketch/image editors and board draw mode. Owns the
// overlay slots so a route change can retire whatever is open.
export class Routing {
	constructor(private a: App) {}

	private editorSeq = 0;

	private overlay: { close(): void } | null = null;

	overlayId: ID | null = null;

	private imgEditor: ImgEditorHandle | null = null;

	private boardDraw: { close(): void } | null = null;

	get overlayOpen() {
		return this.overlay !== null || this.boardDraw !== null;
	}

	// A deleted element that owns the open editor forces a re-route so
	// the stale overlay closes through the normal path.
	onElementDeleted(id: ID) {
		if (this.overlayId === id) this.applyRoute();
	}

	// keepPanel: the boards panel navigates without closing itself.
	openBoard(id: ID, filterQuery?: string, keepHash = false, keepPanel = false) {
		const board = this.a.doc.boards[id];
		if (!board) return;
		const sameBoard = id === this.a.boardId;
		// A lazy editor chunk in flight must not mount over the new board:
		// pushState navigation never fires hashchange, so bump the guard.
		this.editorSeq++;
		this.a.present.exit();
		this.a.editing.endEdit();
		// A gesture in flight (marquee, card/line/endpoint drag, connect,
		// resize, pan) must not outlive the board it started on: cancel
		// each through its own pointercancel path, and drop board draw
		// mode the same way.
		this.a.gestures.cancelGestures();
		this.exitDrawMode();
		// pushState fires no hashchange, so applyRoute cannot retire a
		// mounted element editor: close it here or it strands over the
		// new board still editing the old element.
		this.closeElementEditor();
		this.a.draft = null;
		this.a.endDraft = null;
		this.a.overlays.commitLabelEdit();
		const prev = this.a.board();
		if (prev) {
			prev.position = this.a.vp.snapshot();
			this.a.adapter.saveBoardPos(prev.id, prev.position);
		}
		if (!keepPanel) this.a.panels.closePanel();
		closeToolPopup();
		this.a.sel.clear();
		this.a.filterIds.clear();
		this.a.boardId = id;
		this.a.layer.boardId = id;
		this.a.adapter.setLastBoard(id);
		// Recency list for the search panel's Recently viewed section.
		const recents = [id, ...(this.a.prefs.recentBoards ?? []).filter((b) => b !== id)].slice(0, 8);
		if (JSON.stringify(recents) !== JSON.stringify(this.a.prefs.recentBoards ?? [])) {
			this.a.prefs.recentBoards = recents;
			this.a.scheduleSave();
		}
		// Keep existing filter params when the hash already targets this board
		// (hashchange-driven opens and back/forward restore must not strip them).
		// keepHash: an editor route (#/e/<id>) is driving the board switch.
		const cur = location.hash.match(/^#\/b\/([^?#]+)([^#]*)$/);
		const query = filterQuery
			? `?filter_query=${encodeURIComponent(filterQuery)}`
			: cur?.[1] === id
				? (cur[2] ?? "")
				: "";
		const hash = `#/b/${id}${query}`;
		if (!keepHash && location.hash !== hash) {
			if (prev) history.pushState(null, "", hash);
			else history.replaceState(null, "", hash);
		}
		if (sameBoard) {
			this.a.requestRender();
			return;
		}
		this.a.vp.restore(board.position);
		// The swap repaints in one frame; a quick fade on .doc keeps the
		// jump between boards from reading as a hard cut.
		if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
			this.a.docEl.animate([{ opacity: 0.35 }, { opacity: 1 }], {
				duration: 170,
				easing: "ease-out",
			});
		}
	}

	// Hash routing entry point (boot + hashchange): #/e/<id> mounts the
	// element's dedicated editor over its board; #/b/<id> opens a board.
	applyRoute() {
		const em = location.hash.match(/^#\/e\/([^/?#]+)/);
		if (em) {
			const el = this.a.doc.elements[must(em[1])];
			if (el && EDITOR_TYPES.has(el.type)) {
				void this.openElementEditor(el);
				return;
			}
		}
		this.closeElementEditor();
		// A stale #/e route (element gone or a type with no editor) gets
		// rewritten to the board so Back/Forward semantics stay sane.
		if (em && this.a.boardId) history.replaceState(null, "", `#/b/${this.a.boardId}`);
		const bm = location.hash.match(/^#\/b\/([^/?#]+)/);
		if (bm && bm[1] !== this.a.boardId) {
			this.openBoard(must(bm[1]));
			this.a.panels.applyRouteFilter();
			return;
		}
		this.a.panels.applyRouteFilter();
	}

	private async openElementEditor(el: Element) {
		if (this.overlayId === el.id) {
			// Same overlay re-used: the image editor's mode chips swap the
			// hash and hashchange lands here.
			this.imgEditor?.setMode(imgModeFromHash());
			return;
		}
		if (el.boardId !== this.a.boardId) this.openBoard(el.boardId, undefined, true);
		this.a.present.exit();
		this.closeElementEditor();
		this.a.editing.endEdit();
		this.a.panels.closePanel();
		closeToolPopup();
		this.a.sel = new Set([el.id]);
		// Editor modules are lazy chunks; the seq guard drops a stale open
		// if the route moved on while the chunk was loading.
		const seq = ++this.editorSeq;
		// seq alone cannot see deletes, converts or pushState navigation
		// while the lazy chunk loads: re-check element and route too.
		const stale = () => {
			const cur = this.a.doc.elements[el.id];
			const em = location.hash.match(/^#\/e\/([^/?#]+)/);
			return !cur || cur.type !== el.type || cur.boardId !== this.a.boardId || em?.[1] !== el.id;
		};
		let handle: EditorHandle | null = null;
		if (el.type === "document") {
			if (!documentDoc(el)) return;
			const { openDocumentEditor } = await import("../editor/doceditor");
			if (seq !== this.editorSeq || stale()) return;
			this.a.store.beginGroup();
			let ed: ReturnType<typeof openDocumentEditor>;
			try {
				ed = openDocumentEditor(el, {
					boards: () =>
						Object.values(this.a.doc.boards).sort((a, b) => a.title.localeCompare(b.title)),
					boardUrl: (id) => this.boardUrl(id),
					doc: () => {
						const cur = this.a.doc.elements[el.id];
						return cur ? documentDoc(cur) : null;
					},
					patch: (doc) => {
						const cur = this.a.doc.elements[el.id];
						if (cur && documentDoc(cur)) {
							scrubContent(doc);
							this.a.store.dispatch({
								type: "element.patch",
								id: el.id,
								patch: { content: { document: doc } },
							});
						}
					},
					comment: (anchor) => this.a.comments.addCommentTo(el.id, anchor),
					exit: () => this.exitEditor(el.boardId),
				});
			} catch (err) {
				// A mount throw must not leak the group: later dispatches
				// would be silently absorbed and undo would stop working.
				this.a.store.endGroup();
				throw err;
			}
			handle = {
				close: () => {
					// A throw inside ed.close() must not leak the undo group: a
					// stuck group silently swallows every later dispatch.
					try {
						ed.close();
					} finally {
						this.a.store.endGroup("edit");
					}
				},
			};
		} else if (el.type === "sketch") {
			const { openSketchEditor } = await import("../editor/draweditors");
			if (seq !== this.editorSeq || stale()) return;
			handle = openSketchEditor(el, {
				ink: this.a.prefs.ink,
				onInkToggle: (v) => {
					this.a.prefs.ink = v;
					this.a.scheduleSave();
				},
				patch: (doc) => {
					const cur = this.a.doc.elements[el.id];
					const cd = cur ? sketchDoc(cur) : null;
					if (cd && JSON.stringify(cd.strokes) !== JSON.stringify(doc.strokes)) {
						this.a.store.dispatch({
							type: "element.patch",
							id: el.id,
							patch: { content: { sketch: doc } },
						});
					}
				},
				exit: () => this.exitEditor(el.boardId),
			});
		} else if (el.type === "image") {
			if (!imageDoc(el)) return;
			const { openImageEditor } = await import("../editor/imgeditor");
			if (seq !== this.editorSeq || stale()) return;
			const ed = openImageEditor(el, imgModeFromHash(), {
				doc: () => {
					const cur = this.a.doc.elements[el.id];
					return cur ? imageDoc(cur) : null;
				},
				patch: (doc) => {
					const cur = this.a.doc.elements[el.id];
					if (cur && imageDoc(cur)) {
						this.a.store.dispatch({
							type: "element.patch",
							id: el.id,
							patch: { content: { image: doc } },
						});
					}
				},
				ink: this.a.prefs.ink,
				onInkToggle: (v) => {
					this.a.prefs.ink = v;
					this.a.scheduleSave();
				},
				nav: (m: ImgMode) => {
					// Mode chips ride in the same history entry: replace, never
					// push, so Esc/Back always lands on the board, not a mode.
					const fq = location.hash.match(/[?&]filter_query=[^#]*/)?.[0] ?? "";
					history.replaceState(
						null,
						"",
						`#/e/${el.id}${imgModeParam(m)}${fq ? `&${fq.slice(1)}` : ""}`,
					);
					this.imgEditor?.setMode(m);
				},
				exit: () => this.exitEditor(el.boardId),
			});
			this.imgEditor = ed;
			handle = ed;
		}
		if (!handle) return;
		this.overlay = handle;
		this.overlayId = el.id;
		this.a.requestRender();
	}

	// Editor exit: swap the #/e entry for the board instead of pushing
	// (Back would reopen the editor) or popping (a pushed mode-chip or a
	// cold-boot #/e URL could strand the user).
	private exitEditor(boardId: ID) {
		const q = location.hash.match(/[?&]filter_query=[^&]*/)?.[0] ?? "";
		history.replaceState(null, "", `#/b/${boardId}${q ? `?${q.slice(1)}` : ""}`);
		this.applyRoute();
	}

	private closeElementEditor() {
		this.editorSeq++;
		this.imgEditor = null;
		this.overlay?.close();
		this.overlay = null;
		this.overlayId = null;
		closeToolPopup();
	}

	// Board draw mode (rail Draw / Shift+D): strokes land as one
	// annotation element. Esc saves, Discard backs out.
	async enterDrawMode() {
		if (this.boardDraw || this.overlay || !this.a.boardId || this.a.lockedView()) return;
		this.a.editing.endEdit();
		this.a.panels.closePanel();
		closeToolPopup();
		this.a.selection.clearSelection();
		const { openBoardDraw } = await import("../editor/draweditors");
		// The lazy editor chunk may race a route change that opened an
		// editor, switched boards or engaged the present lock meanwhile.
		if (this.boardDraw || this.overlay || !this.a.boardId || this.a.lockedView()) return;
		this.boardDraw = openBoardDraw({
			vp: this.a.vp,
			ink: this.a.prefs.ink,
			onInkToggle: (v) => {
				this.a.prefs.ink = v;
				this.a.scheduleSave();
			},
			onSave: (strokes) => {
				if (this.a.boardId && strokes.length) {
					const el = createAnnotation(this.a.doc, this.a.boardId, strokes);
					this.a.store.dispatch({ type: "element.create", el });
					this.a.selection.setSelection([el.id]);
				}
				this.exitDrawMode();
			},
			onCancel: () => this.exitDrawMode(),
		});
	}

	private exitDrawMode() {
		this.boardDraw?.close();
		this.boardDraw = null;
		this.a.requestRender();
	}

	crumbs(): Crumb[] {
		const out: Crumb[] = [];
		let b = this.a.board();
		let guard = 0;
		while (b && guard++ < 32) {
			out.unshift({
				id: b.id,
				title: b.title || t("untitled"),
				...(b.icon !== undefined ? { icon: b.icon } : {}),
			});
			b = b.parentId ? this.a.doc.boards[b.parentId] : undefined;
		}
		return out;
	}

	navUp() {
		const b = this.a.board();
		if (b?.parentId) this.openBoard(b.parentId);
	}

	cardDblClick(id: ID, e: MouseEvent) {
		if (this.a.lockedView()) return;
		const el = this.a.doc.elements[id];
		if (!el) return;
		if (el.type === "board" && !(e.target as HTMLElement).closest?.(".bc-title")) {
			const ref = boardRefOf(el);
			if (!ref) return;
			if (e.metaKey || e.ctrlKey) window.open(this.boardUrl(ref), "_blank", "noopener");
			else this.openBoard(ref);
			return;
		}
		if (el.type === "document" || el.type === "sketch") {
			// Carry filter_query through the editor route so exitEditor can
			// restore the board's filtered view.
			const q = location.hash.match(/[?&]filter_query=[^&]*/)?.[0] ?? "";
			location.hash = `#/e/${el.id}${q ? `?${q.slice(1)}` : ""}`;
			return;
		}
		// Image and file cards have no editable surface: a session would
		// open an empty undo group around nothing.
		if (el.type === "image" || el.type === "file") return;
		this.a.editing.beginEdit(
			id,
			{ x: e.clientX, y: e.clientY },
			el.type === "table" ? "cell-edit" : undefined,
		);
	}

	boardUrl(ref: ID): string {
		const u = new URL(location.href);
		u.hash = `/b/${ref}`;
		return u.href;
	}
}
