/**
 * Durable copy of cached data, so a reload or a new tab starts with content instead of
 * spinners. One IndexedDB store, namespaced by account; everything in it is disposable.
 */
export type Entry = { data: unknown; at: number };

const DB = 'atmo-social-cache';
const STORE = 'kv';
const MAX_AGE = 3 * 24 * 3600_000;
const MAX_ENTRIES = 250;

let database: Promise<IDBDatabase> | null = null;
let namespace = 'anon';
let snapshot = new Map<string, Entry>();

function open(): Promise<IDBDatabase> {
	database ??= new Promise((resolve, reject) => {
		const request = indexedDB.open(DB, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
	return database;
}
const range = (ns: string) => IDBKeyRange.bound(`${ns}\n`, `${ns}\n￿`);
const done = (tx: IDBTransaction) =>
	new Promise<void>((resolve, reject) => {
		tx.oncomplete = () => resolve();
		tx.onerror = tx.onabort = () => reject(tx.error);
	});

/** Load an account's entries into memory, dropping old ones. Never throws. */
export async function hydrate(ns: string): Promise<void> {
	namespace = ns;
	snapshot = new Map();
	try {
		const db = await open();
		const tx = db.transaction(STORE, 'readwrite');
		const store = tx.objectStore(STORE);
		const entries: [string, Entry][] = [];
		await new Promise<void>((resolve, reject) => {
			const request = store.openCursor(range(ns));
			request.onerror = () => reject(request.error);
			request.onsuccess = () => {
				const cursor = request.result;
				if (!cursor) return resolve();
				entries.push([String(cursor.key), cursor.value as Entry]);
				cursor.continue();
			};
		});
		entries.sort((a, b) => b[1].at - a[1].at);
		const now = Date.now();
		entries.forEach(([key, entry], index) => {
			if (index >= MAX_ENTRIES || now - entry.at > MAX_AGE) store.delete(key);
			else snapshot.set(key.slice(ns.length + 1), entry);
		});
		await done(tx);
	} catch {
		/* Private mode or a blocked database: run from memory only. */
	}
}

/** Entry as it was when the account's cache was loaded. */
export const persisted = (key: string) => snapshot.get(key);
export const persistedEntries = () => snapshot.entries();

export function persist(key: string, data: unknown) {
	const ns = namespace;
	const entry = { data, at: Date.now() };
	snapshot.set(key, entry);
	void open()
		.then((db) => {
			// Structured clone rejects proxies and functions; cached views are plain JSON.
			db.transaction(STORE, 'readwrite').objectStore(STORE).put(entry, `${ns}\n${key}`);
		})
		.catch(() => {});
}

export function forget(key: string) {
	const ns = namespace;
	snapshot.delete(key);
	void open()
		.then((db) => {
			db.transaction(STORE, 'readwrite').objectStore(STORE).delete(`${ns}\n${key}`);
		})
		.catch(() => {});
}

/** Remove everything stored for an account, e.g. on sign-out. */
export async function wipe(ns: string): Promise<void> {
	if (ns === namespace) snapshot = new Map();
	try {
		const db = await open();
		const tx = db.transaction(STORE, 'readwrite');
		tx.objectStore(STORE).delete(range(ns));
		await done(tx);
	} catch {
		/* nothing stored */
	}
}
