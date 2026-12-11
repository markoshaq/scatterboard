import type { App } from "../app";
import type { Action } from "../state/actions";
import { createLabel, type Element, type ID, type Label } from "../state/schema";
import { LABEL_COLORS } from "../ui/toolpopups";
import { must } from "../util";

// Label and reaction ops over the current selection: board label
// CRUD, per-element label toggles, and the reaction emoji set shared
// across the selected cards.
export class Labels {
	constructor(private a: App) {}

	boardLabels(): Label[] {
		return Object.values(this.a.doc.labels)
			.filter((l) => l.boardId === this.a.boardId)
			.sort((a, b) => a.name.localeCompare(b.name));
	}

	labelTargets(): Element[] {
		return this.a.selection.selectedEls().filter((e) => e.type !== "line");
	}

	labelApplied(lid: ID): "all" | "some" | "none" {
		const els = this.labelTargets();
		if (!els.length) return "none";
		const n = els.filter((e) => e.labels.includes(lid)).length;
		return n === 0 ? "none" : n === els.length ? "all" : "some";
	}

	toggleLabel(lid: ID) {
		const apply = this.labelApplied(lid) !== "all";
		const actions: Action[] = this.labelTargets().map((e) => ({
			type: "element.patch",
			id: e.id,
			patch: {
				labels: apply
					? e.labels.includes(lid)
						? e.labels
						: [...e.labels, lid]
					: e.labels.filter((l) => l !== lid),
			},
		}));
		if (actions.length) this.a.store.dispatch({ type: "batch", actions });
	}

	createLabel(name: string) {
		if (!this.a.boardId) return;
		const color = must(LABEL_COLORS[this.boardLabels().length % LABEL_COLORS.length]);
		const label = createLabel(this.a.boardId, name, color);
		const actions: Action[] = [{ type: "label.create", label }];
		for (const e of this.labelTargets()) {
			actions.push({ type: "element.patch", id: e.id, patch: { labels: [...e.labels, label.id] } });
		}
		this.a.store.dispatch({ type: "batch", actions });
	}

	recolorLabel(lid: ID, color: string) {
		const label = this.a.doc.labels[lid];
		if (!label || label.color === color) return;
		this.a.store.dispatch({ type: "label.patch", id: lid, patch: { color } });
	}

	deleteLabel(lid: ID) {
		const label = this.a.doc.labels[lid];
		if (!label) return;
		const actions: Action[] = [{ type: "label.delete", label }];
		for (const e of Object.values(this.a.doc.elements)) {
			if (e.labels.includes(lid)) {
				actions.push({
					type: "element.patch",
					id: e.id,
					patch: { labels: e.labels.filter((l) => l !== lid) },
				});
			}
		}
		this.a.store.dispatch({ type: "batch", actions });
	}

	activeReactions(): Set<string> {
		const els = this.labelTargets();
		const first = els[0];
		if (!first) return new Set();
		const out = new Set(first.reactions ?? []);
		for (const e of els.slice(1)) {
			for (const r of [...out]) if (!(e.reactions ?? []).includes(r)) out.delete(r);
		}
		return out;
	}

	toggleReaction(emoji: string) {
		const on = !this.activeReactions().has(emoji);
		const actions: Action[] = this.labelTargets().map((e) => {
			const cur = e.reactions ?? [];
			const has = cur.includes(emoji);
			const next = on ? (has ? cur : [...cur, emoji]) : cur.filter((r) => r !== emoji);
			return {
				type: "element.patch" as const,
				id: e.id,
				patch: { reactions: next.length ? next : undefined },
			};
		});
		if (actions.length) this.a.store.dispatch({ type: "batch", actions });
	}
}
