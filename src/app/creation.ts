import type { App } from "../app";
import {
	createColumn,
	createComment,
	createDocument,
	createEmbed,
	createHeading,
	createLine,
	createLink,
	createNote,
	createSketch,
	createSwatch,
	createTable,
	createTodo,
	type Element,
	type ElementType,
	type EmbedKind,
	type ID,
	UNSORTED,
} from "../state/schema";
import { builtinTemplates } from "../state/templates";
import { t } from "../strings";
import { openCapturePopup } from "../ui/capture";
import { openNewBoardPicker } from "../ui/newboard";
import { toast } from "../ui/toast";

export class Creation {
	constructor(private a: App) {}

	// Board accent colour: new cards inherit board.color when set.
	stampBoardColor(el: Element) {
		const c = this.a.board()?.color;
		if (c !== undefined && el.type !== "line") el.color = c;
	}

	createNoteAt(bx: number, by: number, pos?: { x: number; y: number }, parentId: ID | null = null) {
		if (!this.a.boardId || this.a.lockedView()) return;
		const el = createNote(this.a.doc, this.a.boardId, Math.round(bx), Math.round(by));
		el.parentId = parentId;
		this.stampBoardColor(el);
		this.a.store.dispatch({ type: "element.create", el });
		this.a.selection.setSelection([el.id]);
		this.a.editing.beginEdit(el.id, pos);
	}

	// Rail-drop types that open straight into editing when the
	// autoEdit pref is on: every card with an obvious first text field.
	private static readonly AUTO_EDIT_TYPES = new Set<ElementType>([
		"note",
		"todo",
		"heading",
		"document",
		"comment",
		"table",
		"column",
	]);

	createFromRail(
		type: ElementType,
		at: { clientX: number; clientY: number } | null,
		kind?: EmbedKind,
	) {
		const boardId = this.a.boardId;
		if (!boardId || this.a.lockedView()) return;
		const pt = at ? this.a.boardPoint(at) : this.a.view.viewCenter();
		const x = Math.round(pt.x);
		const y = Math.round(pt.y);
		// A real drop onto a column files the new card as a member; clicks
		// that spawn at viewCenter always land on the canvas.
		const parentId = at && type !== "line" ? this.a.ingest.columnAt(pt) : null;
		if (type === "board") {
			const anchor = at
				? new DOMRect(at.clientX, at.clientY, 0, 0)
				: new DOMRect(this.a.vp.vw / 2, this.a.vp.vh / 2, 0, 0);
			openNewBoardPicker(anchor, {
				builtins: builtinTemplates,
				customs: () =>
					Object.values(this.a.doc.templates).sort((a, b) => b.createdAt - a.createdAt),
				onPick: (tpl) => this.a.boards.placeBoard(boardId, pt, tpl, parentId),
				onRename: (id, name) =>
					this.a.store.dispatch({ type: "template.patch", id, patch: { name } }),
				onDelete: (id) => {
					const tpl = this.a.doc.templates[id];
					if (tpl) this.a.store.dispatch({ type: "template.delete", tpl });
				},
			});
			return;
		}
		if (type === "link" || type === "embed") {
			const el =
				type === "link"
					? createLink(this.a.doc, boardId, x, y)
					: createEmbed(this.a.doc, boardId, kind ?? "video", x, y);
			el.parentId = parentId;
			this.stampBoardColor(el);
			this.a.store.dispatch({ type: "element.create", el });
			this.a.selection.setSelection([el.id]);
			// Fresh link/embed cards open on the paste-a-link input.
			this.a.editing.beginEdit(el.id, undefined, "url");
			return;
		}
		let el: Element;
		if (type === "column") el = createColumn(this.a.doc, boardId, x, y);
		else if (type === "document") el = createDocument(this.a.doc, boardId, x, y);
		else if (type === "sketch") el = createSketch(this.a.doc, boardId, x, y);
		else if (type === "todo") el = createTodo(this.a.doc, boardId, x, y);
		else if (type === "heading") el = createHeading(this.a.doc, boardId, x, y);
		else if (type === "table") el = createTable(this.a.doc, boardId, x, y);
		else if (type === "swatch") el = createSwatch(this.a.doc, boardId, x, y);
		else if (type === "line") {
			el = createLine(this.a.doc, boardId, { x: x - 80, y }, { x: x + 80, y });
		} else if (type === "comment") el = createComment(this.a.doc, boardId, x, y);
		else el = createNote(this.a.doc, boardId, x, y);
		el.parentId = parentId;
		this.stampBoardColor(el);
		this.a.store.dispatch({ type: "element.create", el });
		this.a.selection.setSelection([el.id]);
		// Text-first cards open straight into editing unless the pref is off.
		if (Creation.AUTO_EDIT_TYPES.has(type) && this.a.prefs.autoEdit !== false)
			this.a.editing.beginEdit(el.id);
	}

	chainCreate() {
		const from = this.a.editingId ? this.a.doc.elements[this.a.editingId] : undefined;
		this.a.editing.endEdit();
		if (!from) return;
		const r = this.a.layer.rectOf(from);
		this.createNoteAt(r.x, r.y + r.h + 40, undefined, from.parentId);
	}

	// Quick-capture: files the text as a note into this board's Unsorted.
	openCapture(anchor: HTMLElement | DOMRect) {
		if (!this.a.boardId || this.a.lockedView()) return;
		openCapturePopup(anchor, (text) => this.fileCaptured(text));
	}

	// One capture path shared by the quick-capture popup and the OS
	// share target (manifest share_target boots with ?share=1).
	fileCaptured(text: string) {
		if (!this.a.boardId || this.a.lockedView()) return;
		const el = createNote(this.a.doc, this.a.boardId, 0, 0, text);
		el.parentId = UNSORTED;
		this.stampBoardColor(el);
		this.a.store.dispatch({ type: "element.create", el });
		toast(t("qcSaved"), "ok");
	}

	// Manifest shortcut entries (?capture=1 / ?newboard=1 at boot): no
	// real anchor exists yet, so the surfaces anchor to a screen point.
	openShortcutCapture() {
		this.openCapture(new DOMRect(innerWidth / 2, Math.max(60, innerHeight - 220), 0, 0));
	}

	openShortcutNewBoard() {
		this.a.boards.newProject(new DOMRect(innerWidth / 2, innerHeight * 0.35, 0, 0));
	}
}
