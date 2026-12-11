import type { App } from "../app";
import { cardAriaLabel } from "../cards/factory";
import { copyTextToClipboard } from "../persist/blobs";
import { doneWithRecur } from "../state/recur";
import { type Element, nextZ, UNSORTED } from "../state/schema";
import { fmtStamp, relTime, t } from "../strings";
import { type BoardsPanel, openBoardsPanel } from "../ui/boardpanel";
import { collectDue, type DueItem, type DuePanel, openDuePanel } from "../ui/duepanel";
import { typeIcon } from "../ui/icons";
import { openPanel, type PanelHandle, panelEmpty, panelRow } from "../ui/panel";
import { openSearchPanel, type SearchHit, searchBoard, searchDoc } from "../ui/search";
import { toast } from "../ui/toast";
import { DROP_EXCLUDE, dragGhost, selectWrap } from "../ui/util";
import { must } from "../util";

// Side-panel chrome and the panels that are not the trash or the board
// tree: lifecycle (open/close/take), Unsorted, Search and Due. Trash
// rows/bar/ops live in Trash, board tree data and board ops in Boards;
// both are reached through this.a.* from the render paths below.
export class Panels {
	constructor(private a: App) {}

	lastPanelSig = "";

	panel: PanelHandle | null = null;

	panelKind: "unsorted" | "trash" | "search" | "boards" | "due" | null = null;

	private duePanel: DuePanel | null = null;

	// --- unsorted / trash / panels ---

	closePanel() {
		this.panel?.close();
		this.panel = null;
		this.panelKind = null;
		this.a.trash.reset();
	}

	fileToUnsorted() {
		if (this.a.lockedView()) return;
		const els = this.a.selection.movableCards().filter((e) => e.parentId === null);
		if (!els.length) return;
		this.a.editing.endEdit();
		this.a.store.dispatch({
			type: "batch",
			// A fresh z per card: the panel's added/oldest sorts read z as
			// filing order, and kept zs would file mid-list.
			actions: els.map((e) => ({
				type: "element.patch" as const,
				id: e.id,
				patch: { parentId: UNSORTED, z: nextZ(this.a.doc) },
			})),
		});
		for (const e of els) this.a.sel.delete(e.id);
		this.a.filterIds.clear();
		this.a.requestRender();
	}

	unsortedItems(): Element[] {
		const items = this.a.layer.members(UNSORTED).filter((e) => e.type !== "line");
		// filedAt is when the card entered Unsorted; pre-stamp docs read
		// createdAt as the stand-in. It is also what the row shows under
		// the added/oldest sorts, so the list always explains itself.
		const filedAt = (e: Element) => e.unsortedAt ?? e.createdAt;
		switch (this.a.prefs.unsortedSort ?? "added") {
			case "oldest":
				return items.sort((a, b) => filedAt(a) - filedAt(b) || a.z - b.z);
			case "modified":
				return items.sort((a, b) => b.modifiedAt - a.modifiedAt);
			case "alpha":
				return items.sort((a, b) => this.snippetFor(a).localeCompare(this.snippetFor(b)));
			case "type":
				return items.sort((a, b) => a.type.localeCompare(b.type) || a.createdAt - b.createdAt);
			default:
				return items.sort((a, b) => filedAt(b) - filedAt(a) || b.z - a.z);
		}
	}

	takePanel(kind: "unsorted" | "trash" | "search" | "boards" | "due", handle: PanelHandle) {
		this.closePanel();
		this.lastPanelSig = "";
		this.panel = handle;
		this.panelKind = kind;
		const prev = handle.onClose;
		handle.onClose = () => {
			prev?.();
			if (this.panel === handle) {
				this.panel = null;
				this.panelKind = null;
				this.duePanel = null;
			}
		};
	}

	openUnsorted() {
		if (this.panelKind === "unsorted") {
			this.closePanel();
			return;
		}
		this.takePanel("unsorted", openPanel({ title: t("unsortedTitle"), helper: t("unsortedHelp") }));
		this.renderPanel();
	}

