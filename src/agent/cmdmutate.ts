import type { Action, ElementPatch } from "../state/actions";
import { createLine, type Element, type ElementType, type LineEnd, nextZ } from "../state/schema";
import { must } from "../util";
import { buildElement, mergeContent } from "./build";
import type { CmdCtx } from "./cmdctx";
import { ELEMENT_TYPES, scrubMove } from "./vaction";
import {
	type Dict,
	fail,
	vBoardId,
	vElementPatch,
	vElId,
	vId,
	vNoParentCycle,
	vNumOpt,
	vObj,
	vStr,
} from "./validate";

// Per-type friendly content prop names accepted by create/patch.
const TYPE_PROPS: Record<string, Set<string>> = {
	note: new Set(["text", "html"]),
	heading: new Set(["text", "html", "level"]),
	todo: new Set(["title", "items", "showTitle"]),
	column: new Set(["title"]),
	board: new Set(["ref", "title"]),
	swatch: new Set(["value", "caption", "showValue"]),
	line: new Set(["from", "to", "label", "dashed", "weight", "route", "fromMarker", "toMarker"]),
	comment: new Set(["text", "items", "add", "anchor", "anchorId"]),
	link: new Set(["url", "title", "caption", "showPreview", "desc", "image"]),
	embed: new Set(["kind", "url", "title", "caption", "showPreview"]),
	image: new Set(["caption", "alt", "strokes"]),
	file: new Set([]),
	document: new Set(["title", "text", "html", "caption", "displayMode"]),
	sketch: new Set(["strokes"]),
	annotation: new Set(["strokes"]),
	table: new Set(["title", "caption", "cells", "widths"]),
};

const COMMON_PROPS = new Set([
	"x",
	"y",
	"w",
	"color",
	"parentId",
	"boardId",
	"labels",
	"reactions",
]);
const PATCH_TOP = new Set([
	"x",
	"y",
	"w",
	"z",
	"locked",
	"color",
	"anchorId",
	"boardId",
	"parentId",
	"labels",
	"reactions",
	"syncGroup",
]);

function checkKeys(o: Record<string, unknown>, allowed: Set<string>) {
	for (const k of Object.keys(o)) {
		if (!allowed.has(k)) fail("bad_field", `unknown field ${k}`);
	}
}

function checkProps(type: ElementType, p: Dict, extra: Set<string>) {
	checkKeys(p, new Set([...extra, ...(TYPE_PROPS[type] ?? [])]));
}

