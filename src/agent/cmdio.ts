import { autoTitled } from "../app/editing";
import { exportBoard as exportBoardJson, importActions, parseBoardExport } from "../export/boardio";
import { boardItems, toMarkdown, toPlain, toWordHtml } from "../export/linear";
import {
	createFile,
	createImage,
	type Element,
	embedDoc,
	linkDoc,
	survivingBoard,
	tableDoc,
	uid,
} from "../state/schema";
import { mergeContent } from "./build";
import type { CmdCtx } from "./cmdctx";
import {
	fail,
	vBoardId,
	vBoolOpt,
	vElId,
	vEnum,
	vNum,
	vNumOpt,
	vObj,
	vParentId,
	vStr,
	vStrOpt,
} from "./validate";

const EXPORT_FORMATS = new Set(["png", "pdf", "md", "txt", "doc", "json", "zip", "csv"]);

// Upload payloads arrive as raw base64 or a base64 data URL. Anything
// else fails loudly rather than producing a corrupt blob.
function b64ToBlob(s: string, mime?: string): Blob {
	const m = /^data:([^;,]*);base64,(.*)$/s.exec(s);
	const type = m?.[1] || mime || "application/octet-stream";
	const b64 = (m ? m[2]! : s).replace(/\s/g, "");
	if (!b64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64))
		fail("bad_field", "data must be base64 or a base64 data URL");
	const bin = atob(b64);
	const bytes = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return new Blob([bytes], { type });
}

async function blobToDataUrl(blob: Blob): Promise<string> {
	const bytes = new Uint8Array(await blob.arrayBuffer());
	let bin = "";
	for (let i = 0; i < bytes.length; i += 0x8000)
		bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return `data:${blob.type || "image/png"};base64,${btoa(bin)}`;
}

function checkKeys(o: Record<string, unknown>, allowed: Set<string>) {
	for (const k of Object.keys(o)) {
		if (!allowed.has(k)) fail("bad_field", `unknown field ${k}`);
	}
}

export function snapshot({ app, doc, requireBoard }: CmdCtx, params: unknown) {
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["boardId", "x", "y", "w", "h", "scale"]));
	const bid = o.boardId === undefined ? requireBoard() : vBoardId(doc(), o.boardId);
	const region =
		o.x !== undefined || o.y !== undefined || o.w !== undefined || o.h !== undefined
			? { x: vNum(o.x, "x"), y: vNum(o.y, "y"), w: vNum(o.w, "w"), h: vNum(o.h, "h") }
			: undefined;
	if (region && (region.w <= 0 || region.h <= 0)) fail("bad_field", "region w/h must be positive");
	const scale = Math.min(4, Math.max(0.1, vNumOpt(o.scale, "scale") ?? 2));
	// Canvas caps around 32k px per side; refuse early rather than
	// crash the tab allocating a huge raster.
	if (region && Math.max(region.w, region.h) * scale > 16384) {
		fail("too_large", "region exceeds the canvas limit");
	}
	return async () => {
		const blob = await app.exporter.snapshotPng(bid, region, scale);
		if (!blob) fail("snapshot", "board snapshot failed");
		return { dataUrl: await blobToDataUrl(blob) };
	};
}

export function upload({ app, doc, dispatch, guard, requireBoard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["data", "name", "mime", "boardId", "parentId", "x", "y", "caption"]));
	const data = vStr(o.data, "data", 48 * 1024 * 1024);
	const name = vStrOpt(o.name, "name", 512);
	const mime = vStrOpt(o.mime, "mime", 128);
	const boardId = o.boardId === undefined ? requireBoard() : vBoardId(doc(), o.boardId);
	const parentId = o.parentId === undefined ? null : vParentId(doc(), o.parentId, boardId);
	const center = app.vp.toBoard(app.vp.vw / 2, app.vp.vh / 2);
	const x = Math.round(vNumOpt(o.x, "x") ?? center.x);
	const y = Math.round(vNumOpt(o.y, "y") ?? center.y);
	const caption = vStrOpt(o.caption, "caption");
	return async () => {
		guard();
		const blob = b64ToBlob(data, mime);
		let el: Element | null = null;
		if (blob.type.startsWith("image/")) {
			try {
				const { prepareImage } = await import("../ingest/files");
				const { blob: baked, aspect, natW, natH } = await prepareImage(blob);
				const ref = uid();
				await app.blobStore.put(ref, baked);
				el = createImage(doc(), boardId, x, y, ref, name ?? "image", aspect, natW, natH);
			} catch {
				el = null; // undecodable image falls back to a file card
			}
		}
		if (!el) {
			const ref = uid();
			// File-card blobs only ever download, but a stored html/svg
			// payload is a script vector the day anything previews it
			// inline: keep the bytes, drop the script-capable type.
			const { neutralizeScriptType } = await import("../persist/blobs");
			const safe = neutralizeScriptType(blob);
			try {
				await app.blobStore.put(ref, safe);
			} catch {
				fail("blob", "blob store rejected the upload");
			}
			el = createFile(doc(), boardId, x, y, ref, name ?? "file", safe.size, safe.type);
		}
		// The async blob work may have outlasted the target: the
		// board could be gone and the parent may have left it.
		if (!doc().boards[boardId]) fail("not_found", `no board ${boardId}`);
		el.parentId =
			parentId !== null && doc().elements[parentId]?.boardId === boardId ? parentId : null;
		app.creation.stampBoardColor(el);
		if (caption !== undefined) el.content = mergeContent(doc(), el, { caption }).content;
		dispatch({ type: "element.create", el });
		app.selection.setSelection([el.id]);
		return { id: el.id, type: el.type };
	};
}

