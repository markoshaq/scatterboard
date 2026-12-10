import type { CmdCtx } from "./cmdctx";
import { fail, vBoardId, vBoolOpt, vId, vObj, vStr } from "./validate";

function checkKeys(o: Record<string, unknown>, allowed: Set<string>) {
	for (const k of Object.keys(o)) {
		if (!allowed.has(k)) fail("bad_field", `unknown field ${k}`);
	}
}

export function boards({ doc }: CmdCtx) {
	return () =>
		Object.values(doc().boards).map((b) => ({
			id: b.id,
			title: b.title,
			parentId: b.parentId,
			icon: b.icon,
			color: b.color,
			grid: b.grid,
			position: b.position,
			presentOpts: b.presentOpts,
		}));
}

export function openBoard({ app, doc }: CmdCtx, params: unknown) {
	if (params !== null && typeof params === "object")
		checkKeys(vObj(params, "params"), new Set(["id"]));
	const id = vBoardId(
		doc(),
		params !== null && typeof params === "object" ? vObj(params, "params").id : params,
	);
	return () => {
		app.routing.openBoard(id);
		return { ok: true };
	};
}

export function state({ app }: CmdCtx) {
	return () => {
		const vp = app.vp;
		return {
			boardId: app.boardId,
			selection: [...app.sel],
			view: { x: (vp.vw / 2 - vp.x) / vp.z, y: (vp.vh / 2 - vp.y) / vp.z, z: vp.z },
			presenting: app.presenting,
			locked: app.lockedView(),
			connected: app.agentConnected,
		};
	};
}

export function labels({ doc }: CmdCtx, params: unknown) {
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["boardId"]));
	const bid = o.boardId === undefined ? null : vBoardId(doc(), o.boardId);
	return () =>
		Object.values(doc().labels)
			.filter((l) => bid === null || l.boardId === bid)
			.map((l) => ({ ...l }));
}

export function search({ doc, requireBoard }: CmdCtx, params: unknown) {
	const o = vObj(params, "params");
	checkKeys(o, new Set(["query", "boardId", "all"]));
	const q = vStr(o.query, "query", 2048);
	const all = vBoolOpt(o.all, "all") ?? false;
	const bid = o.boardId === undefined ? null : vBoardId(doc(), o.boardId);
	return async () => {
		const { searchBoard } = await import("../ui/search");
		const boards = all ? Object.keys(doc().boards) : [bid ?? requireBoard()];
		return boards.flatMap((b) => searchBoard(doc(), b, q));
	};
}

export function elements({ doc, requireBoard, elView }: CmdCtx, params: unknown) {
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["boardId"]));
	const bid = o.boardId === undefined ? requireBoard() : vBoardId(doc(), o.boardId);
	return () =>
		Object.values(doc().elements)
			.filter((e) => e.boardId === bid)
			.map(elView);
}

export function get({ doc, elView }: CmdCtx, params: unknown) {
	const o = vObj(params, "params");
	checkKeys(o, new Set(["id"]));
	const id = vId(o.id, "id");
	return () => {
		const el = doc().elements[id];
		return el ? elView(el) : null;
	};
}
