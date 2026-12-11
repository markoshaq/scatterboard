import type { App } from "../app";
import { asTableEditing, asTodoEditing, type TableEditing } from "../cards/caps";
import { serializeCsv } from "../cards/table/csv";
import { ctx2d } from "../dom";
import { downloadTextFile } from "../draw/strokes";
import { type ImgMode, imgModeParam } from "../editor/imgmode";
import { canvasBlob } from "../editor/imgops";
import { slugFileName } from "../export/download";
import {
	blobUrl,
	copyTextToClipboard,
	downloadBlobRef,
	getBlob,
	imageBlob,
} from "../persist/blobs";
import type { Action } from "../state/actions";
import {
	boardRefOf,
	type CellType,
	DEFAULT_SWATCH,
	documentDoc,
	type Element,
	embedDoc,
	headingDoc,
	linkDoc,
	swatchDoc,
	todoDoc,
} from "../state/schema";
import { relTime, t } from "../strings";
import { ICONS } from "../ui/icons";
import { editToolItems, type ToolId, toolMenuItems } from "../ui/rail";
import {
	applyBlockStyle,
	applyHighlight,
	applyTextColor,
	blockStyleAt,
	execMark,
	toggleCenter,
	toggleInlineCode,
	toggleList,
} from "../ui/richtext";
import { toast } from "../ui/toast";
import {
	CARD_COLORS,
	type MenuItem,
	openCellAlignPopup,
	openColorPicker,
	openColorPopup,
	openLabelsPopup,
	openLinkInfoPopup,
	openMenuPopup,
	openReactionsPopup,
	openTextStylePopup,
} from "../ui/toolpopups";

type ToolCtx = { sel: Element[]; el: Element; anchor: HTMLElement | DOMRect };

// Rail tool dispatch, the right-click context menu, and the item
// builders behind them. The ops the items dispatch onto live in their
// own collaborators: CardOps (layout/line/toggles), Converts (type
// swaps), Labels (tags/reactions), Boards (icons/templates/shortcuts),
// Comments (threads), Trash and Panels (side panels).
export class RailTools {
	constructor(private a: App) {}

	// --- rail tools ---

