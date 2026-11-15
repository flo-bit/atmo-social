import { resolveDid } from '../api.js';
import { Archive } from '../repo/star-lite.js';

// A copy of an account's whole repository, from the Hubble mirror, in its compact
// STAR-lite form: one download instead of paging through records. The signed-in
// account's copy is kept in this browser and refreshed in the background, so anything
// that needs "all my posts" (or likes, follows, any record) has them at once.

const HUBBLE = 'https://hubble.microcosm.blue/xrpc';
/** How long a kept copy is used without asking the mirror whether it has moved on. */
const SETTLED = 5 * 60_000;

/** Counts up whenever a newer copy has arrived; read it to redo work that used the old one. */
export const repoState = $state({ version: 0 });

type Kept = { did: string; rev: string; at: number; bytes: Uint8Array };

function database(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open('atmo-social-repo', 1);
		request.onupgradeneeded = () =>
			request.result.createObjectStore('archives', { keyPath: 'did' });
		request.onsuccess = () => {
			const db = request.result;
			if (db.objectStoreNames.contains('archives')) return resolve(db);
			// A database without its store cannot be used or upgraded in place; start over.
			db.close();
			const removal = indexedDB.deleteDatabase('atmo-social-repo');
			removal.onsuccess = () => database().then(resolve, reject);
			removal.onerror = () => reject(removal.error);
		};
		request.onerror = () => reject(request.error);
	});
}
async function stored(did: string): Promise<Kept | undefined> {
	const db = await database();
	return new Promise((resolve, reject) => {
		const request = db.transaction('archives').objectStore('archives').get(did);
		request.onsuccess = () => resolve(request.result as Kept | undefined);
		request.onerror = () => reject(request.error);
	});
}
async function store(kept: Kept): Promise<void> {
	const db = await database();
	await new Promise<void>((resolve, reject) => {
		const transaction = db.transaction('archives', 'readwrite');
		transaction.objectStore('archives').put(kept);
		transaction.oncomplete = () => resolve();
		transaction.onerror = () => reject(transaction.error);
	});
}

async function download(did: string): Promise<Uint8Array> {
	const response = await fetch(
		`${HUBBLE}/com.atproto.sync.getRepo?did=${encodeURIComponent(did)}&accept=star-lite`
	);
	if (!response.ok) throw new Error('This account is not on the mirror');
	return new Uint8Array(await response.arrayBuffer());
}

/** The revision the mirror holds, to tell whether a kept copy is still current. */
async function revision(did: string): Promise<string | undefined> {
	const response = await fetch(
		`${HUBBLE}/com.atproto.sync.getRepoStatus?did=${encodeURIComponent(did)}`
	);
	return response.ok ? ((await response.json()) as { rev?: string }).rev : undefined;
}

const archives = new Map<string, Promise<Archive>>();
/** The account whose copy is kept across visits. */
let own: string | undefined;

async function open(did: string): Promise<Archive> {
	if (did === own) {
		const kept = await stored(did).catch(() => undefined);
		if (kept) {
			if (Date.now() - kept.at > SETTLED) void refresh(kept);
			return new Archive(kept.bytes);
		}
	}
	const bytes = await download(did);
	const archive = new Archive(bytes);
	if (did === own)
		void store({ did, rev: archive.rev ?? '', at: Date.now(), bytes }).catch(() => {});
	return archive;
}

/** Swaps in a newer copy if the mirror has one, without anyone waiting for it. */
async function refresh(kept: Kept) {
	try {
		const rev = await revision(kept.did);
		if (!rev || rev === kept.rev) return void store({ ...kept, at: Date.now() });
		const bytes = await download(kept.did);
		const archive = new Archive(bytes);
		await store({ did: kept.did, rev: archive.rev ?? rev, at: Date.now(), bytes });
		archives.set(kept.did, Promise.resolve(archive));
		repoState.version++;
	} catch {
		// The kept copy stays in use; the next visit tries again.
	}
}

/**
 * Everything an account has in its repository. Resolves once the copy is there: at once
 * for the signed-in account after its first visit, after one download otherwise.
 */
export async function accountRepo(actor: string): Promise<Archive> {
	const did = await resolveDid(actor.replace(/^@/, ''));
	let archive = archives.get(did);
	if (!archive) {
		archive = open(did);
		archive.catch(() => archives.delete(did));
		archives.set(did, archive);
		// Other accounts are held for the session only, a few at a time.
		for (const key of archives.keys()) {
			if (archives.size <= 4) break;
			if (key !== own && key !== did) archives.delete(key);
		}
	}
	return archive;
}

/** Starts fetching the signed-in account's copy, so it is there before anything asks. */
export function preloadRepo(did: string) {
	own = did;
	void (async () => {
		const kept = await stored(did).catch(() => undefined);
		const archive = await accountRepo(did);
		// It may have been fetched for a page before this account was known to be the own one.
		if (!kept) await store({ did, rev: archive.rev ?? '', at: Date.now(), bytes: archive.bytes });
	})().catch(() => {});
}
