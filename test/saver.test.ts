// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "../src/app";
import { Saver } from "../src/app/persistence";
import type { DocStorage, PersistedWorkspace } from "../src/persist/storage";
import { initTabSync } from "../src/persist/tabs";
import { createBoard, emptyDoc } from "../src/state/schema";

const choiceMock = vi.fn();
vi.mock("../src/ui/toast", () => ({
	choice: (...args: unknown[]) => choiceMock(...args),
	toast: vi.fn(),
	hint: vi.fn(),
	busy: vi.fn(() => () => {}),
	dismissEl: vi.fn(),
}));

class MemStorage {
	private m = new Map<string, string>();
	get length() {
		return this.m.size;
	}
	key(i: number) {
		return [...this.m.keys()][i] ?? null;
	}
	getItem(k: string) {
		return this.m.get(k) ?? null;
	}
	setItem(k: string, v: string) {
		this.m.set(k, String(v));
	}
	removeItem(k: string) {
		this.m.delete(k);
	}
	clear() {
		this.m.clear();
	}
}
vi.stubGlobal("localStorage", new MemStorage());

interface Saved {
	full: PersistedWorkspace[];
	pos: { id: string; pos: { x: number; y: number; z: number } }[];
}

function setup(failTimes = 0) {
	const saved: Saved = { full: [], pos: [] };
	const doc = emptyDoc();
	doc.boards.home = createBoard({ id: "home", title: "Home" });
	const states: string[] = [];
	const adapter: DocStorage & { fails: number } = {
		fails: 0,
		async load() {
			return null;
		},
		async save(w: PersistedWorkspace) {
			if (adapter.fails < failTimes) {
				adapter.fails++;
				throw new Error("quota");
			}
			saved.full.push(w);
		},
		async saveBoardPos(id: string, pos: { x: number; y: number; z: number }) {
			saved.pos.push({ id, pos });
		},
		docBytes: () => 0,
		lastBoard: () => null,
		setLastBoard: () => {},
		clear: async () => {},
	};
	const app = {
		doc,
		prefs: {},
		editingId: null as string | null,
		overlayOpen: false,
		presenting: false,
		lastSavedAt: 0,
		board: () => doc.boards.home,
		vp: { snapshot: () => ({ x: 1, y: 2, z: 3 }) },
		topbar: { setSaveState: (s: string) => states.push(s) },
		fsync: { onSaved: vi.fn() },
		exporter: { exportJson: vi.fn() },
		adapter,
	};
	const saver = new Saver(app as unknown as App);
	return { saver, saved, states, raw: app };
}

beforeEach(() => {
	choiceMock.mockClear();
	vi.useRealTimers();
});

describe("Saver doc writes", () => {
	it("debounces edits into one workspace save and reports saved", async () => {
		const { saver, saved, states } = setup();
		saver.scheduleSave();
		saver.scheduleSave();
		saver.schedulePosSave();
		await saver.flush();
		expect(saved.full).toHaveLength(1);
		expect(saved.full[0]!.version).toBe(1);
		expect(saved.full[0]!.doc).toBeDefined();
		expect(saved.pos).toHaveLength(0);
		expect(states).toEqual(["saving", "saved"]);
	});

	it("writes only the board position row for camera saves", async () => {
		const { saver, saved, states } = setup();
		saver.schedulePosSave();
		await saver.flush();
		expect(saved.pos).toEqual([{ id: "home", pos: { x: 1, y: 2, z: 3 } }]);
		expect(saved.full).toHaveLength(0);
		// Position saves are silent: no chip flip.
		expect(states).toEqual([]);
	});

	it("a doc save queued behind a pos save upgrades to a full write", async () => {
		const { saver, saved } = setup();
		saver.schedulePosSave();
		saver.scheduleSave();
		await saver.flush();
		expect(saved.full).toHaveLength(1);
		expect(saved.pos).toHaveLength(0);
	});

	it("stamps board position into the doc before saving", async () => {
		const { saver, saved, raw } = setup();
		saver.scheduleSave();
		await saver.flush();
		expect(raw.board()!.position).toEqual({ x: 1, y: 2, z: 3 });
		expect(saved.full[0]!.doc.boards.home?.position).toEqual({ x: 1, y: 2, z: 3 });
	});
});

describe("Saver save queue", () => {
	it("chains saveExternal behind an in-flight write", async () => {
		const { saver, saved } = setup();
		const p1 = saver.saveDocNow();
		const p2 = saver.saveExternal({ version: 1, doc: emptyDoc(), savedAt: 42 });
		await Promise.all([p1, p2]);
		expect(saved.full).toHaveLength(2);
		expect(saved.full[0]!.savedAt).not.toBe(42);
		expect(saved.full[1]!.savedAt).toBe(42);
	});

	it("freeze via beginExternalSave drops queued writes until re-armed", async () => {
		const { saver, saved } = setup();
		saver.scheduleSave();
		saver.beginExternalSave();
		await saver.flush();
		expect(saved.full).toHaveLength(0);
		saver.endExternalSave();
		await saver.flush();
		expect(saved.full).toHaveLength(1);
	});

	it("warns once after three consecutive doc-save failures", async () => {
		const { saver } = setup(3);
		for (let i = 0; i < 3; i++) {
			saver.scheduleSave();
			await saver.flush();
		}
		expect(choiceMock).toHaveBeenCalledTimes(1);
		expect(choiceMock.mock.calls[0]![0]).toBe("Could not save locally. Export a copy to be safe.");
	});
});

describe("Saver cross-tab coordination", () => {
	// BroadcastChannels cannot be closed, so savers from earlier tests keep
	// listening on the shared channel. The clean-tab case runs first: its
	// saver stays clean and only ever takes the silent reload path, never
	// the prompt, so it cannot pollute later assertions.
	it("a clean tab takes the reload path instead of asking", async () => {
		const { saver } = setup();
		saver.init();
		const other = initTabSync(() => {});
		other.notifySaved();
		await vi.waitFor(() =>
			expect((saver as unknown as { skipFlush: boolean }).skipFlush).toBe(true),
		);
		expect(choiceMock).not.toHaveBeenCalled();
	});

	it("a dirty tab asks before reloading; keep-local releases the held save", async () => {
		const { saver, saved, raw } = setup();
		saver.init();
		raw.editingId = "e1";
		const other = initTabSync(() => {});
		other.notifySaved();
		await vi.waitFor(() => expect(choiceMock).toHaveBeenCalledTimes(1));
		expect(choiceMock.mock.calls[0]![0]).toBe("This workspace was edited in another tab.");
		// A doc save while the prompt is open is held back.
		saver.scheduleSave();
		await saver.flush();
		expect(saved.full).toHaveLength(0);
		// Dismissing the prompt keeps this tab's work and re-arms saves.
		(choiceMock.mock.calls[0]![3] as () => void)();
		await saver.flush();
		expect(saved.full).toHaveLength(1);
	});
});
