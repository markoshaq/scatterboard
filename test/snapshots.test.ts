// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearExtra, kvDel, kvGet, kvKeys, kvPut } from "../src/persist/kv";
import {
	createSnapshot,
	deleteSnapshot,
	listSnapshots,
	readSnapshot,
	snapshotBlobRefs,
} from "../src/persist/snapshots";
import { initTabSync } from "../src/persist/tabs";
import { createBoard, createImage, emptyDoc } from "../src/state/schema";
import { idbDatabases, makeFakeIdb } from "./helpers/fakeidb";

vi.stubGlobal("indexedDB", makeFakeIdb());

function workspace() {
	const doc = emptyDoc();
	doc.boards.home = createBoard({ id: "home", title: "Home" });
	return { version: 1 as const, doc, savedAt: 1 };
}

beforeEach(async () => {
	await clearExtra();
	idbDatabases.clear();
	vi.useRealTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("kv store", () => {
	it("round-trips values and filters keys by prefix", async () => {
		await kvPut("snap:a", { v: 1 });
		await kvPut("snap:b", { v: 2 });
		await kvPut("other:c", { v: 3 });
		expect(await kvGet<{ v: number }>("snap:a")).toEqual({ v: 1 });
		expect((await kvKeys("snap:")).sort()).toEqual(["snap:a", "snap:b"]);
		await kvDel("snap:a");
		expect(await kvGet("snap:a")).toBeUndefined();
	});

	it("clearExtra wipes the database", async () => {
		await kvPut("k", "v");
		await clearExtra();
		idbDatabases.clear();
		expect(await kvKeys("k")).toEqual([]);
	});
});

describe("workspace snapshots", () => {
	it("creates, lists newest-first, reads back and deletes", async () => {
		vi.useFakeTimers();
		vi.setSystemTime(1000);
		const first = await createSnapshot(workspace().doc, {}, "first", false);
		vi.setSystemTime(2000);
		const second = await createSnapshot(workspace().doc, {}, "second", true);
		const list = await listSnapshots();
		expect(list.map((s) => s.name)).toEqual(["second", "first"]);
		expect(list[0]).toMatchObject({ id: second.id, auto: true });
		expect(list[1]).toMatchObject({ id: first.id, auto: false });

		const w = await readSnapshot(second.id);
		expect(w?.version).toBe(1);
		expect(w?.doc.boards.home?.title).toBe("Home");

		await deleteSnapshot(second.id);
		expect((await listSnapshots()).map((s) => s.id)).toEqual([first.id]);
		expect(await readSnapshot(second.id)).toBeNull();
	});

	it("records blob refs the snapshot still needs", async () => {
		const doc = workspace().doc;
		const img = createImage(doc, "home", 0, 0, "blob:pic1", "a.png", 1.5);
		doc.elements[img.id] = img;
		const meta = await createSnapshot(doc, {}, "with media", false);
		expect(meta.refs).toContain("blob:pic1");
		expect([...(await snapshotBlobRefs())]).toEqual(["blob:pic1"]);
	});

	it("defaults missing refs on legacy entries", async () => {
		await kvPut("snap:legacy", {
			id: "legacy",
			name: "old",
			createdAt: 5,
			auto: false,
			json: "{}",
		});
		const list = await listSnapshots();
		expect(list).toHaveLength(1);
		expect(list[0]!.refs).toEqual([]);
	});

	it("prunes autos before named snapshots past the cap", async () => {
		vi.useFakeTimers();
		const doc = workspace().doc;
		for (let i = 0; i < 14; i++) {
			vi.setSystemTime(1000 + i);
			await createSnapshot(doc, {}, `named-${i}`, false);
		}
		vi.setSystemTime(2000);
		await createSnapshot(doc, {}, "auto-old", true);
		vi.setSystemTime(3000);
		await createSnapshot(doc, {}, "auto-new", true);
		const list = await listSnapshots();
		expect(list).toHaveLength(15);
		// The oldest automatic snapshot went first; the newer one survives.
		expect(list.some((s) => s.name === "auto-old")).toBe(false);
		expect(list.some((s) => s.name === "auto-new")).toBe(true);
		expect(list.filter((s) => !s.auto)).toHaveLength(14);
	});
});

describe("initTabSync", () => {
	it("only foreign tabs trigger the callback", async () => {
		const seen: string[] = [];
		const a = initTabSync(() => seen.push("a"));
		const b = initTabSync(() => seen.push("b"));
		a.notifySaved();
		b.notifySaved();
		await new Promise((r) => setTimeout(r, 10));
		// a hears b's save and vice versa; neither hears its own.
		expect(seen.sort()).toEqual(["a", "b"]);
	});
});
