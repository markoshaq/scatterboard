import type { PresentOpts } from "../state/schema";
import { must } from "../util";
import type { CmdCtx } from "./cmdctx";
import { type Dict, fail, vBool, vBoolOpt, vElId, vEnum, vNum, vNumOpt, vObj } from "./validate";

const PRESENT_KEYS = new Set(["on", "focus", "comments", "edit"]);

// Prefs an agent may set: doc-adjacent behaviour flags and formatting,
// never identity/session state (agent, agentBridge) or bookkeeping
// (commentSeen, recentBoards, helpers). lang is excluded: applying it
// reloads the tab and kills the session.
const PREF_BOOLS = new Set([
	"reminders",
	"unfurl",
	"noOverlap",
	"ink",
	"undoArrows",
	"autoEdit",
	"spellcheck",
	"minimap",
	"browserLang",
	"welcomed",
]);
const PREF_ENUMS: Record<string, Set<string>> = {
	theme: new Set(["light", "dark"]),
	unsortedSort: new Set(["added", "oldest", "modified", "alpha", "type"]),
	currency: new Set(["USD", "EUR", "GBP", "JPY"]),
};
const PREF_NUMS: Record<string, [number, number]> = { uiScale: [0.5, 2], guideAlpha: [0, 1] };

function checkKeys(o: Record<string, unknown>, allowed: Set<string>) {
	for (const k of Object.keys(o)) {
		if (!allowed.has(k)) fail("bad_field", `unknown field ${k}`);
	}
}

export function select({ app, doc }: CmdCtx, params: unknown) {
	const arr = Array.isArray(params) ? params : vObj(params ?? {}, "params").ids;
	if (!Array.isArray(arr)) fail("bad_params", "ids must be an array");
	const ids = arr.map((i) => vElId(doc(), i, "ids[]"));
	return () => {
		app.selection.setSelection(ids);
		return { selected: ids.length };
	};
}

export function view({ app }: CmdCtx, params: unknown) {
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["x", "y", "z"]));
	const x = vNumOpt(o.x, "x");
	const y = vNumOpt(o.y, "y");
	const z = vNumOpt(o.z, "z");
	return () => {
		const vp = app.vp;
		const zz = z === undefined ? vp.z : Math.min(4, Math.max(0.1, z));
		// x/y are the board point to center on; missing keeps the
		// current center.
		const cx = x ?? (vp.vw / 2 - vp.x) / vp.z;
		const cy = y ?? (vp.vh / 2 - vp.y) / vp.z;
		// snapTo cancels a running zoom tween; direct writes would
		// be overwritten each frame until it settles.
		vp.snapTo({ x: vp.vw / 2 - cx * zz, y: vp.vh / 2 - cy * zz, z: zz });
		return {
			x: (vp.vw / 2 - vp.x) / vp.z,
			y: (vp.vh / 2 - vp.y) / vp.z,
			z: vp.z,
		};
	};
}

export function present({ app, doc }: CmdCtx, params: unknown) {
	// Not mutating on purpose: a prevent-editing lock would
	// otherwise block the agent from leaving presentation mode.
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, PRESENT_KEYS);
	const on = vBoolOpt(o.on, "on");
	const opts: PresentOpts = {};
	if (o.focus !== undefined) opts.focus = vBool(o.focus, "focus");
	if (o.comments !== undefined) opts.comments = vBool(o.comments, "comments");
	if (o.edit !== undefined) opts.edit = vBool(o.edit, "edit");
	return () => {
		if (Object.keys(opts).length) app.present.setOpts(opts);
		if (on === true) app.present.enter();
		else if (on === false) app.present.exit();
		const board = app.boardId ? doc().boards[app.boardId] : undefined;
		return { presenting: app.presenting, presentOpts: board?.presentOpts ?? {} };
	};
}

export function prefs({ app, guard }: CmdCtx, params: unknown) {
	const o = params === undefined ? {} : vObj(params, "params");
	checkKeys(o, new Set(["set"]));
	const set = o.set === undefined ? null : vObj(o.set, "set");
	if (!set) return () => ({ ...app.prefs });
	const writes: [string, unknown][] = [];
	for (const [k, v] of Object.entries(set)) {
		if (PREF_BOOLS.has(k)) writes.push([k, vBool(v, `prefs.${k}`)]);
		else if (PREF_ENUMS[k]) writes.push([k, vEnum(v, `prefs.${k}`, must(PREF_ENUMS[k]))]);
		else if (PREF_NUMS[k]) {
			const [lo, hi] = must(PREF_NUMS[k]);
			writes.push([k, Math.min(hi, Math.max(lo, vNum(v, `prefs.${k}`)))]);
		} else fail("bad_field", `unknown pref ${k}`);
	}
	return () => {
		guard();
		for (const [k, v] of writes) (app.prefs as Dict)[k] = v;
		app.saver.scheduleSave();
		app.settings.applyPrefs();
		return { ok: true };
	};
}
