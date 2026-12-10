// Minimal in-memory IndexedDB fake covering put/get/delete/getAllKeys/openCursor.
export const idbDatabases = new Map<string, Map<string, Map<string, unknown>>>();

export function makeFakeIdb() {
	return {
		open(dbName: string) {
			const req: Record<string, unknown> = {
				result: null,
				error: null,
				onupgradeneeded: null as (() => void) | null,
				onsuccess: null as (() => void) | null,
				onerror: null as (() => void) | null,
			};
			queueMicrotask(() => {
				let stores = idbDatabases.get(dbName);
				const isNew = !stores;
				if (!stores) {
					stores = new Map();
					idbDatabases.set(dbName, stores);
				}
				const db = {
					objectStoreNames: {
						contains: (s: string) => stores!.has(s),
					},
					createObjectStore: (s: string) => {
						if (!stores!.has(s)) stores!.set(s, new Map());
					},
					close: () => {},
					transaction: (storeName: string) => {
						if (!stores!.has(storeName)) stores!.set(storeName, new Map());
						const map = stores!.get(storeName)!;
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
				if (isNew) (req.onupgradeneeded as (() => void) | null)?.();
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