	openTrash() {
		if (this.panelKind === "trash") {
			this.closePanel();
			return;
		}
		const handle = openPanel({
			title: t("trashTitle"),
			actions: [{ label: t("restoreAll"), onAction: () => this.a.trash.restoreAllTrash() }],
			actionLabel: t("emptyTrash"),
			onAction: () => this.a.trash.emptyTrash(),
		});
		// The bulk bar sits between head and body so row rebuilds (the
		// sig-guarded renderPanel) never wipe it. sp-trash scopes the
		// hover-only check styling; the due panel shares .due-check.
		handle.node.classList.add("sp-trash");
		handle.node.insertBefore(this.a.trash.buildTrashBar(), handle.body);
		this.takePanel("trash", handle);
		this.renderPanel();
	}

	openSearch() {
		if (this.panelKind === "search") {
			this.closePanel();
			return;
		}
		const boardId = this.a.boardId;
		if (!boardId) return;
		this.takePanel(
			"search",
			openSearchPanel({
				search: (q, scope) =>
					scope === "all" ? searchDoc(this.a.doc, q) : searchBoard(this.a.doc, boardId, q),
				boardTitle: () => this.a.doc.boards[boardId]?.title ?? "",
				recents: () =>
					(this.a.prefs.recentBoards ?? [])
						.map((bid) => {
							const b = this.a.doc.boards[bid];
							return b
								? {
										boardId: bid,
										title: b.title,
										...(b.icon !== undefined ? { icon: b.icon } : {}),
									}
								: null;
						})
						.filter((r): r is NonNullable<typeof r> => !!r),
				recentIds: () => this.a.prefs.recentBoards ?? [],
				rev: () => this.a.store.rev,
				onJump: (hit) => this.jumpToHit(hit),
				onClose: () => {},
			}),
		);
	}

	openDue() {
		if (this.panelKind === "due") {
			this.closePanel();
			return;
		}
		this.duePanel = openDuePanel({
			items: () => collectDue(this.a.doc),
			onJump: (d) => this.jumpToDue(d),
			onDone: (d) => {
				const el = this.a.doc.elements[d.elId];
				const c = el && "todo" in el.content ? el.content.todo : null;
				if (!c || this.a.lockedView()) return;
				this.a.store.dispatch({
					type: "element.patch",
					id: d.elId,
					patch: { content: { todo: { ...c, items: doneWithRecur(c.items, d.itemId) } } },
				});
			},
		});
		this.takePanel("due", this.duePanel);
	}

	openBoards() {
		if (this.panelKind === "boards") {
			this.closePanel();
			return;
		}
		this.takePanel(
			"boards",
			openBoardsPanel({
				boards: () => this.a.boards.boardsList(),
				recents: () => this.a.boards.recentBoardRows(),
				onOpen: (id) => this.a.routing.openBoard(id, undefined, false, true),
				onRename: (id, title) => {
					if (!this.a.lockedView())
						this.a.store.dispatch({ type: "board.patch", id, patch: { title } });
				},
				onDelete: (id) => this.a.boards.deleteBoardCascade(id),
				onNew: (anchor) => this.a.boards.newProject(anchor),
				onToggleCollapse: (id) => this.a.boards.toggleCollapsed(id),
				onIcon: (id, anchor) => this.a.boards.iconPickerFor(id, anchor),
				onCopyLink: (id) => {
					void copyTextToClipboard(this.a.routing.boardUrl(id)).then(() =>
						toast(t("copied"), "ok"),
					);
				},
				onImport: () => this.a.exporter.importJson(),
			}),
		);
	}

	// Due panel and reminder hints land here: a DueItem maps onto the
	// same jump shape the search panel uses.
	jumpToDue(d: DueItem) {
		this.jumpToHit({
			boardId: d.boardId,
			elementId: d.elId,
			icon: "",
			snippet: "",
			modifiedAt: 0,
			unsorted: d.unsorted,
		});
	}

	// Workspace-wide search and the Due panel share this entry point:
	// cards filed to Unsorted have no canvas position, so their jump
	// lands on the Unsorted panel instead.
	jumpToHit(hit: SearchHit) {
		const q = hit.query ?? "";
		if (hit.unsorted) {
			this.openUnsorted();
			return;
		}
		if (!hit.elementId) {
			this.a.routing.openBoard(hit.boardId, q || undefined);
			this.applyRouteFilter();
			this.closePanel();
			return;
		}
		const hash = `#/b/${hit.boardId}?filter_query=${encodeURIComponent(q)}&filter_ids=${hit.elementId}`;
		if (hit.boardId !== this.a.boardId) {
			location.hash = hash;
		} else {
			history.pushState(null, "", hash);
			this.applyRouteFilter();
		}
		this.closePanel();
	}

