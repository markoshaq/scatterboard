import type { App } from "../app";
import { unionRect } from "../canvas/hit";
import { type Rect, Viewport } from "../canvas/viewport";
import { CardsLayer } from "../cards/layer";
import type { CardEvents } from "../cards/note";
import { downloadTextFile } from "../draw/strokes";
import { exportBoard, importActions, parseBoardExport } from "../export/boardio";
import type { FallbackCard, ShotBackdrop, ShotSpec } from "../export/boardpng";
import { dedupFileName, downloadBlob, slugFileName } from "../export/download";
import { boardItems, toMarkdown, toPlain, toWordHtml } from "../export/linear";
import { openExportMenu } from "../export/menu";
import type { ZipEntry } from "../export/zip";
import { getBlob } from "../persist/blobs";
import {
	blobRefOf,
	type Element,
	type ID,
	lineDoc,
	survivingBoard,
	UNSORTED,
} from "../state/schema";
import { t } from "../strings";
import { ChipsLayer } from "../ui/chips";
import { busy, toast } from "../ui/toast";
import { must } from "../util";

// Card events for the offscreen CardsLayer used by board raster export:
// real handlers all reach back into the live layer/app, so exports use
// silent stubs instead.
const SHOT_EVENTS: CardEvents = {
	onTextInput: () => {},
	onContent: () => {},
	onMeasure: () => {},
	onResizeHandle: () => {},
	onEditEnd: () => {},
	onLinkPopup: () => {},
	onEditField: () => {},
	onCellFocus: () => {},
};

export class BoardExport {
	constructor(private a: App) {}

	exportSubs = false;
	// Export-menu overrides; null backdrop follows the board's grid pref.
	exportBackdrop: ShotBackdrop | null = null;
	exportScale = 2;

	// --- export ---

	openExportMenu(anchor: HTMLElement) {
		if (!this.a.boardId) return;
		openExportMenu(anchor, {
			hasMedia: () => this.boardMedia(undefined, this.exportSubs).length > 0,
			scope: () => this.exportSubs,
			onScope: (subs) => {
				this.exportSubs = subs;
			},
			backdrop: () => this.exportBackdrop ?? ((this.a.board()?.grid ?? true) ? "dots" : "plain"),
			onBackdrop: (b) => {
				this.exportBackdrop = b;
			},
			scale: () => this.exportScale,
			onScale: (s) => {
				this.exportScale = s;
			},
			onPng: () => void this.exportPng(),
			onPdf: () => void this.exportPdf(),
			onDoc: (kind) => this.exportLinear(kind),
			onFiles: () => void this.exportFilesZip(),
			onJson: () => this.exportJson(),
		});
	}

	exportFileBase(): string {
		return slugFileName(this.a.board()?.title ?? "board");
	}

	// Image/file elements on the given board (not filed to unsorted).
	// Column members count: they sit on the canvas. With `subs`, media
	// from every sub-board in the tree is included too.
	boardMedia(boardId: ID | null = this.a.boardId, subs = false): Element[] {
		const ids = subs && boardId ? this.subtreeBoards(boardId) : new Set(boardId ? [boardId] : []);
		return Object.values(this.a.doc.elements).filter(
			(e) => ids.has(e.boardId) && e.parentId !== UNSORTED && blobRefOf(e) !== null,
		);
	}

	// All board ids in the subtree rooted at `rootId` (inclusive).
	private subtreeBoards(rootId: ID): Set<ID> {
		const ids = new Set<ID>([rootId]);
		const queue = [rootId];
		while (queue.length) {
			const bid = must(queue.shift());
			for (const b of Object.values(this.a.doc.boards)) {
				if (b.parentId === bid && !ids.has(b.id)) {
					ids.add(b.id);
					queue.push(b.id);
				}
			}
		}
		return ids;
	}

