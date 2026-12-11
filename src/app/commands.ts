import type { App } from "../app";
import type { StringKey } from "../strings";
import { ICONS } from "../ui/icons";
import { must } from "../util";

// Declarative command registry behind the Cmd+K palette. Future
// actions are one entry here; the palette renders whatever it finds.
export interface Command {
	id: string;
	label: StringKey;
	icon: string;
	// Shortcut hint shown on the row (run through kbd() by the palette).
	hint?: string;
	// Extra match terms beyond the label.
	keywords?: string;
	// Mutating commands hide while presenting with 'prevent editing' on:
	// the palette stays navigation-only in a locked view.
	mutating?: boolean;
	run(app: App, anchor: HTMLElement): void;
}

export const COMMANDS: Command[] = [
	{
		id: "new-note",
		label: "newNote",
		icon: ICONS.note,
		mutating: true,
		run: (app) => app.creation.createFromRail("note", null),
	},
	{
		id: "new-todo",
		label: "newTodo",
		icon: ICONS.todo,
		mutating: true,
		run: (app) => app.creation.createFromRail("todo", null),
	},
	{
		id: "new-table",
		label: "newTable",
		icon: ICONS.table,
		mutating: true,
		run: (app) => app.creation.createFromRail("table", null),
	},
	{
		id: "new-board",
		label: "projectNew",
		icon: ICONS.board,
		mutating: true,
		run: (app, anchor) => app.boards.newProject(anchor),
	},
	{
		id: "undo",
		label: "drawUndo",
		icon: ICONS.undo,
		hint: "Cmd+Z",
		mutating: true,
		run: (app) => {
			if (!app.lockedView()) app.store.undo();
		},
	},
	{
		id: "redo",
		label: "drawRedo",
		icon: ICONS.redo,
		hint: "Cmd+Shift+Z",
		mutating: true,
		run: (app) => {
			if (!app.lockedView()) app.store.redo();
		},
	},
	{
		id: "present",
		label: "viewPresent",
		icon: ICONS.play,
		hint: "Cmd+Opt+P",
		run: (app) => app.present.toggle(),
	},
	{
		id: "grid",
		label: "viewGrid",
		icon: ICONS.dots,
		run: (app) => app.view.toggleGrid(),
	},
	{
		id: "minimap",
		label: "viewMinimap",
		icon: ICONS.minimap,
		run: (app) => {
			if (app.prefs.minimap === false) delete app.prefs.minimap;
			else app.prefs.minimap = false;
			app.scheduleSave();
			app.requestRender();
		},
	},
	{
		id: "fit",
		label: "fitBoard",
		icon: ICONS.fit,
		hint: "Z",
		run: (app) => app.view.fitView(),
	},
	{
		id: "boards",
		label: "projectsTitle",
		icon: ICONS.board,
		keywords: "projects tree",
		run: (app) => app.panels.openBoards(),
	},
	{
		id: "unsorted",
		label: "unsortedTitle",
		icon: ICONS.inbox,
		run: (app) => app.panels.openUnsorted(),
	},
	{
		id: "trash",
		label: "trashTitle",
		icon: ICONS.trash,
		run: (app) => app.panels.openTrash(),
	},
	{
		id: "search",
		label: "searchTitle",
		icon: ICONS.search,
		hint: "Cmd+F",
		run: (app) => app.panels.openSearch(),
	},
	{
		id: "export",
		label: "exportMenu",
		icon: ICONS.export,
		run: (app, anchor) => app.exporter.openExportMenu(anchor),
	},
	{
		id: "settings",
		label: "settingsTitle",
		icon: ICONS.gear,
		run: (app, anchor) => app.settings.openSettings(anchor),
	},
];

// Subsequence fuzzy score: every query character must appear in the
// target in order. Consecutive runs and word-start hits score higher,
// shorter targets edge out longer ones. -1 means no match, 0 means
// empty query (show everything).
export function fuzzyScore(target: string, query: string): number {
	const t = target.toLowerCase();
	const q = query.toLowerCase().replace(/\s+/g, "");
	if (!q) return 0;
	let ti = 0;
	let score = 0;
	let prev = -2;
	for (let qi = 0; qi < q.length; qi++) {
		const found = t.indexOf(must(q[qi]), ti);
		if (found < 0) return -1;
		score += found === prev + 1 ? 3 : 1;
		if (found === 0 || /[^a-z0-9]/.test(must(t[found - 1]))) score += 4;
		prev = found;
		ti = found + 1;
	}
	return score + Math.max(0, 6 - Math.floor(t.length / 8));
}