export function create({ app, dispatch, guard, requireBoard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	const type = vStr(o.type, "type", 32) as ElementType;
	if (!ELEMENT_TYPES.has(type)) fail("bad_type", `unknown card type ${type}`);
	const p: Dict = o.props === undefined ? { ...o } : { ...vObj(o.props, "props") };
	delete p.type;
	checkProps(type, p, COMMON_PROPS);
	const built = buildElement({ app, requireBoard }, type, p);
	return () => {
		guard();
		dispatch(built.action);
		return { id: built.id };
	};
}

export function patch({ doc, dispatch, guard, moveExtras }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	const id = vId(o.id, "id");
	const el = doc().elements[id];
	if (!el) fail("not_found", `no element ${id}`);
	const raw = o.patch === undefined ? { ...o } : { ...vObj(o.patch, "patch") };
	delete raw.id;
	const contentKeys = TYPE_PROPS[el.type] ?? new Set<string>();
	const topRaw: Dict = {};
	const contentProps: Dict = {};
	const d = doc();
	// parentId and labels must resolve against the board the
	// element ends up on, which a same-patch boardId can move.
	const targetBoard = raw.boardId === undefined ? el.boardId : vBoardId(d, raw.boardId);
	for (const [k, v] of Object.entries(raw)) {
		if (PATCH_TOP.has(k)) topRaw[k] = v;
		else if (contentKeys.has(k)) contentProps[k] = v;
		else fail("bad_field", `unknown field ${k}`);
	}
	const top = vElementPatch(d, el, topRaw, targetBoard, id);
	if (Object.keys(contentProps).length) mergeContent(d, el, contentProps);
	return () => {
		guard();
		const cur = doc().elements[id];
		if (!cur) fail("not_found", `no element ${id}`);
		const patch: ElementPatch = { ...top };
		// Re-check against the live doc: a sibling command earlier in
		// the batch may have reparented into a cycle since plan time.
		if (patch.parentId !== undefined && patch.parentId !== null) {
			vNoParentCycle(doc(), id, patch.parentId);
		}
		const extra: Action[] = [];
		if (Object.keys(contentProps).length) {
			const m = mergeContent(doc(), cur, contentProps);
			patch.content = m.content;
			if (m.top) Object.assign(patch, m.top);
			if (m.extra) extra.push(...m.extra);
		}
		scrubMove(cur, patch, doc());
		if (patch.boardId !== undefined && patch.boardId !== cur.boardId) {
			extra.push(...moveExtras(cur, patch.boardId));
		}
		const actions: Action[] = [{ type: "element.patch", id, patch }, ...extra];
		dispatch(actions.length > 1 ? { type: "batch", actions } : must(actions[0]));
		return { ok: true };
	};
}

export function remove({ app, doc, guard }: CmdCtx, params: unknown) {
	guard();
	const id = vId(vObj(params, "params").id, "id");
	if (!doc().elements[id]) fail("not_found", `no element ${id}`);
	return () => {
		guard();
		if (!doc().elements[id]) fail("not_found", `no element ${id}`);
		app.selection.setSelection([id]);
		app.deletion.deleteSelection();
		return { ok: true };
	};
}

export function connect({ app, doc, dispatch, guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	const from = vElId(doc(), o.from, "from");
	const to = vElId(doc(), o.to, "to");
	const fa = must(doc().elements[from]);
	const ta = must(doc().elements[to]);
	// Same endpoint rules as vLineEnd on the create path: lines,
	// annotations and comments can never anchor a line end.
	const badEnd = (e: Element) =>
		e.type === "line" || e.type === "annotation" || e.type === "comment";
	if (from === to) fail("bad_field", "line endpoints must differ");
	if (badEnd(fa) || badEnd(ta))
		fail("bad_field", "an endpoint cannot be a line, annotation or comment");
	if (fa.boardId !== ta.boardId) fail("bad_field", "endpoints are on different boards");
	const opts: Dict = {};
	for (const k of Object.keys(o)) {
		if (
			k === "label" ||
			k === "dashed" ||
			k === "weight" ||
			k === "route" ||
			k === "fromMarker" ||
			k === "toMarker"
		)
			opts[k] = o[k];
		else if (k !== "from" && k !== "to") fail("bad_field", `unknown field ${k}`);
	}
	return () => {
		guard();
		const a = doc().elements[from];
		const b = doc().elements[to];
		if (!a || !b) fail("not_found", "endpoint element is gone");
		if (badEnd(a) || badEnd(b))
			fail("bad_field", "an endpoint cannot be a line, annotation or comment");
		if (a.boardId !== b.boardId) fail("bad_field", "endpoints are on different boards");
		const ra = app.layer.rectOf(a);
		const rb = app.layer.rectOf(b);
		const el = createLine(
			doc(),
			a.boardId,
			{ el: from, x: Math.round(ra.x + ra.w), y: Math.round(ra.y + ra.h / 2) },
			{ el: to, x: Math.round(rb.x), y: Math.round(rb.y + rb.h / 2) },
		);
		el.content = mergeContent(doc(), el, opts).content;
		dispatch({ type: "element.create", el });
		return { id: el.id };
	};
}

export function removeBoard({ app, doc, guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["id"]));
	const id = vBoardId(doc(), o.id);
	return () => {
		guard();
		if (!doc().boards[id]) fail("not_found", `no board ${id}`);
		app.boards.deleteBoardCascade(id);
		return { ok: true };
	};
}

export function trash({ doc }: CmdCtx) {
	return () =>
		Object.entries(doc().trash).map(([id, e]) => ({ id, deletedAt: e.deletedAt, el: e.el }));
}

export function restore({ app, doc, dispatch, guard }: CmdCtx, params: unknown) {
	guard();
	const o = vObj(params, "params");
	checkKeys(o, new Set(["id", "boardId", "x", "y"]));
	const id = vId(o.id, "id");
	if (!doc().trash[id]) fail("not_found", `no trash entry ${id}`);
	const boardId =
		o.boardId === undefined
			? (app.boardId ?? must(doc().trash[id]).el.boardId)
			: vBoardId(doc(), o.boardId);
	if (!doc().boards[boardId]) fail("not_found", `no board ${boardId}`);
	const x = vNumOpt(o.x, "x");
	const y = vNumOpt(o.y, "y");
	return () => {
		guard();
		const entry = doc().trash[id];
		if (!entry) fail("not_found", `no trash entry ${id}`);
		if (!doc().boards[boardId]) fail("not_found", `no board ${boardId}`);
		// Same fixups as the trash panel's drop-restore: dead or
		// foreign-board anchors/labels/syncGroups would hide the card.
		const el: Element = {
			...entry.el,
			boardId,
			parentId: null,
			x: Math.round(x ?? entry.el.x),
			y: Math.round(y ?? entry.el.y),
			z: nextZ(doc()),
		};
		if (el.anchorId !== undefined && doc().elements[el.anchorId]?.boardId !== boardId) {
			delete el.anchorId;
		}
		if ("line" in el.content) {
			const line = el.content.line;
			// Same fixup as the trash panel's drop-restore: an end anchored
			// to an element on another board (or still sitting in the
			// trash) becomes a free end at its stored coords.
			const fix = (end: LineEnd): LineEnd =>
				end.el !== undefined && doc().elements[end.el]?.boardId !== boardId
					? { x: end.x, y: end.y }
					: end;
			const from = fix(line.from);
			const to = fix(line.to);
			if (from !== line.from || to !== line.to) {
				el.content = { ...el.content, line: { ...line, from, to } };
			}
		}
		el.labels = el.labels.filter((l) => doc().labels[l]?.boardId === boardId);
		if (boardId !== entry.el.boardId) delete el.syncGroup;
		app.creation.stampBoardColor(el);
		dispatch({
			type: "batch",
			actions: [
				{ type: "element.create", el },
				{ type: "trash.remove", id },
			],
		});
		app.selection.setSelection([el.id]);
		return { id: el.id };
	};
}

export function emptyTrash({ doc, dispatch, guard }: CmdCtx) {
	guard();
	return () => {
		guard();
		const ids = Object.keys(doc().trash);
		if (ids.length) {
			dispatch({
				type: "batch",
				actions: ids.map((id) => ({ type: "trash.remove" as const, id })),
			});
		}
		return { removed: ids.length };
	};
}
