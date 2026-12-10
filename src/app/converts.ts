import type { App } from "../app";
import { downloadTextFile, strokesToSvgFile } from "../draw/strokes";
import type { Action, ElementPatch } from "../state/actions";
import {
	annotationDoc,
	columnTitle,
	createBoard,
	createBoardCard,
	createDocument,
	createNote,
	createSketch,
	documentDoc,
	type Element,
	type ID,
	SKETCH_PAD_H,
	SKETCH_PAD_W,
	type Stroke,
	strokesBBox,
} from "../state/schema";
import { t } from "../strings";

// Card type conversions and their shared replace-in-place batch:
// column -> nested board, note <-> document, annotation -> sketch,
// plus annotation SVG download.
export class Converts {
	constructor(private a: App) {}

	// Column -> nested board: members re-file to the new board, the column
	// is replaced by a board card in place. One batch, one undo.
	convertColumn(el: Element) {
		if (el.type !== "column" || !this.a.boardId) return;
		const members = this.a.layer.members(el.id);
		// Nested members (a column inside the column) ride along: their
		// boardId has to move with the parent or they vanish from both boards.
		const memberIds = new Set(members.map((m) => m.id));
		const nested: Element[] = [];
		const collect = (id: ID) => {
			for (const m of this.a.layer.members(id)) {
				if (memberIds.has(m.id)) continue;
				memberIds.add(m.id);
				nested.push(m);
				collect(m.id);
			}
		};
		for (const m of members) collect(m.id);
		// Lines pinned to members would point into the child board: detach
		// to their resolved spot. Comment pins follow their member instead.
		const memberPins = Object.values(this.a.doc.elements).filter(
			(e) => e.type === "comment" && e.anchorId !== undefined && memberIds.has(e.anchorId),
		);
		const board = createBoard({
			parentId: this.a.boardId,
			title: columnTitle(el) || t("untitled"),
		});
		const card = createBoardCard(this.a.doc, this.a.boardId, board.id, el.x, el.y);
		// The child board starts with no labels and owns no syncGroups:
		// clear refs that would dangle there, and drop a comment's
		// anchorId when its anchor is not moving with it.
		const movePatch = (m: Element): ElementPatch => {
			const p: ElementPatch = { boardId: board.id, labels: [] };
			if (m.syncGroup !== undefined) p.syncGroup = undefined;
			if (m.anchorId !== undefined && !memberIds.has(m.anchorId)) p.anchorId = undefined;
			return p;
		};
		const actions: Action[] = [
			{ type: "board.create", board },
			{ type: "element.create", el: card },
			...this.a.deletion.retargetAttachActions(el.id, card.id),
			...this.a.deletion.detachLineActions(memberIds),
			...memberPins.map((c): Action => ({ type: "element.patch", id: c.id, patch: movePatch(c) })),
			...members.map(
				(m, i): Action => ({
					type: "element.patch",
					id: m.id,
					patch: {
						...movePatch(m),
						parentId: null,
						x: 80 + (i % 4) * 280,
						y: 80 + Math.floor(i / 4) * 200,
					},
				}),
			),
			...nested.map((m): Action => ({ type: "element.patch", id: m.id, patch: movePatch(m) })),
			{ type: "element.delete", el },
		];
		this.a.store.dispatch({ type: "batch", actions });
		this.a.sel.delete(el.id);
		this.a.sel.add(card.id);
		this.a.requestRender();
	}

	// Converts carry the card's frame fields onto the replacement:
	// position, lock, colour, labels and reactions survive the type swap.
	private carryCardFields(src: Element, dst: Element) {
		dst.z = src.z;
		dst.parentId = src.parentId;
		dst.locked = src.locked;
		if (src.color !== undefined) dst.color = src.color;
		dst.labels = [...src.labels];
		if (src.reactions) dst.reactions = [...src.reactions];
	}

	// The convert batch: create the replacement, retarget lines and
	// comment anchors onto it, delete the original. One undo entry.
	private replaceElementActions(src: Element, dst: Element): Action[] {
		return [
			{ type: "element.create", el: dst },
			...this.a.deletion.retargetAttachActions(src.id, dst.id),
			{ type: "element.delete", el: src },
		];
	}

	// Note -> Document: the note's text/html becomes the doc body, the
	// card swaps type in place. One batch, one undo.
	convertToDocument(el: Element) {
		if (!("note" in el.content) || !this.a.boardId) return;
		const n = el.content.note;
		const doc = createDocument(this.a.doc, this.a.boardId, el.x, el.y);
		if (el.w !== undefined) doc.w = el.w;
		this.carryCardFields(el, doc);
		doc.content = {
			document: {
				title: "",
				text: n.text,
				...(n.html !== undefined ? { html: n.html } : {}),
				displayMode: "detail",
				caption: "",
			},
		};
		this.a.store.dispatch({ type: "batch", actions: this.replaceElementActions(el, doc) });
		this.a.selection.setSelection([doc.id]);
	}

	// Document -> Note: the doc body becomes note text/html, same swap.
	convertToNote(el: Element) {
		const c = documentDoc(el);
		if (!c || !this.a.boardId) return;
		// Title and caption have no note fields: fold both into the body
		// (text and html) so they survive the swap.
		const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
		const head = [c.title, c.caption].filter(Boolean).join("\n");
		const text = head ? `${head}\n${c.text}` : c.text;
		const html =
			head && c.html !== undefined
				? `${c.title ? `<h1>${esc(c.title)}</h1>` : ""}${c.caption ? `<p>${esc(c.caption)}</p>` : ""}${c.html}`
				: c.html;
		const note = createNote(this.a.doc, this.a.boardId, el.x, el.y, text);
		if (el.w !== undefined) note.w = el.w;
		this.carryCardFields(el, note);
		note.content = { note: html !== undefined ? { text, html } : { text } };
		this.a.store.dispatch({ type: "batch", actions: this.replaceElementActions(el, note) });
		this.a.selection.setSelection([note.id]);
	}

	downloadAnnotation(el: Element) {
		const c = annotationDoc(el);
		if (!c) return;
		downloadTextFile("annotation.svg", strokesToSvgFile(c.strokes), "image/svg+xml");
	}

	// Annotation -> Sketch card: board-space strokes are rescaled into the
	// sketch pad's fixed 600x450 space, centered. One batch.
	convertToSketch(el: Element) {
		const c = annotationDoc(el);
		if (!c || !this.a.boardId) return;
		const box = strokesBBox(c.strokes);
		const s = Math.min(
			4,
			(SKETCH_PAD_W - 40) / Math.max(1, box.w),
			(SKETCH_PAD_H - 40) / Math.max(1, box.h),
		);
		const ox = (SKETCH_PAD_W - box.w * s) / 2;
		const oy = (SKETCH_PAD_H - box.h * s) / 2;
		const strokes: Stroke[] = c.strokes.map((st) => ({
			color: st.color,
			size: Math.max(1, st.size * s),
			pts: st.pts.map(([px, py]): [number, number] => [
				(px - box.x) * s + ox,
				(py - box.y) * s + oy,
			]),
		}));
		const sk = createSketch(this.a.doc, this.a.boardId, el.x, el.y);
		sk.w = Math.max(el.w ?? 0, 220);
		this.carryCardFields(el, sk);
		sk.content = { sketch: { strokes } };
		this.a.store.dispatch({ type: "batch", actions: this.replaceElementActions(el, sk) });
		this.a.selection.setSelection([sk.id]);
	}
}