	// Deep-link params: #/b/<id>?filter_query=<q>&filter_ids=<elementId>.
	// Selects matched cards and centres the first; highlight only.
	applyRouteFilter() {
		if (!this.a.boardId) return;
		const m = location.hash.match(/^#\/b\/[^?#]+\?([^#]*)$/);
		const params = m ? new URLSearchParams(must(m[1])) : null;
		const fid = params?.get("filter_ids");
		const q = params?.get("filter_query") ?? "";
		let hits: Element[] = [];
		if (fid) {
			const el = this.a.doc.elements[fid];
			if (el && el.boardId === this.a.boardId) hits = [el];
		} else if (q) {
			hits = searchBoard(this.a.doc, this.a.boardId, q)
				.map((h) => (h.elementId ? this.a.doc.elements[h.elementId] : undefined))
				.filter((e): e is Element => !!e);
		}
		if (!hits.length) {
			// No usable filter params: drop any stale highlight (e.g. after
			// Back navigation stripped the query from a filtered URL).
			if (this.a.filterIds.size) {
				this.a.filterIds.clear();
				this.a.sel.clear();
				this.a.render();
			}
			return;
		}
		// Filtered mode: matched cards stay lit, the rest of the board dims
		// until the user selects something else.
		this.a.filterIds = new Set(hits.map((e) => e.id));
		this.a.sel = new Set(hits.map((e) => e.id));
		this.a.render();
		this.a.view.centerOn(this.a.layer.rectOf(must(hits[0])));
	}

	snippetFor(el: Element): string {
		const c = el.content;
		if ("note" in c) return c.note.text.split("\n")[0] || t("railNote");
		if ("heading" in c) return c.heading.text || t("railHeading");
		if ("todo" in c) return c.todo.title || c.todo.items.find((i) => i.text)?.text || t("railTodo");
		if ("column" in c) return c.column.title || t("railColumn");
		if ("boardRef" in c) return this.a.doc.boards[c.boardRef]?.title ?? t("railBoard");
		if ("swatch" in c) return c.swatch.caption || c.swatch.color;
		if ("comment" in c) return c.comment.items[0]?.text ?? t("railComment");
		if ("line" in c) return c.line.label || t("railLine");
		if ("link" in c) return c.link.title || c.link.url || t("railLink");
		if ("embed" in c) {
			const label = { audio: t("railAudio"), map: t("railMap"), video: t("railVideo") }[
				c.embed.kind
			];
			return c.embed.title || c.embed.url || label;
		}
		if ("image" in c) return c.image.caption || c.image.name || t("railImage");
		if ("file" in c) return c.file.name;
		if ("document" in c)
			return c.document.title || c.document.text.split("\n")[0] || t("railDocument");
		if ("sketch" in c) return t("railSketch");
		if ("table" in c) {
			return (
				c.table.title || c.table.cells.flat().find((cell) => cell.text)?.text || t("railTable")
			);
		}
		if ("annotation" in c) return t("railAnnotation");
		return el.type;
	}

	draggableRow(
		el: Element,
		extra: string | undefined,
		onDrop: (pt: { x: number; y: number }) => void,
		leading?: HTMLElement,
	) {
		const row = panelRow(typeIcon(el.type), this.snippetFor(el).slice(0, 60), extra, leading);
		row.classList.add("draggable");
		row.addEventListener("pointerdown", (e) => {
			// A row mid-delete-confirm has no card to drag: its content is
			// the question and its buttons.
			if (row.classList.contains("bpl-confirm")) return;
			dragGhost(
				e,
				() => {
					const g = document.createElement("div");
					g.innerHTML = `${typeIcon(el.type)}<span></span>`;
					must(g.querySelector("span")).textContent = this.snippetFor(el).slice(0, 30);
					return g;
				},
				(ev, moved) => {
					if (!moved) return;
					if (document.elementFromPoint(ev.clientX, ev.clientY)?.closest(DROP_EXCLUDE)) return;
					onDrop(this.a.boardPoint(ev));
				},
			);
		});
		return row;
	}

	renderPanel() {
		if (!this.panel || !this.panelKind || this.panelKind === "search") {
			this.lastPanelSig = "";
			return;
		}
		// Cheap signature so unchanged panels skip the full DOM rebuild.
		let sig = "";
		if (this.panelKind === "unsorted") {
			const items = this.unsortedItems();
			sig = `u:${this.a.prefs.unsortedSort ?? "added"}:${items.map((e) => `${e.id}:${e.modifiedAt}`).join(",")}`;
		} else if (this.panelKind === "trash") {
			let n = 0;
			let m = 0;
			for (const t of Object.values(this.a.doc.trash)) {
				n++;
				if (t.deletedAt > m) m = t.deletedAt;
			}
			sig = `t:${n}:${m}`;
		} else if (this.panelKind === "due") {
			// Data sig, not rev: a card drag bumps the rev every frame while
			// the due list only changes with due items themselves. Every
			// field the rows render is in the key (text edits and board
			// renames included), plus the day index so today/week/overdue
			// grouping refreshes across midnight with the panel open.
			const day = Math.floor(Date.now() / 86400000);
			sig = `d:${day}:${collectDue(this.a.doc)
				.map(
					(d) =>
						`${d.elId}:${d.itemId}:${d.dueAt}:${d.dueTime}:${d.unsorted}:${d.boardTitle}:${d.boardIcon ?? ""}:${d.text}`,
				)
				.join(",")}`;
		} else {
			sig = this.a.boards.sig();
		}
		if (sig === this.lastPanelSig) return;
		this.lastPanelSig = sig;
		if (this.panelKind === "boards") {
			(this.panel as BoardsPanel).render();
			return;
		}
		if (this.panelKind === "due") {
			this.duePanel?.render();
			return;
		}
		const body = this.panel.body;
		body.textContent = "";
		if (this.panelKind === "unsorted") {
			const items = this.unsortedItems();
			if (!items.length) {
				body.appendChild(panelEmpty(t("unsortedEmpty")));
				return;
			}
			const sort = document.createElement("select");
			sort.name = "unsorted-sort";
			sort.title = t("sortLabel");
			for (const [v, label] of [
				["added", t("sortAdded")],
				["oldest", t("sortOldest")],
				["modified", t("sortModified")],
				["alpha", t("sortAlpha")],
				["type", t("sortType")],
			] as const) {
				const o = document.createElement("option");
				o.value = v;
				o.textContent = label;
				sort.appendChild(o);
			}
			sort.value = this.a.prefs.unsortedSort ?? "added";
			sort.addEventListener("change", () => {
				this.a.prefs.unsortedSort = sort.value as NonNullable<typeof this.a.prefs.unsortedSort>;
				this.a.scheduleSave();
				this.lastPanelSig = "";
				this.renderPanel();
			});
			body.appendChild(selectWrap(sort, t("sortLabel")));
			const mode = this.a.prefs.unsortedSort ?? "added";
			// The extra column carries the stamp the active sort keys on
			// (added/oldest -> when filed, modified -> modifiedAt, else the
			// creation date for context) so the order reads; the row tooltip
			// spells it out exactly. Type sort gets a group header per card
			// kind, like the trash's day groups.
			const when = (el: Element) =>
				mode === "modified"
					? el.modifiedAt
					: mode === "alpha" || mode === "type"
						? el.createdAt
						: (el.unsortedAt ?? el.createdAt);
			let group = "";
			for (const el of items) {
				if (mode === "type") {
					const label = cardAriaLabel(el);
					if (label !== group) {
						group = label;
						const head = document.createElement("div");
						head.className = "sp-group";
						head.textContent = label;
						body.appendChild(head);
					}
				}
				const row = this.draggableRow(el, relTime(when(el)), (pt) => {
					if (this.a.lockedView()) return;
					this.a.store.dispatch({
						type: "element.patch",
						id: el.id,
						patch: {
							parentId: this.a.ingest.columnAt(pt),
							x: Math.round(pt.x),
							y: Math.round(pt.y),
						},
					});
					this.a.selection.setSelection([el.id]);
				});
				row.title = fmtStamp(when(el));
				body.appendChild(row);
			}
			return;
		}
		this.a.trash.renderRows(body);
	}
}