	// Tool dispatch is a table so adding a tool does not grow a switch.
	private readonly handlers: Partial<Record<ToolId, (ctx: ToolCtx) => void>> = {
		color: ({ anchor }) => openColorPopup(anchor, (c) => this.setColor(c)),
		labels: ({ anchor }) =>
			openLabelsPopup(anchor, {
				labels: () => this.a.labels.boardLabels(),
				applied: (lid) => this.a.labels.labelApplied(lid),
				onToggle: (lid) => this.a.labels.toggleLabel(lid),
				onCreate: (name) => this.a.labels.createLabel(name),
				onDelete: (lid) => this.a.labels.deleteLabel(lid),
				onRecolor: (lid, color) => this.colorBurst(() => this.a.labels.recolorLabel(lid, color)),
			}),
		reactions: ({ anchor }) =>
			openReactionsPopup(
				anchor,
				() => this.a.labels.activeReactions(),
				(e) => this.a.labels.toggleReaction(e),
			),
		comment: ({ el }) => this.a.comments.addCommentTo(el.id),
		title: ({ el }) => this.titleTool(el),
		more: ({ sel, anchor }) => {
			const editing = this.a.editing.editingEl();
			if (editing?.type === "table") {
				const v = this.tableView();
				if (v) openMenuPopup(anchor, this.cellMoreItems(v));
			} else {
				openMenuPopup(anchor, this.moreItems(sel));
			}
		},
		"tx-style": ({ anchor }) => {
			const el = this.a.editing.editingEl();
			if (el?.type === "table") this.tableView()?.startCellEdit();
			const surface = this.a.editing.editSurface();
			if (!el || !surface) return;
			if (el.type === "heading") {
				const c = headingDoc(el);
				if (!c) return;
				const setLevel = (level: 1 | 2) => {
					if (this.a.lockedView()) return;
					const e = this.a.doc.elements[el.id];
					const cur = e ? headingDoc(e) : null;
					if (!cur) return;
					this.a.store.dispatch({
						type: "element.patch",
						id: el.id,
						patch: { content: { heading: { ...cur, level } } },
					});
				};
				openMenuPopup(anchor, [
					{ label: t("styleLarge"), checked: c.level === 1, onPick: () => setLevel(1) },
					{ label: t("styleHeading"), checked: c.level === 2, onPick: () => setLevel(2) },
				]);
			} else {
				openTextStylePopup(anchor, {
					current: () => blockStyleAt(surface),
					onStyle: (s) => applyBlockStyle(surface, s),
					onColor: (c) => applyTextColor(surface, c),
					onHighlight: (c) => applyHighlight(surface, c),
				});
			}
		},
		"tx-bold": () => this.mark("bold"),
		"tx-italic": () => this.mark("italic"),
		"tx-strike": () => this.mark("strikeThrough"),
		"tx-underline": () => this.mark("underline"),
		"tx-code": () => {
			const surface = this.a.editing.editSurface();
			if (surface) toggleInlineCode(surface);
		},
		"tx-bullet": () => this.list("ul"),
		"tx-numbered": () => this.list("ol"),
		"tx-center": () => {
			const surface = this.a.editing.editSurface();
			if (surface) toggleCenter(surface);
		},
		"tx-link": () => {
			if (this.a.editingId) this.a.editing.openLinkPopupFor(this.a.editingId);
		},
		due: () => this.todoTool("openDueFor"),
		assign: () => this.todoTool("toggleAssign"),
		align: ({ anchor }) =>
			openMenuPopup(anchor, [
				{ label: t("alignLeft"), onPick: () => this.a.cardops.alignSel("left") },
				{ label: t("alignCenterH"), onPick: () => this.a.cardops.alignSel("center-h") },
				{ label: t("alignRight"), onPick: () => this.a.cardops.alignSel("right") },
				{ label: t("alignTop"), onPick: () => this.a.cardops.alignSel("top") },
				{ label: t("alignMiddleV"), onPick: () => this.a.cardops.alignSel("middle-v") },
				{ label: t("alignBottom"), onPick: () => this.a.cardops.alignSel("bottom") },
			]),
		distribute: ({ anchor }) =>
			openMenuPopup(anchor, [
				{ label: t("distH"), onPick: () => this.a.cardops.distributeSel("h") },
				{ label: t("distV"), onPick: () => this.a.cardops.distributeSel("v") },
			]),
		"line-start": ({ el }) => this.a.cardops.cycleMarker(el, "from"),
		"line-end": ({ el }) => this.a.cardops.cycleMarker(el, "to"),
		"line-label": ({ el }) => this.a.overlays.startLabelEdit(el.id),
		"line-dashed": ({ el }) => this.a.cardops.toggleDashed(el),
		"line-route": ({ el, anchor }) => openMenuPopup(anchor, this.a.cardops.routeItems(el)),
		"line-weight": ({ el, anchor }) => openMenuPopup(anchor, this.a.cardops.weightItems(el)),
		"show-value": ({ el }) => this.a.cardops.toggleShowValue(el),
		"to-board": ({ el }) => this.a.converts.convertColumn(el),
		preview: ({ el }) => this.a.cardops.togglePreview(el),
		"link-info": ({ el, anchor }) => {
			const url = linkDoc(el)?.url ?? embedDoc(el)?.url ?? "";
			if (url) openLinkInfoPopup(anchor, url, () => void copyTextToClipboard(url));
		},
		icon: ({ el, anchor }) => {
			const ref = boardRefOf(el);
			if (ref) this.a.boards.iconPickerFor(ref, anchor);
		},
		rename: ({ el }) => this.a.editing.beginEdit(el.id, undefined, "title"),
		caption: ({ el }) => this.a.editing.beginEdit(el.id, undefined, "caption"),
		"draw-on": ({ el }) => this.openImageEditor(el, "draw"),
		"img-edit": ({ el }) => this.openImageEditor(el, "edit"),
		"img-bg": ({ el }) => this.openImageEditor(el, "bg"),
		"card-view": ({ el }) => {
			const c = documentDoc(el);
			if (c) {
				this.a.store.dispatch({
					type: "element.patch",
					id: el.id,
					patch: {
						content: {
							document: { ...c, displayMode: c.displayMode === "icon" ? "detail" : "icon" },
						},
					},
				});
			}
		},
		"cell-type": ({ anchor }) => {
			const v = this.tableView();
			if (!v) return;
			const cur = v.focusedCellData()?.type ?? "auto";
			const opts: [CellType, string][] = [
				["auto", t("cellAuto")],
				["number", t("cellNumber")],
				["currency", t("cellCurrency")],
				["percent", t("cellPercent")],
				["text", t("cellText")],
				["datetime", t("cellDatetime")],
				["checkbox", t("cellCheckbox")],
			];
			openMenuPopup(
				anchor,
				opts.map(([type, label]) => ({
					label,
					checked: type === cur,
					onPick: () => v.setCellType(type === "auto" ? undefined : type),
				})),
			);
		},
		"cell-color": ({ anchor }) => {
			const v = this.tableView();
			if (v) openColorPopup(anchor, (c) => this.colorBurst(() => v.patchFocused({ color: c })));
		},
		"cell-formula": () => this.tableView()?.insertFormula(),
		"cell-align": ({ anchor }) => {
			const v = this.tableView();
			if (!v) return;
			const cur = v.focusedCellData();
			openCellAlignPopup(anchor, {
				h: cur?.alignH,
				v: cur?.alignV,
				onH: (h) => v.patchFocused({ alignH: h }),
				onV: (vv) => v.patchFocused({ alignV: vv }),
			});
		},
		"cell-addcol": () => {
			const v = this.tableView();
			const f = v?.focusedCell();
			if (v && f) v.insertColumn(f.c + 1);
		},
		"cell-addrow": () => {
			const v = this.tableView();
			const f = v?.focusedCell();
			if (v && f) v.insertRow(f.r + 1);
		},
	};

