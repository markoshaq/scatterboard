import { resolveLine } from "../canvas/lines";
import type { Action, ElementPatch } from "../state/actions";
import { remapElements } from "../state/clone";
import { type Element, type ID, lineDoc } from "../state/schema";
import type { CmdCtx } from "./cmdctx";
import { exportBoard, importBoard, snapshot, unfurl, upload } from "./cmdio";
import {
	connect,
	create,
	emptyTrash,
	patch,
	remove,
	removeBoard,
	restore,
	trash,
} from "./cmdmutate";
import { boards, elements, get, labels, openBoard, search, state } from "./cmdread";
import { prefs, present, select, view } from "./cmdview";
import {
	deleteSnapshot,
	instantiate,
	restoreSnapshot,
	saveSnapshot,
	saveTemplate,
	snapshots,
	templates,
} from "./cmdworkspace";
import type { AgentHost } from "./host";
import { checkNoOverwrite, checkParentCycles, scrubMove, vAction } from "./vaction";
import { type Dict, fail, vElId, vNumOpt, vObj, vStr } from "./validate";

export type { AgentHost } from "./host";

export interface AgentCommand {
	method: string;
	params?: unknown;
}

// [{method, params}] | {name, args} | [method, params] tuple.
export function parseCommand(raw: unknown): AgentCommand {
	if (Array.isArray(raw) && typeof raw[0] === "string") {
		return raw.length > 1 ? { method: raw[0], params: raw[1] } : { method: raw[0] };
	}
	const o = vObj(raw, "command");
	const m = o.method ?? o.name;
	return { method: vStr(m, "command.method", 64), params: o.params ?? o.args };
}

// Commands that change the doc; reads, navigation and present are
// exempt from the presenting lock.
const MUTATING = new Set([
	"create",
	"patch",
	"remove",
	"connect",
	"undo",
	"redo",
	"batch",
	"dispatch",
	"restore",
	"emptyTrash",
	"instantiate",
	"saveTemplate",
	"upload",
	"import",
	"unfurl",
	"duplicate",
	"removeBoard",
	"saveSnapshot",
	"deleteSnapshot",
	"restoreSnapshot",
]);

// Commands a ?do= link may run without asking: reads, selection,
// navigation and exports. Everything else confirms first.
export const URL_SAFE = new Set([
	"boards",
	"openBoard",
	"state",
	"labels",
	"search",
	"elements",
	"get",
	"trash",
	"select",
	"view",
	"snapshot",
	"export",
	"templates",
	"snapshots",
]);

type Runner = () => unknown | Promise<unknown>;

