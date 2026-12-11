import type { App } from "../app";
import { openThreadPopup } from "../cards/comment";
import { commentDoc, createComment, type ID, uid } from "../state/schema";
import { openToolPopup } from "../ui/popup";

// Comment thread mutation surface: the pin/card popup plus the
// per-element add/edit/delete patches and the unread-seen bookkeeping.
export class Comments {
	constructor(private a: App) {}

	// Add-comment tool: spawn an anchored comment card off the target's
	// right edge and open its thread immediately.
	addCommentTo(cardId: ID, anchorOverride?: HTMLElement) {
		const anchor = this.a.doc.elements[cardId];
		if (!anchor || !this.a.boardId) return;
		const r = this.a.layer.rectOf(anchor);
		const el = createComment(
			this.a.doc,
			this.a.boardId,
			Math.round(r.x + r.w + 24),
			Math.round(r.y),
			cardId,
		);
		this.a.store.dispatch({ type: "element.create", el });
		this.a.selection.selectOnly(el.id);
		const s = this.a.vp.toScreen(r.x + r.w, r.y);
		this.openThread(el.id, anchorOverride ?? new DOMRect(s.x - 12, s.y - 12, 24, 24));
	}

	openThread(id: ID, anchor: HTMLElement | DOMRect) {
		const el = this.a.doc.elements[id];
		if (el?.type !== "comment") return;
		// Opening the thread marks it read for the pin unread badge.
		const commentOf = () => {
			const e = this.a.doc.elements[id];
			return e ? (commentDoc(e) ?? null) : null;
		};
		const markSeen = () => {
			const n = commentOf()?.items.length ?? 0;
			// Dead keys accumulate forever otherwise: drop ids the doc no
			// longer holds while writing this one.
			const seen = { ...(this.a.prefs.commentSeen ?? {}) };
			for (const k of Object.keys(seen)) if (!this.a.doc.elements[k]) delete seen[k];
			seen[id] = n;
			this.a.prefs.commentSeen = seen;
			this.a.scheduleSave();
			this.a.overlays.syncPins();
		};
		const items = () => commentOf()?.items ?? [];
		markSeen();
		const pop = openThreadPopup(
			anchor,
			items,
			{
				onAdd: (text) => {
					if (this.a.lockedView()) return;
					const c = commentOf();
					if (!c) return;
					this.a.store.dispatch({
						type: "element.patch",
						id,
						patch: {
							content: {
								comment: { items: [...c.items, { id: uid(), text, createdAt: Date.now() }] },
							},
						},
					});
					markSeen();
				},
				onEdit: (iid, text) => {
					if (this.a.lockedView()) return;
					const c = commentOf();
					if (!c) return;
					this.a.store.dispatch({
						type: "element.patch",
						id,
						patch: {
							content: {
								comment: {
									items: c.items.map((i) =>
										i.id === iid ? { ...i, text, editedAt: Date.now() } : i,
									),
								},
							},
						},
					});
				},
				onDelete: (iid) => {
					if (this.a.lockedView()) return;
					const c = commentOf();
					if (!c) return;
					this.a.store.dispatch({
						type: "element.patch",
						id,
						patch: { content: { comment: { items: c.items.filter((i) => i.id !== iid) } } },
					});
				},
			},
			openToolPopup,
		);
		// Anchored comments with no items would linger as blank pins; when
		// the popup closes empty, the element goes with it. onClose (not a
		// wrapped close) so outside-pointerdown and sheet-grab dismisses,
		// which bypass close(), still clean up.
		pop.onClose = () => {
			const el = this.a.doc.elements[id];
			if (el?.anchorId !== undefined && !items().length && !this.a.lockedView()) {
				this.a.store.dispatch({ type: "element.delete", el });
			}
			if (this.a.sel.delete(id)) this.a.requestRender();
		};
	}
}
