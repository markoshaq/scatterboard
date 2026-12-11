// Minimal in-memory IndexedDB fake covering put/get/delete/getAllKeys/openCursor.
// Fidelity notes vs real IDB: no request-level onsuccess (callers here wait
// on tx.oncomplete), no error injection, deleteDatabase never blocks, and
// transaction modes are not enforced. What it does enforce: open() versions
// and onupgradeneeded ordering, and transactions on missing stores throw.
interface FakeDb {
	version: number;
	stores: Map<string, Map<string, unknown>>;
}
export const idbDatabases = new Map<string, FakeDb>();

export function makeFakeIdb() {
	return {
		open(dbName: string, version = 1) {
			const req: Record<string, unknown> = {
				result: null,
				error: null,
				onupgradeneeded: null as (() => void) | null,
				onsuccess: null as (() => void) | null,
				onerror: null as (() => void) | null,
			};
			queueMicrotask(() => {
				let entry = idbDatabases.get(dbName);
				const isNew = !entry;
				const upgrading = isNew || version > (entry?.version ?? 0);
				if (upgrading) {
					if (!entry) entry = { version, stores: new Map() };
					entry.version = version;
					idbDatabases.set(dbName, entry);
				}
				const stores = entry!.stores;
				const db = {
					objectStoreNames: {
						contains: (s: string) => stores.has(s),
					},
					createObjectStore: (s: string) => {
						if (!stores.has(s)) stores.set(s, new Map());
					},
					close: () => {},
					transaction: (storeName: string) => {
						// Real IDB throws NotFoundError here; auto-creating would
						// hide a missing onupgradeneeded createObjectStore.
						const map = stores.get(storeName);
						if (!map) throw new Error(`NoSuchObjectStore: ${storeName}`);
						const tx: Record<string, unknown> = {
							oncomplete: null as (() => void) | null,
							onerror: null as (() => void) | null,
							onabort: null as (() => void) | null,
							objectStore: () => ({
								put(val: unknown, key: string) {
									map.set(key, val);
									const r = { result: key };
									queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
									return r;
								},
								get(key: string) {
									const r = { result: map.get(key) };
									queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
									return r;
								},
								delete(key: string) {
									map.delete(key);
									const r = { result: undefined };
									queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
									return r;
								},
								getAllKeys() {
									const r = { result: [...map.keys()] };
									queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
									return r;
								},
								openCursor() {
									const entries = [...map.entries()];
									let idx = 0;
									const curReq: Record<string, unknown> = {
										result: null,
										onsuccess: null as (() => void) | null,
										onerror: null as (() => void) | null,
									};
									const step = () => {
										if (idx < entries.length) {
											const [k, v] = entries[idx++]!;
											curReq.result = {
												key: k,
												value: v,
												continue: () => queueMicrotask(step),
											};
											(curReq.onsuccess as (() => void) | null)?.();
										} else {
											curReq.result = null;
											(curReq.onsuccess as (() => void) | null)?.();
											queueMicrotask(() => (tx.oncomplete as (() => void) | null)?.());
										}
									};
									queueMicrotask(step);
									return curReq;
								},
							}),
						};
						return tx;
					},
				};
				req.result = db;
				if (upgrading) (req.onupgradeneeded as (() => void) | null)?.();
				(req.onsuccess as (() => void) | null)?.();
			});
			return req;
		},
		deleteDatabase(dbName: string) {
			idbDatabases.delete(dbName);
			const req: Record<string, unknown> = { onsuccess: null };
			queueMicrotask(() => (req.onsuccess as (() => void) | null)?.());
			return req;
		},
	};
}