export function createAgentApi(app: AgentHost) {
	const doc = () => app.doc;

	// Agent dispatches carry the 'agent' tag so the batch's store group
	// never absorbs a user edit that lands while an async runner awaits:
	// foreign work becomes its own undo entry instead.
	const dispatch = (a: Action) => {
		app.store.dispatch(a, "agent");
	};

	// A cross-board move cannot be expressed by the patch alone: column
	// members follow their column, and line ends anchored to the moved
	// card freeze at their last resolved point on the old board.
	const moveExtras = (el: Element, newBoard: ID): Action[] => {
		const out: Action[] = [];
		const d = doc();
		if (el.type === "column") {
			for (const m of Object.values(d.elements)) {
				if (m.parentId !== el.id) continue;
				const mp: ElementPatch = { boardId: newBoard, parentId: el.id };
				scrubMove(m, mp, d);
				out.push({ type: "element.patch", id: m.id, patch: mp });
			}
		}
		for (const le of Object.values(d.elements)) {
			if (le.type !== "line" || le.boardId !== el.boardId) continue;
			const c = lineDoc(le);
			if (!c || (c.from.el !== el.id && c.to.el !== el.id)) continue;
			const rl = resolveLine(le, d, (t) => app.layer.rectOf(t));
			const line = { ...c };
			if (c.from.el === el.id)
				line.from = { x: Math.round(rl?.x1 ?? c.from.x), y: Math.round(rl?.y1 ?? c.from.y) };
			if (c.to.el === el.id)
				line.to = { x: Math.round(rl?.x2 ?? c.to.x), y: Math.round(rl?.y2 ?? c.to.y) };
			out.push({ type: "element.patch", id: le.id, patch: { content: { line } } });
		}
		return out;
	};

	// Raw-action fixups the action itself cannot express: expanding here
	// keeps the dispatch command and the friendly patch path aligned.
	const expandAction = (a: Action): Action => {
		if (a.type === "element.patch") {
			const el = doc().elements[a.id];
			const nb = a.patch.boardId;
			if (!el || nb === undefined || nb === el.boardId) return a;
			const extras = moveExtras(el, nb);
			return extras.length ? { type: "batch", actions: [a, ...extras] } : a;
		}
		if (a.type === "label.delete") {
			// Elements keep no dead label refs, same as deleteLabel in tools.
			const lid = a.label.id;
			const extras = Object.values(doc().elements)
				.filter((e) => e.labels.includes(lid))
				.map(
					(e): Action => ({
						type: "element.patch",
						id: e.id,
						patch: { labels: e.labels.filter((l) => l !== lid) },
					}),
				);
			return extras.length ? { type: "batch", actions: [a, ...extras] } : a;
		}
		if (a.type === "batch") {
			return { type: "batch", actions: a.actions.map(expandAction) };
		}
		return a;
	};

	const guard = () => {
		if (app.lockedView()) fail("locked", "board is read-only while presenting");
	};

	const requireBoard = (): ID => {
		const bid = app.boardId;
		if (!bid || !doc().boards[bid]) fail("no_board", "no board is open");
		return bid;
	};

	const elView = (el: Element): Dict => {
		const v: Dict = { ...el };
		if (el.boardId === app.boardId) v.rect = app.layer.rectOf(el);
		return v;
	};

	const ctx: CmdCtx = { app, doc, dispatch, guard, requireBoard, elView, moveExtras };

	function checkKeys(o: Dict, allowed: Set<string>) {
		for (const k of Object.keys(o)) {
			if (!allowed.has(k)) fail("bad_field", `unknown field ${k}`);
		}
	}

	// >0 while a planned batch's own store group is open: nested batches
	// join it by running flat. A group opened by anyone else (a user
	// drag or edit session) is never joined.
	let agentDepth = 0;

	async function runPlanned(planned: Runner[]): Promise<unknown[]> {
		// Inside an outer agent batch the parent owns rollback.
		if (agentDepth > 0) {
			const flat: unknown[] = [];
			for (const r of planned) flat.push(await r());
			return flat;
		}
		guard();
		// An open edit session holds a store group; closing it first keeps
		// this batch a single undo entry and the abort undo-able. A group
		// that still survives (an in-flight user gesture) is refused
		// rather than joined: commands would merge into the user's undo
		// entry and an abort would undo their half-finished work.
		app.editing.endEdit();
		if (app.store.inGroup) fail("busy", "a board gesture is in progress");
		app.store.beginGroup("agent");
		agentDepth++;
		try {
			const out: unknown[] = [];
			for (const r of planned) out.push(await r());
			app.store.endGroup("agent");
			return out;
		} catch (e) {
			// Only roll back when the group actually landed a history entry:
			// undoing a leaf-free group would pop the user's previous action.
			if (app.store.endGroup()) {
				app.store.undo();
				// The undo queues the partial batch as redo; it must not replay.
				app.store.clearFuture();
			}
			throw e;
		} finally {
			agentDepth--;
		}
	}

	function plan(method: string, params: unknown): Runner {
		switch (method) {
			case "boards":
				return boards(ctx);
			case "openBoard":
				return openBoard(ctx, params);
			case "state":
				return state(ctx);
			case "labels":
				return labels(ctx, params);
			case "search":
				return search(ctx, params);
			case "elements":
				return elements(ctx, params);
			case "get":
				return get(ctx, params);
			case "create":
				return create(ctx, params);
			case "patch":
				return patch(ctx, params);
			case "remove":
				return remove(ctx, params);
			case "connect":
				return connect(ctx, params);
			case "removeBoard":
				return removeBoard(ctx, params);
			case "trash":
				return trash(ctx);
			case "restore":
				return restore(ctx, params);
			case "emptyTrash":
				return emptyTrash(ctx);
			case "select":
				return select(ctx, params);
			case "view":
				return view(ctx, params);
			case "present":
				return present(ctx, params);
			case "prefs":
				return prefs(ctx, params);
			case "snapshots":
				return snapshots(ctx, params);
			case "saveSnapshot":
				return saveSnapshot(ctx, params);
			case "deleteSnapshot":
				return deleteSnapshot(ctx, params);
			case "restoreSnapshot":
				return restoreSnapshot(ctx, params);
			case "undo":
				guard();
				return () => {
					guard();
					app.store.undo();
					return { ok: true };
				};
			case "redo":
				guard();
				return () => {
					guard();
					app.store.redo();
					return { ok: true };
				};
			case "duplicate": {
				guard();
				const o = vObj(params, "params");
				checkKeys(o, new Set(["ids", "dx", "dy"]));
				if (!Array.isArray(o.ids)) fail("bad_params", "ids must be an array");
				const ids = o.ids.map((i) => vElId(doc(), i, "ids[]"));
				const dx = vNumOpt(o.dx, "dx") ?? 24;
				const dy = vNumOpt(o.dy, "dy") ?? 24;
				return () => {
					guard();
					// Collect column members like cloneForDrag: a duplicated
					// column carries its cards along.
					const src = new Map<ID, Element>();
					for (const id of ids) {
						const el = doc().elements[id];
						if (!el) continue;
						src.set(id, el);
						if (el.type === "column") {
							for (const m of Object.values(doc().elements)) {
								if (m.parentId === el.id) src.set(m.id, m);
							}
						}
					}
					if (!src.size) fail("not_found", "no elements left to duplicate");
					// Members cloned without their column land on the canvas at
					// their rendered spot, not their stored column-space coords.
					const els = [...src.values()].map((e) => {
						if (e.parentId === null || src.has(e.parentId)) return e;
						const r = app.layer.rectOf(e);
						return { ...e, x: Math.round(r.x), y: Math.round(r.y) };
					});
					const rectOf = (t: Element) => app.layer.rectOf(t);
					const { clones } = remapElements(doc(), els, (e) => e.boardId, dx, dy, {
						resolveEnd: (e, which) => {
							const l = resolveLine(e, doc(), rectOf);
							if (!l) return null;
							return which === "from" ? { x: l.x1, y: l.y1 } : { x: l.x2, y: l.y2 };
						},
					});
					dispatch({
						type: "batch",
						actions: clones.map((el) => ({ type: "element.create" as const, el })),
					});
					const top = clones.filter((c) => c.parentId === null);
					app.selection.setSelection((top.length ? top : clones).map((c) => c.id));
					return { ids: clones.map((c) => c.id) };
				};
			}
			case "snapshot":
				return snapshot(ctx, params);
			case "templates":
				return templates(ctx);
			case "instantiate":
				return instantiate(ctx, params);
			case "saveTemplate":
				return saveTemplate(ctx, params);
			case "upload":
				return upload(ctx, params);
			case "export":
				return exportBoard(ctx, params);
			case "import":
				return importBoard(ctx, params);
			case "unfurl":
				return unfurl(ctx, params);
			case "batch": {
				guard();
				const list = Array.isArray(params) ? params : vObj(params, "params").commands;
				if (!Array.isArray(list)) fail("bad_params", "commands must be an array");
				const planned = list.map((c) => {
					const cmd = parseCommand(c);
					return plan(cmd.method, cmd.params);
				});
				return () => runPlanned(planned);
			}
			case "dispatch": {
				guard();
				const o = vObj(params, "params");
				const action = vAction(doc(), "type" in o ? o : o.action, 0);
				return () => {
					guard();
					checkNoOverwrite(doc(), action);
					checkParentCycles(doc(), action);
					dispatch(expandAction(action));
					return { ok: true };
				};
			}
			default:
				fail("unknown_method", `no command ${method}`);
		}
	}

	return {
		async run(method: string, params?: unknown): Promise<unknown> {
			if (MUTATING.has(method)) {
				guard();
				app.editing.endEdit();
				// See runPlanned: mutating work never joins a group it did not
				// open (a user gesture in progress).
				if (app.store.inGroup) fail("busy", "a board gesture is in progress");
			}
			return plan(method, params)();
		},
		// Plan every command first, then run them inside one store group:
		// a bad command aborts everything, a good list is one undo entry.
		async runCommands(commands: AgentCommand[]): Promise<unknown[]> {
			const planned = commands.map((c) => {
				if (MUTATING.has(c.method)) guard();
				return plan(c.method, c.params);
			});
			return runPlanned(planned);
		},
	};
}

export type AgentApi = ReturnType<typeof createAgentApi>;
