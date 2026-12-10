import {
	createSnapshot,
	deleteSnapshot as deleteSnapshotRecord,
	listSnapshots,
	readSnapshot,
} from "../persist/snapshots";
import { migrateDoc, survivingBoard } from "../state/schema";
import { builtinTemplates, instantiateActions, snapshotTemplate } from "../state/templates";
import type { CmdCtx } from "./cmdctx";
import { fail, vBoardId, vId, vNumOpt, vObj, vStrOpt } from "./validate";

function checkKeys(o: Record<string, unknown>, allowed: Set<string>) {
	for (const k of Object.keys(o)) {
		if (!allowed.has(k)) fail("bad_field", `unknown field ${k}`);
	}
}

export function templates({ doc }: CmdCtx) {
	return () => [
		...builtinTemplates().map((t) => ({
			id: t.id,
			name: t.name,
			builtin: true,
			elements: t.elements.length,
		})),
		...Object.values(doc().templates).map((t) => ({
			id: t.id,
			name: t.name,
			builtin: false,
			elements: t.elements.length,
		})),
	];
}

export function instantiate({ app, doc, dispatch, guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["id", "boardId", "x", "y"]));
	const id = vId(o.id, "id");
	const tpl = builtinTemplates().find((t) => t.id === id) ?? doc().templates[id];
	if (!tpl) fail("not_found", `no template ${id}`);
	const hostId =
		o.boardId === undefined ? app.boardId : o.boardId === null ? null : vBoardId(doc(), o.boardId);
	const center = app.vp.toBoard(app.vp.vw / 2, app.vp.vh / 2);
	const at = { x: vNumOpt(o.x, "x") ?? center.x, y: vNumOpt(o.y, "y") ?? center.y };
	return () => {
		guard();
		const { actions, boardId, cardId } = instantiateActions(doc(), tpl, hostId, at);
		dispatch({ type: "batch", actions });
		if (hostId === null) app.routing.openBoard(boardId);
		return { boardId, cardId };
	};
}

export function saveTemplate({ doc, dispatch, guard, requireBoard }: CmdCtx, params: unknown) {
	guard();
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["boardId", "name"]));
	const bid = o.boardId === undefined ? requireBoard() : vBoardId(doc(), o.boardId);
	const name = vStrOpt(o.name, "name", 256) ?? "";
	return () => {
		guard();
		const tpl = snapshotTemplate(doc(), bid, name);
		if (!tpl) fail("no_board", "no such board");
		dispatch({ type: "template.create", tpl });
		return { id: tpl.id, name: tpl.name };
	};
}

export function snapshots(_ctx: CmdCtx, params: unknown) {
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["id"]));
	const id = o.id === undefined ? null : vId(o.id, "id");
	return async () => {
		if (id === null) return listSnapshots();
		const w = await readSnapshot(id).catch(() => null);
		if (!w) fail("not_found", `no snapshot ${id}`);
		const sd = migrateDoc(w.doc);
		// Browse view: enough to pick a board for restoreSnapshot.
		return {
			boards: Object.values(sd.boards).map((b) => ({
				id: b.id,
				title: b.title,
				parentId: b.parentId,
			})),
			elements: Object.values(sd.elements).map((e) => ({
				id: e.id,
				type: e.type,
				boardId: e.boardId,
				parentId: e.parentId,
			})),
		};
	};
}

export function saveSnapshot({ app, doc, guard }: CmdCtx, params: unknown) {
	guard();
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["name"]));
	const name = vStrOpt(o.name, "name", 256);
	return async () => {
		guard();
		const { fmtDate } = await import("../locale");
		const meta = await createSnapshot(doc(), app.prefs, name ?? fmtDate(Date.now()), false);
		return { id: meta.id, name: meta.name, createdAt: meta.createdAt };
	};
}

export function deleteSnapshot({ guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["id"]));
	const id = vId(o.id, "id");
	return async () => {
		guard();
		await deleteSnapshotRecord(id);
		return { ok: true };
	};
}

export function restoreSnapshot({ app, doc, dispatch, guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["id", "boardId", "hostId"]));
	const id = vId(o.id, "id");
	const snapBoard = vStrOpt(o.boardId, "boardId");
	const hostId = o.hostId === undefined ? undefined : vBoardId(doc(), o.hostId);
	return async () => {
		guard();
		const w = await readSnapshot(id).catch(() => null);
		if (!w) fail("not_found", `no snapshot ${id}`);
		const sd = migrateDoc(w.doc);
		const rootId = snapBoard ?? survivingBoard(sd) ?? "";
		if (!sd.boards[rootId]) fail("not_found", `no board ${rootId} in snapshot`);
		const host = hostId ?? survivingBoard(doc(), undefined, app.boardId);
		if (!host) fail("not_found", "no host board to attach to");
		// Browse-style restore: the snapshot board lands as a new
		// sub-board (undoable), never a whole-workspace replace.
		const { restoreSnapshotBoardActions } = await import("../ui/snapbrowse");
		const res = restoreSnapshotBoardActions(doc(), sd, rootId, host);
		if (!res) fail("restore", "snapshot restore failed");
		dispatch({ type: "batch", actions: res.actions });
		app.routing.openBoard(res.boardId);
		return { boardId: res.boardId };
	};
}