	onTool(id: ToolId, anchor: HTMLElement | DOMRect) {
		if (this.a.lockedView()) return;
		const sel = this.a.selection.selectedEls();
		const el = sel[0];
		if (!el) return;
		this.handlers[id]?.({ sel, el, anchor });
		// Tool clicks keep the text selection (pointerdown is prevented),
		// so selectionchange never fires: re-probe mark state directly.
		this.a.editing.refreshEditGate();
	}

	private mark(kind: "bold" | "italic" | "strikeThrough" | "underline") {
		const surface = this.a.editing.editSurface();
		if (surface) execMark(surface, kind);
	}

	private list(kind: "ul" | "ol") {
		const surface = this.a.editing.editSurface();
		if (surface) toggleList(surface, kind);
	}

	private todoTool(op: "openDueFor" | "toggleAssign") {
		const el = this.a.editing.editingEl();
		const view = asTodoEditing(el ? this.a.layer.view(el.id) : undefined);
		const iid = view?.focusedItemId();
		if (view && iid) view[op](iid);
	}

	private openImageEditor(el: Element, mode: ImgMode) {
		location.hash = `#/e/${el.id}${imgModeParam(mode)}`;
	}

	// Right-click an element: select it (or keep it inside the current
	// selection) and offer its rail tools plus the More items as one flat
	// icon list anchored at the pointer. Cards, comment pins, annotation
	// ink and lines count; bare canvas just keeps the browser menu off.
	contextMenu(e: MouseEvent) {
		if (this.a.lockedView()) return;
		// Touch long-press reports pointerType 'touch': opening the sheet
		// mid-gesture would also trigger beginEdit on the pointer's release,
		// so touch keeps long-press meaning nothing (marquee lives on the
		// background path instead).
		if ("pointerType" in e && e.pointerType === "touch") return;
		const target = e.target as HTMLElement;
		// Nested popups (colour, labels, submenus) re-anchor to the pointer
		// spot: the DOMRect stays valid after the menu itself closes.
		const rect = new DOMRect(e.clientX, e.clientY, 0, 0);
		// Right-click on the card whose edit rail is showing offers those
		// same tools, not the card menu.
		const editing = this.a.editing.editingEl();
		const editView = editing ? this.a.layer.view(editing.id) : undefined;
		if (editing && editView?.node.contains(target)) {
			const items = editToolItems(editing.type).map((tool) => ({
				label: tool.label,
				icon: tool.icon,
				onPick: () => this.onTool(tool.id, rect),
			}));
			if (items.length) {
				openMenuPopup(rect, items);
				return;
			}
		}
		let id = this.a.cardIdAt(e);
		if (!id) {
			const hitEl = target.closest?.(".comment-pin, svg.anno");
			if (hitEl instanceof HTMLElement || hitEl instanceof SVGElement) {
				id = (hitEl as HTMLElement).dataset.id ?? null;
			}
		}
		if (!id) {
			const hit = this.a.lineHit(this.a.boardPoint(e));
			if (hit) id = hit.id;
		}
		if (!id) return;
		if (!this.a.sel.has(id)) this.a.selection.selectOnly(id);
		const sel = this.a.selection.selectedEls();
		if (!sel.length) return;
		const items: MenuItem[] = [
			...toolMenuItems(sel).map((tool) => ({
				label: tool.label,
				icon: tool.icon,
				onPick: () => this.onTool(tool.id, rect),
			})),
			...this.moreItems(sel),
		];
		if (items.length) openMenuPopup(rect, items);
	}

