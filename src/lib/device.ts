/** App-owned browser storage. OAuth storage is deliberately not included. */
const DATABASES = [
	'atmo-social-cache',
	'atmo-social-drafts',
	'atmo-social-repo',
	'atmo-social-library',
	'atmo-social-embeddings'
];
const connections = new Map<string, Promise<IDBDatabase>>();
let resetting = false;

/** Reuse connections, and release them when another tab resets this device's data. */
export async function openDeviceDatabase(
	name: string,
	upgrade: (db: IDBDatabase) => void,
	version = 1
): Promise<IDBDatabase> {
	if (resetting) throw new Error('Reset in progress');
	if (!name.startsWith('atmo-social-')) throw new Error('Not an app-owned database');
	let pending = connections.get(name);
	if (!pending) {
		pending = new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open(name, version);
			request.onupgradeneeded = () => upgrade(request.result);
			request.onsuccess = () => {
				const db = request.result;
				db.onversionchange = () => {
					db.close();
					connections.delete(name);
				};
				resolve(db);
			};
			request.onerror = () => reject(request.error);
		});
		connections.set(name, pending);
		void pending.catch(() => connections.delete(name));
	}
	const db = await pending;
	if (resetting) throw new Error('Reset in progress');
	return db;
}

function clearStorage(storage: Storage) {
	// Storage may reorder its keys after a removal, so iterate a snapshot, not indices.
	const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
	for (const key of keys) {
		if (key?.startsWith('atmo-social:') || key?.startsWith('atmo-live:')) storage.removeItem(key);
	}
}

function deleteDatabase(name: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.deleteDatabase(name);
		// Old tabs may have connections from before reset support was added.
		const timer = setTimeout(
			() => reject(new Error('Close other Atmo Social tabs, then try resetting again.')),
			5000
		);
		request.onsuccess = () => (clearTimeout(timer), resolve());
		request.onerror = () => (clearTimeout(timer), reject(request.error));
	});
}

/**
 * Remove local feeds, pages, preferences, draft attachments and cached records. Stops
 * late requests writing them back before the caller reloads. Does not log out or call
 * any account API; account-synced draft text and preferences are left alone.
 */
export async function clearDeviceData(): Promise<void> {
	resetting = true;
	try {
		const names = new Set([...DATABASES, ...connections.keys()]);
		if (typeof indexedDB.databases === 'function') {
			for (const { name } of await indexedDB.databases()) {
				if (name?.startsWith('atmo-social-')) names.add(name);
			}
		}
		const opened = await Promise.allSettled(connections.values());
		for (const result of opened) if (result.status === 'fulfilled') result.value.close();
		connections.clear();
		clearStorage(localStorage);
		clearStorage(sessionStorage);
		await Promise.all([...names].map(deleteDatabase));
		if (typeof caches !== 'undefined') {
			await Promise.all(
				(await caches.keys())
					.filter((name) => name.startsWith('atmo-social-'))
					.map((name) => caches.delete(name))
			);
		}
	} catch (error) {
		resetting = false;
		throw error;
	}
}