	// Render the board (or, with `only`, just the picked cards) to an
	// offscreen canvas at `scale` (css px per board unit). Cards are
	// rasterized via an svg foreignObject snapshot when the engine
	// allows it; otherwise a simple canvas pass draws card rects + text
	// (see export/boardpng.ts).
	async boardRaster(
		scale: number,
		region?: Rect,
		only?: Set<ID>,
		backdrop?: ShotBackdrop,
	): Promise<HTMLCanvasElement | null> {
		const boardId = this.a.boardId;
		if (!boardId) return null;
		this.a.editing.endEdit();
		const inLimit = (e: Element) =>
			!only || only.has(e.id) || (e.anchorId !== undefined && only.has(e.anchorId));
		// Members cannot mount standalone: pull their parent chain into
		// the mount set so the member renders inside its column, while the
		// crop still bounds to the picked set alone.
		const mountIds = only ? new Set(only) : null;
		if (only && mountIds) {
			for (const id of only) {
				for (
					let p = this.a.doc.elements[id]?.parentId;
					p && p !== UNSORTED;
					p = this.a.doc.elements[p]?.parentId ?? null
				) {
					mountIds.add(p);
				}
			}
		}
		const inShot = (e: Element) => inLimit(e) || mountIds?.has(e.id) === true;
		const boundEls = this.a.layer.elements().filter(inLimit);
		if (only) {
			// Members are not in elements(): the crop still needs their rects.
			for (const id of only) {
				const e = this.a.doc.elements[id];
				if (e && !boundEls.includes(e)) boundEls.push(e);
			}
		}
		const u = unionRect(boundEls.map((e) => this.a.layer.rectOf(e)));
		const pad = 80;
		// An explicit region crops exactly; otherwise the bounds cover
		// every card plus padding (or a default 800x600 for empty boards).
		const bounds: Rect = region
			? { ...region }
			: u
				? { x: u.x - pad, y: u.y - pad, w: u.w + pad * 2, h: u.h + pad * 2 }
				: { x: 0, y: 0, w: 800, h: 600 };

		// The live layer culls off-screen cards, so mount a second layer
		// covering the full bounds in a hidden staging node.
		const fvp = new Viewport();
		fvp.vw = bounds.w;
		fvp.vh = bounds.h;
		fvp.x = -bounds.x;
		fvp.y = -bounds.y;
		fvp.z = 1;
		const off = new CardsLayer(this.a.doc, fvp, SHOT_EVENTS, () => this.a.store.rev);
		off.boardId = boardId;
		off.limit = mountIds;
		const stage = document.createElement("div");
		stage.style.cssText =
			"position:fixed;left:-100000px;top:0;width:0;height:0;overflow:visible;pointer-events:none";
		stage.appendChild(off.node);
		document.body.appendChild(stage);
		off.sync(new Set(), null, true);
		// Selection shots keep a line when it was picked itself or when
		// both card endpoints came along.
		const lines = only
			? this.a.resolvedLines().filter((l) => {
					if (only.has(l.el.id)) return true;
					const c = lineDoc(l.el);
					return !!c?.from.el && !!c.to.el && only.has(c.from.el) && only.has(c.to.el);
				})
			: this.a.resolvedLines();
		// Member-attached lines re-stroke inside their column's svg on the
		// live layer; without the same pass here the canvas stroke stays
		// hidden under the column's opaque body in the flattened shot.
		this.a.overlays.syncColumnLines(lines, off);
		let dom: HTMLElement;
		try {
			const { buildShotDom, inlineBlobImages, settleImages, ensureShotFonts } = await import(
				"../export/boardpng"
			);
			// A board switch mid-export would mix two boards into one shot:
			// bail at every await boundary.
			if (this.a.boardId !== boardId) return null;
			await ensureShotFonts();
			await settleImages(off.node);
			if (this.a.boardId !== boardId) return null;

			// Live overlays are already synced for the whole board (labels,
			// pins, annotations); chips and label pills are viewport-culled,
			// so the throwaway chip layer and an all-lines pill sync cover
			// every card instead. Seated pins/anno svgs live inside .cards:
			// park them in their hosts so the clone sees them, then re-seat
			// after the snapshot.
			const chips = new ChipsLayer(this.a.doc, { onChip: () => {} });
			chips.sync(this.a.overlays.chipTargets(true, off));
			this.a.overlays.anno.sync(this.a.overlays.annoItems(true).filter((i) => inShot(i.el)));
			this.a.overlays.pins.sync(
				this.a.overlays.pinItems(off, true).map((p) => ({ ...p, seat: null })),
			);
			this.a.overlays.syncLabelPills(lines, true);
			dom = buildShotDom(
				off.node,
				[
					this.a.overlays.anno.node,
					this.a.overlays.pins.node,
					this.a.overlays.labelHost,
					chips.node,
				],
				bounds,
				(id) => this.a.doc.elements[id]?.z,
			);
			await inlineBlobImages(dom);
			if (this.a.boardId !== boardId) return null;
		} finally {
			off.destroy();
			stage.remove();
			this.a.overlays.syncAnno();
			this.a.overlays.syncPins();
			this.a.overlays.syncLabelPills(this.a.resolvedLines());
		}

		const spec: ShotSpec = {
			bounds,
			backdrop: backdrop ?? ((this.a.board()?.grid ?? true) ? "dots" : "plain"),
			lines,
			dom,
			cards: this.a.layer
				.elements()
				.filter(
					(e) =>
						e.type !== "line" && e.type !== "annotation" && e.anchorId === undefined && inShot(e),
				)
				.map(
					(e): FallbackCard => ({
						rect: this.a.layer.rectOf(e),
						label: this.a.panels.snippetFor(e),
						color: e.color,
					}),
				),
			annotations: this.a.layer.elements().filter((e) => e.type === "annotation" && inShot(e)),
			pins: this.a.layer
				.elements()
				.filter((e) => e.type === "comment" && e.anchorId !== undefined && inShot(e))
				.map((e) => this.a.layer.rectOf(e)),
		};
		try {
			const { renderBoardShot } = await import("../export/boardpng");
			if (this.a.boardId !== boardId) return null;
			const cv = await renderBoardShot(spec, scale);
			return this.a.boardId === boardId ? cv : null;
		} catch {
			return null;
		}
	}