	// The table view for the element being edited, when a cell is focused.
	tableView(): TableEditing | null {
		const el = this.a.editing.editingEl();
		return asTableEditing(el ? this.a.layer.view(el.id) : undefined);
	}

	cellMoreItems(v: TableEditing): MenuItem[] {
		const f = v.focusedCell();
		if (!f) return [];
		return [
			{
				label: t("addRowAbove"),
				icon: ICONS.addRow,
				hint: "Opt+Up",
				onPick: () => v.insertRow(f.r),
			},
			{
				label: t("addColLeft"),
				icon: ICONS.addCol,
				hint: "Opt+Left",
				onPick: () => v.insertColumn(f.c),
			},
			{
				label: t("addRowBelow"),
				icon: ICONS.addRow,
				hint: "Opt+Down",
				onPick: () => v.insertRow(f.r + 1),
			},
			{
				label: t("addColRight"),
				icon: ICONS.addCol,
				hint: "Opt+Right",
				onPick: () => v.insertColumn(f.c + 1),
			},
			{ label: t("sortAsc"), onPick: () => v.sortColumn(f.c, "asc") },
			{ label: t("sortDesc"), onPick: () => v.sortColumn(f.c, "desc") },
			{ label: t("clearCell"), icon: ICONS.eraser, onPick: () => v.clearFocusedCell() },
			{ label: t("deleteRow"), icon: ICONS.trash, onPick: () => v.deleteFocusedRow() },
			{ label: t("deleteCol"), icon: ICONS.trash, onPick: () => v.deleteFocusedColumn() },
		];
	}

	// Native color wells fire 'input' continuously; a short-lived undo
	// group collapses a whole scrub into one history entry.
	private colorTimer = 0;

	colorBurst(fn: () => void) {
		if (!this.colorTimer) this.a.store.beginGroup();
		clearTimeout(this.colorTimer);
		this.colorTimer = window.setTimeout(() => {
			this.colorTimer = 0;
			this.a.store.endGroup("color");
		}, 400);
		fn();
	}

	// Board accent well: presets plus RGB/hex fields, cleared via the
	// Default row. colorBurst keeps a scrub of picks to one undo step.
	openBoardColorPicker(anchor: HTMLElement | DOMRect) {
		if (!this.a.boardId || this.a.lockedView()) return;
		openColorPicker(anchor, {
			colors: CARD_COLORS,
			current: this.a.board()?.color,
			allowClear: true,
			onPick: (hex) => {
				const id = this.a.boardId;
				if (!id || this.a.lockedView()) return;
				this.colorBurst(() =>
					this.a.store.dispatch({ type: "board.patch", id, patch: { color: hex } }),
				);
			},
		});
	}

	setColor(color: string | undefined) {
		this.colorBurst(() => {
			const actions: Action[] = this.a.selection.selectedEls().map((e) => {
				// A swatch's colour is its content: el.color never renders.
				const c = swatchDoc(e);
				return c
					? {
							type: "element.patch" as const,
							id: e.id,
							patch: { content: { swatch: { ...c, color: color ?? DEFAULT_SWATCH } } },
						}
					: { type: "element.patch" as const, id: e.id, patch: { color } };
			});
			if (actions.length) this.a.store.dispatch({ type: "batch", actions });
		});
	}

