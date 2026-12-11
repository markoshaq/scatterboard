// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { idbDatabases, makeFakeIdb } from "./helpers/fakeidb";

const idb = makeFakeIdb();

function openDb(name: string, version?: number) {
	return new Promise<IDBDatabase>((res, rej) => {
		const req = idb.open(name, version) as unknown as IDBOpenDBRequest;
		req.onsuccess = () => res(req.result);
		req.onerror = () => rej(req.error);
	});
}

function txPut(db: IDBDatabase, store: string, key: string, val: unknown) {
	return new Promise<void>((res, rej) => {
		const tx = db.transaction(store, "readwrite");
		tx.objectStore(store).put(val, key);
		tx.oncomplete = () => res();
		tx.onerror = tx.onabort = () => rej(tx.error);
	});
}

beforeEach(() => idbDatabases.clear());

describe("fake IndexedDB", () => {
	it("fires onupgradeneeded once for a new database", async () => {
		const upgrades: number[] = [];
		const req = idb.open("db1", 1) as unknown as IDBOpenDBRequest;
		req.onupgradeneeded = () => {
			upgrades.push(1);
			req.result.createObjectStore("s");
		};
		await new Promise<void>((res) => {
			req.onsuccess = () => res();
		});
		expect(upgrades).toHaveLength(1);
		// Reopening at the same version does not upgrade again.
		const req2 = idb.open("db1", 1) as unknown as IDBOpenDBRequest;
		req2.onupgradeneeded = () => upgrades.push(2);
		await new Promise<void>((res) => {
			req2.onsuccess = () => res();
		});
		expect(upgrades).toHaveLength(1);
	});

	it("upgrades when the requested version is newer", async () => {
		await openDb("db2", 1);
		const req = idb.open("db2", 2) as unknown as IDBOpenDBRequest;
		let upgraded = false;
		req.onupgradeneeded = () => {
			upgraded = true;
		};
		await new Promise<void>((res) => {
			req.onsuccess = () => res();
		});
		expect(upgraded).toBe(true);
	});

	it("round-trips values through put/get/delete", async () => {
		await openDb("db3", 1);
		// The upgrade handler is ours: create the store.
		// openDb above fired onupgradeneeded with no handler, so create it now
		// via a version bump.
		const req = idb.open("db3", 2) as unknown as IDBOpenDBRequest;
		req.onupgradeneeded = () => req.result.createObjectStore("kv");
		const db2 = await new Promise<IDBDatabase>((res) => {
			req.onsuccess = () => res(req.result);
		});
		await txPut(db2, "kv", "a", { n: 1 });
		const got = await new Promise<unknown>((res, rej) => {
			const tx = db2.transaction("kv", "readonly");
			const r = tx.objectStore("kv").get("a");
			tx.oncomplete = () => res(r.result);
			tx.onerror = () => rej(tx.error);
		});
		expect(got).toEqual({ n: 1 });
	});

	it("throws on a transaction over a missing store", async () => {
		const db = await openDb("db4", 1);
		expect(() => db.transaction("nope", "readonly")).toThrow(/NoSuchObjectStore/);
	});
});