	// Shared raster path for the Export menu and the agent snapshot
	// command: opens the board first when the caller targets another one.
	async snapshotPng(
		boardId?: ID,
		region?: Rect,
		scale = 2,
		backdrop?: ShotBackdrop,
	): Promise<Blob | null> {
		if (boardId && boardId !== this.a.boardId) this.a.routing.openBoard(boardId);
		// openBoard no-ops on a missing id: without this check the raster
		// would silently shoot the board already open.
		if (boardId && this.a.boardId !== boardId) return null;
		const cv = await this.boardRaster(scale, region, undefined, backdrop);
		if (!cv) return null;
		const { toBlob } = await import("../export/boardpng");
		return toBlob(cv, "image/png");
	}

	// Card menu 'Copy as image': rasterize just the selection (column
	// members ride along inside their column) and put a png on the OS
	// clipboard.
	async copySelectionImage() {
		const set = this.a.clipboard.copySet();
		if (!set.length) return;
		const done = busy(t("copyBusy"));
		try {
			const cv = await this.boardRaster(2, undefined, new Set(set.map((e) => e.id)));
			const { toBlob } = await import("../export/boardpng");
			const blob = cv && (await toBlob(cv, "image/png"));
			if (!blob || typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
				toast(t("copyFail"), "err");
				return;
			}
			await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
			toast(t("copied"), "ok");
		} catch {
			toast(t("copyFail"), "err");
		} finally {
			done();
		}
	}

	async exportPng() {
		const done = busy(t("exBusy"));
		try {
			const blob = await this.snapshotPng(
				undefined,
				undefined,
				this.exportScale,
				this.exportBackdrop ?? undefined,
			);
			if (!blob) {
				toast(t("exFail"), "err");
				return;
			}
			downloadBlob(`${this.exportFileBase()}.png`, blob);
			toast(t("exDone"), "ok");
			this.a.saver.markExported();
		} finally {
			done();
		}
	}

	async exportPdf() {
		const done = busy(t("exBusy"));
		try {
			// JPEG has no alpha: a transparent backdrop degrades to plain.
			const backdrop =
				this.exportBackdrop === "none" ? "plain" : (this.exportBackdrop ?? undefined);
			const cv = await this.boardRaster(this.exportScale, undefined, undefined, backdrop);
			const { toBlob } = await import("../export/boardpng");
			const blob = cv && (await toBlob(cv, "image/jpeg", 0.95));
			if (!cv || !blob) {
				toast(t("exFail"), "err");
				return;
			}
			const jpeg = new Uint8Array(await blob.arrayBuffer());
			const { jpegToPdf } = await import("../export/pdf");
			// Page sized to the raster's aspect: board units at 96dpi -> pt.
			const pdf = jpegToPdf(
				jpeg,
				cv.width,
				cv.height,
				(cv.width / this.exportScale) * 0.75,
				(cv.height / this.exportScale) * 0.75,
			);
			downloadBlob(`${this.exportFileBase()}.pdf`, pdf);
			toast(t("exDone"), "ok");
			this.a.saver.markExported();
		} finally {
			done();
		}
	}