	titleTool(el: Element) {
		if (el.type === "todo") {
			const c = todoDoc(el);
			if (c) {
				this.a.store.dispatch({
					type: "element.patch",
					id: el.id,
					patch: { content: { todo: { ...c, showTitle: !c.showTitle } } },
				});
			}
			return;
		}
		if (el.type === "heading") {
			const c = headingDoc(el);
			if (c) {
				this.a.store.dispatch({
					type: "element.patch",
					id: el.id,
					patch: { content: { heading: { ...c, level: c.level === 1 ? 2 : 1 } } },
				});
			}
			return;
		}
		if (el.type === "table") {
			this.a.editing.beginEdit(el.id, undefined, "title");
			return;
		}
		this.a.editing.beginEdit(el.id);
	}

	moreItems(sel: Element[]): MenuItem[] {
		const items: MenuItem[] = [];
		const only = sel.length === 1 ? sel[0] : undefined;
		// An anchored comment renders only as a pin: lock/z-order/file are
		// no-ops, so the menu offers just the detach back to a free card.
		if (only && only.type === "comment" && only.anchorId !== undefined) {
			const el = only;
			return [
				{
					label: t("detachComment"),
					icon: ICONS.comment,
					onPick: () => {
						const r = this.a.layer.rectOf(el);
						this.a.store.dispatch({
							type: "element.patch",
							id: el.id,
							patch: { anchorId: undefined, x: Math.round(r.x + r.w + 12), y: Math.round(r.y) },
						});
					},
				},
			];
		}
		if (sel.length > 1)
			items.push({
				label: t("connectLines"),
				icon: ICONS.line,
				onPick: () => this.a.cardops.connectSel(),
			});
		if (only) {
			const el = only;
			const c = el.content;
			if (("link" in c && c.link.url) || ("embed" in c && c.embed.url)) {
				const url = "link" in c ? c.link.url : "embed" in c ? c.embed.url : "";
				items.push({
					label: t("copyLink"),
					icon: ICONS.copy,
					onPick: () => void copyTextToClipboard(url),
				});
			}
			if ("image" in c) {
				items.push(
					{ label: t("copyImage"), icon: ICONS.copy, onPick: () => void this.copyImage(el) },
					{
						label: t("downloadOriginal"),
						icon: ICONS.download,
						onPick: () => void downloadBlobRef(c.image.blobRef, c.image.name || "image"),
					},
					{
						label: t("replaceImage"),
						icon: ICONS.image,
						onPick: () => this.a.ingest.replaceImage(el),
					},
					{
						label: t("cropToGrid"),
						icon: ICONS.crop,
						onPick: () => void this.a.ingest.cropImageToGrid(el),
					},
				);
			}
			if ("file" in c) {
				items.push(
					{
						label: t("downloadFile"),
						icon: ICONS.download,
						onPick: () => void downloadBlobRef(c.file.blobRef, c.file.name),
					},
					{
						label: t("openFile"),
						icon: ICONS.ext,
						// window.open inside .then is popup-blocked: open the blank
						// window inside the gesture, then navigate it to the blob
						// URL ('noopener' would return a null handle here).
						onPick: () => {
							const w = window.open("", "_blank");
							void getBlob(c.file.blobRef).then(async (blob) => {
								// Legacy stores may predate type neutralization: a
								// script-capable blob downloads instead of rendering
								// as an active same-origin document.
								const ft = blob?.type.toLowerCase() ?? "";
								if (
									blob &&
									(ft === "text/html" || ft === "image/svg+xml" || ft === "application/xhtml+xml")
								) {
									w?.close();
									await downloadBlobRef(c.file.blobRef, c.file.name);
									return;
								}
								const u = blob ? await blobUrl(c.file.blobRef) : null;
								if (u && w) w.location.href = u;
								else w?.close();
							});
						},
					},
				);
			}
			if ("note" in c) {
				items.push({
					label: t("convertToDocument"),
					icon: ICONS.document,
					onPick: () => this.a.converts.convertToDocument(el),
				});
			}
			if ("table" in c) {
				items.push({
					label: t("csvDownload"),
					icon: ICONS.download,
					onPick: () =>
						downloadTextFile(
							`${slugFileName(c.table.title || "table")}.csv`,
							serializeCsv(c.table.cells),
							"text/csv",
						),
				});
			}
			if (el.syncGroup) {
				items.push({
					label: t("unlinkCopy"),
					icon: ICONS.unlink,
					onPick: () =>
						this.a.store.dispatch({
							type: "element.patch",
							id: el.id,
							patch: { syncGroup: undefined },
						}),
				});
			}
			if ("document" in c) {
				items.push({
					label: t("convertToNote"),
					icon: ICONS.note,
					onPick: () => this.a.converts.convertToNote(el),
				});
			}
			if ("annotation" in c) {
				items.push(
					{
						label: t("downloadSvg"),
						icon: ICONS.download,
						onPick: () => this.a.converts.downloadAnnotation(el),
					},
					{
						label: t("convertToSketch"),
						icon: ICONS.sketch,
						onPick: () => this.a.converts.convertToSketch(el),
					},
				);
			}
			if ("boardRef" in c) {
				const ref = c.boardRef;
				items.push(
					{
						label: t("openNewTab"),
						icon: ICONS.ext,
						onPick: () => window.open(this.a.routing.boardUrl(ref), "_blank", "noopener"),
					},
					{
						label: t("copyLinkBoard"),
						icon: ICONS.copy,
						onPick: () => void copyTextToClipboard(this.a.routing.boardUrl(ref)),
					},
					{
						label: t("createShortcut"),
						icon: ICONS.board,
						onPick: () => this.a.boards.createShortcut(el),
					},
					{
						label: t("convertToTemplate"),
						icon: ICONS.template,
						onPick: () => this.a.boards.saveAsTemplate(ref),
					},
				);
			}
		}
		if (only) {
			const el = only;
			const url = new URL(this.a.routing.boardUrl(el.boardId));
			url.hash = `/b/${el.boardId}?filter_ids=${el.id}`;
			items.push({
				label: t("copyLinkCard"),
				icon: ICONS.link,
				onPick: () => void copyTextToClipboard(url.href).then(() => toast(t("copied"), "ok")),
			});
		}
		items.push({
			label: t("copyAsImage"),
			icon: ICONS.image,
			onPick: () => void this.a.exporter.copySelectionImage(),
		});
		const allLocked = sel.every((e) => e.locked);
		items.push(
			{
				label: t("lockPosition"),
				icon: ICONS.lock,
				checked: allLocked,
				onPick: () => this.a.cardops.toggleLock(!allLocked),
			},
			{
				label: t("bringToFront"),
				icon: ICONS.bringFront,
				onPick: () => this.a.cardops.zOrder("front"),
			},
			{ label: t("sendToBack"), icon: ICONS.sendBack, onPick: () => this.a.cardops.zOrder("back") },
		);
		// Keyboard/discoverability parity for the Opt+` filing shortcut.
		if (this.a.selection.movableCards().length) {
			items.push({
				label: t("sendToUnsorted"),
				icon: ICONS.inbox,
				onPick: () => this.a.panels.fileToUnsorted(),
			});
		}
		if (only) {
			items.push({
				label: t("cardEdited").replace("{t}", relTime(only.modifiedAt)),
				info: true,
				onPick: () => {},
			});
		}
		return items;
	}