export function exportBoard({ app, doc, requireBoard }: CmdCtx, params: unknown) {
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["format", "boardId", "subs", "hi", "id"]));
	const format = vEnum(o.format, "format", EXPORT_FORMATS);
	if (format !== "csv" && o.id !== undefined) fail("bad_field", "id only applies to csv");
	const bid = o.boardId === undefined ? requireBoard() : vBoardId(doc(), o.boardId);
	const subs = vBoolOpt(o.subs, "subs") ?? false;
	const hi = vBoolOpt(o.hi, "hi") ?? false;
	return async () => {
		const { slugFileName } = await import("../export/download");
		const base = slugFileName(doc().boards[bid]?.title ?? "board");
		if (format === "png") {
			const blob = await app.exporter.snapshotPng(bid);
			if (!blob) fail("export", "png export failed");
			return { name: `${base}.png`, mime: "image/png", dataUrl: await blobToDataUrl(blob) };
		}
		if (format === "pdf") {
			const scale = hi ? 2 : 1;
			const prev = app.boardId;
			if (bid !== prev) app.routing.openBoard(bid);
			try {
				const cv = await app.exporter.boardRaster(scale);
				const { toBlob } = await import("../export/boardpng");
				const blob = cv && (await toBlob(cv, "image/jpeg", hi ? 0.95 : 0.8));
				if (!cv || !blob) fail("export", "pdf export failed");
				const jpeg = new Uint8Array(await blob.arrayBuffer());
				const { jpegToPdf } = await import("../export/pdf");
				const pdf = jpegToPdf(
					jpeg,
					cv.width,
					cv.height,
					(cv.width / scale) * 0.75,
					(cv.height / scale) * 0.75,
				);
				return { name: `${base}.pdf`, mime: "application/pdf", dataUrl: await blobToDataUrl(pdf) };
			} finally {
				// The raster needed the target board open; leave the user
				// on the board they were actually looking at. A board the
				// agent opened since is left alone.
				if (prev && prev !== bid && doc().boards[prev] && app.boardId === bid)
					app.routing.openBoard(prev);
			}
		}
		if (format === "md" || format === "txt" || format === "doc") {
			const title = doc().boards[bid]?.title ?? "";
			const items = boardItems(doc(), bid, subs);
			const text =
				format === "md"
					? toMarkdown(title, items)
					: format === "txt"
						? toPlain(title, items)
						: toWordHtml(title, items);
			const ext = format === "doc" ? "doc" : format;
			const mime =
				format === "md" ? "text/markdown" : format === "txt" ? "text/plain" : "application/msword";
			return { name: `${base}.${ext}`, mime, text };
		}
		if (format === "csv") {
			if (o.id === undefined) fail("bad_params", "csv export needs a table element id");
			const el = doc().elements[vElId(doc(), o.id, "id")];
			const td = el ? tableDoc(el) : null;
			if (!td) fail("bad_field", "csv export needs a table element");
			const { serializeCsv } = await import("../cards/table/csv");
			return {
				name: `${slugFileName(td.title || "table")}.csv`,
				mime: "text/csv",
				text: serializeCsv(td.cells),
			};
		}
		if (format === "json") {
			const text = exportBoardJson(doc(), bid);
			if (!text) fail("export", "json export failed");
			return { name: `${base}.json`, mime: "application/json", text };
		}
		const blob = await app.exporter.mediaZip(bid);
		if (!blob) fail("export", "board has no media to zip");
		return {
			name: `${base}-files.zip`,
			mime: "application/zip",
			dataUrl: await blobToDataUrl(blob),
		};
	};
}

export function importBoard({ app, doc, dispatch, guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["data", "boardId"]));
	const data = vStr(o.data, "data", 16 * 1024 * 1024);
	const hostId = o.boardId === undefined ? null : vBoardId(doc(), o.boardId);
	return async () => {
		guard();
		const parsed = parseBoardExport(data);
		const host = hostId ?? survivingBoard(doc(), undefined, app.boardId);
		const res = parsed && host ? importActions(doc(), parsed, host) : null;
		if (!res) fail("bad_payload", "data is not a board export, or no host board exists");
		dispatch({ type: "batch", actions: res.actions });
		app.routing.openBoard(res.boardId);
		return { boardId: res.boardId };
	};
}

export function unfurl({ app, doc, dispatch, guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["id"]));
	const id = vElId(doc(), o.id, "id");
	return async () => {
		guard();
		const el = doc().elements[id];
		if (!el) fail("not_found", `no element ${id}`);
		const link = linkDoc(el);
		const embed = embedDoc(el);
		const url = link?.url ?? embed?.url;
		if (!url) fail("bad_field", "element is not a link/embed card with a url");
		// Links honour the user's online-extra pref; embeds enrich
		// without it (creating one already opted into the provider).
		if (link && app.prefs.unfurl === false)
			return { ok: false, reason: "link unfurl is disabled in settings" };
		if (!navigator.onLine) return { ok: false, reason: "offline" };
		const { fetchLinkPreview } = await import("../ui/unfurl");
		const res = await fetchLinkPreview(url);
		if (!res) return { ok: false, reason: "no preview returned" };
		if (link) {
			dispatch({
				type: "element.patch",
				id,
				patch: {
					content: {
						link: {
							...link,
							title: autoTitled(link.title, url) ? (res.title ?? link.title) : link.title,
							...(res.desc !== undefined ? { desc: res.desc } : {}),
							...(res.image !== undefined ? { image: res.image } : {}),
						},
					},
				},
			});
		} else if (embed && res.title && autoTitled(embed.title, url)) {
			dispatch({
				type: "element.patch",
				id,
				patch: { content: { embed: { ...embed, title: res.title } } },
			});
		}
		return { ok: true, title: res.title, desc: res.desc, image: res.image };
	};
}