	async exportLinear(kind: "doc" | "md" | "txt") {
		if (!this.a.boardId) return;
		this.a.editing.endEdit();
		const title = this.a.board()?.title ?? "";
		const items = boardItems(this.a.doc, this.a.boardId, this.exportSubs);
		const base = this.exportFileBase();
		if (kind === "md") downloadTextFile(`${base}.md`, toMarkdown(title, items), "text/markdown");
		else if (kind === "txt") downloadTextFile(`${base}.txt`, toPlain(title, items));
		else downloadTextFile(`${base}.doc`, toWordHtml(title, items), "application/msword");
		toast(t("exDone"), "ok");
		this.a.saver.markExported();
	}

	// The export menu wraps this in a download; the agent surface calls
	// it directly. Missing/dead blobs are skipped. With `subs`, media
	// from every sub-board in the tree is included too.
	async mediaZip(boardId: ID, subs = false): Promise<Blob | null> {
		const els = this.boardMedia(boardId, subs);
		if (!els.length) return null;
		const entries: ZipEntry[] = [];
		const used = new Set<string>();
		for (const el of els) {
			const ref = blobRefOf(el);
			if (!ref) continue;
			const blob = await getBlob(ref).catch(() => undefined);
			if (!blob) continue;
			// Stored names become zip paths: strip separators so a hostile
			// or odd file name can't forge directories inside the archive.
			const stored = (
				"image" in el.content
					? el.content.image.name
					: "file" in el.content
						? el.content.file.name
						: ""
			).replace(/[\\/]/g, "");
			const name = dedupFileName(
				stored || (el.type === "image" ? `image-${el.id}.png` : `file-${el.id}`),
				used,
			);
			try {
				entries.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
			} catch {
				return null;
			}
		}
		if (!entries.length) return null;
		const { zipStore } = await import("../export/zip");
		return zipStore(entries);
	}

	async exportFilesZip() {
		if (!this.a.boardId) return;
		const done = busy(t("exBusy"));
		try {
			const blob = await this.mediaZip(this.a.boardId, this.exportSubs);
			if (!blob) {
				toast(t("exFail"), "err");
				return;
			}
			downloadBlob(`${this.exportFileBase()}-files.zip`, blob);
			toast(t("exDone"), "ok");
			this.a.saver.markExported();
		} finally {
			done();
		}
	}

	async exportJson() {
		if (!this.a.boardId) return;
		// Commit any open edit session first: PNG/PDF/linear all do this,
		// and a mid-edit export would serialize pre-edit content.
		this.a.editing.endEdit();
		const text = exportBoard(this.a.doc, this.a.boardId);
		if (!text) {
			toast(t("exFail"), "err");
			return;
		}
		downloadTextFile(`${this.exportFileBase()}.json`, text, "application/json");
		toast(t("exDone"), "ok");
		this.a.saver.markExported();
	}

	importJson() {
		if (this.a.lockedView()) return;
		const input = document.createElement("input");
		input.type = "file";
		input.name = "import-json";
		input.accept = ".json,application/json";
		input.addEventListener("change", () => {
			const file = input.files?.[0];
			if (!file) return;
			void (async () => {
				const done = busy(t("exImportBusy"));
				try {
					const boardId = this.importBoardText(await file.text());
					toast(boardId ? t("exImportDone") : t("exImportFail"), boardId ? "ok" : "err");
				} catch {
					toast(t("exImportFail"), "err");
				} finally {
					done();
				}
			})();
		});
		input.click();
	}

	// Parse a board export, re-id it under the surviving host board,
	// dispatch as one undoable batch and open the imported root. Shared
	// by the file picker above and the agent import command. Returns
	// the new root board id, or null when the payload can't be placed.
	importBoardText(text: string, hostId?: ID | null): ID | null {
		const data = parseBoardExport(text);
		// Imported boards attach under Home; shared surviving-board
		// policy falls back to the doc root or the current board.
		const host = hostId ?? survivingBoard(this.a.doc, undefined, this.a.boardId);
		const res = data && host ? importActions(this.a.doc, data, host) : null;
		if (!res) return null;
		this.a.store.dispatch({ type: "batch", actions: res.actions });
		this.a.routing.openBoard(res.boardId);
		return res.boardId;
	}
}