	// Image card -> OS clipboard. Chrome only accepts png on
	// clipboard.write, so other formats go through a canvas re-encode.
	// An <img> element decodes what createImageBitmap cannot (svgs
	// without intrinsic size); the stored natW/natH sizes the canvas.
	private async copyImage(el: Element) {
		try {
			const c = "image" in el.content ? el.content.image : null;
			const blob = c ? await imageBlob(c.blobRef) : undefined;
			if (!blob || !c || typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
				toast(t("copyFail"), "err");
				return;
			}
			let out = blob;
			if (blob.type !== "image/png") {
				const url = URL.createObjectURL(blob);
				try {
					const img = new Image();
					img.src = url;
					await img.decode();
					const cv = document.createElement("canvas");
					cv.width = c.natW || img.naturalWidth || 300;
					cv.height = c.natH || img.naturalHeight || 150;
					ctx2d(cv).drawImage(img, 0, 0, cv.width, cv.height);
					const png = await canvasBlob(cv, true);
					if (!png) {
						toast(t("copyFail"), "err");
						return;
					}
					out = png;
				} finally {
					URL.revokeObjectURL(url);
				}
			}
			await navigator.clipboard.write([new ClipboardItem({ "image/png": out })]);
			toast(t("copied"), "ok");
		} catch {
			toast(t("copyFail"), "err");
		}
	}
}
