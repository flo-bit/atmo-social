import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { get, requestAccount } from '../api.js';
import { openDeviceDatabase } from '../device.js';
import { SOURCES, toDoc, type Doc, type Source } from '../library/doc.js';
import { EMBEDDINGS } from '../library/embed/models.js';
import type { Change, Counts, Ref } from '../library/index.js';
import {
	accountRange,
	DATABASE,
	STORES,
	upgrade,
	VERSION,
	type FromWorker,
	type Opened,
	type PageResult,
	type Request
} from '../library/protocol.js';
import { accountRepo } from './repo.svelte.js';

// The signed-in account's saved, liked, own and reposted posts, kept on this device so
// they can be searched at once. A worker holds and stores them (src/lib/library); this is
// the page's side of it: starting it, handing it the account's repository and saved posts,
// telling it what the reader does meanwhile, and asking it for results.

type PostView = AppBskyFeedDefs.PostView;
const PAGE = 25;
const DAY = 24 * 3600_000;

const empty = (): Counts =>
	Object.fromEntries(SOURCES.map((source) => [source, { total: 0, indexed: 0 }])) as Counts;
export const library = $state<{ counts: Counts; syncing: boolean }>({
	counts: empty(),
	syncing: false
});

type Running = {
	did: string;
	worker: Worker;
	calls: Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>;
	next: number;
	stop: AbortController;
	/** The worker has loaded what was kept. */
	opened: Promise<Opened>;
	/** The account's repository has been read at least once, now or on an earlier visit. */
	listed: Promise<void>;
	leading: boolean;
	rev?: string;
	bookmarks?: Promise<void>;
	/** The newest saved posts of the reading under way have been taken in. */
	bookmarksBegun?: Promise<void>;
	bookmarksAt: number;
	waiting: Set<() => void>;
};
let running: Running | undefined;

function call<T = void>(run: Running, message: Request): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		// A stopped worker never answers.
		if (run.stop.signal.aborted) return reject(new Error('Stopped'));
		const id = run.next++;
		run.calls.set(id, { resolve, reject });
		run.worker.postMessage({ id, ...message });
	});
}

/** Begins keeping `did`'s posts, or does nothing if that is already under way. */
export function startLibrary(did: string) {
	if (running?.did === did) return;
	stopLibrary();
	if (typeof Worker === 'undefined') return;
	const worker = new Worker(new URL('../library/worker.ts', import.meta.url), { type: 'module' });
	const run: Running = {
		did,
		worker,
		calls: new Map(),
		next: 1,
		stop: new AbortController(),
		opened: Promise.resolve({}),
		listed: Promise.resolve(),
		leading: false,
		bookmarksAt: 0,
		waiting: new Set()
	};
	running = run;
	worker.onmessage = (event: MessageEvent<FromWorker>) => {
		const message = event.data;
		if ('progress' in message) {
			library.counts = message.progress.counts;
			library.syncing = message.progress.syncing;
			for (const wake of run.waiting) wake();
			run.waiting.clear();
			return;
		}
		const pending = run.calls.get(message.id);
		run.calls.delete(message.id);
		if (message.error) pending?.reject(new Error(message.error));
		else pending?.resolve(message.result);
	};
	run.opened = call<Opened>(run, { type: 'open', did });
	run.listed = run.opened.then(async (opened) => {
		run.rev = opened.rev;
		const read = readRepo(run);
		// A copy read on an earlier visit is enough to show lists from; the newer one follows.
		if (!opened.rev) await read;
	});
	run.listed.catch(() => {});
	// Fetching on a connection the reader asked to spare waits until they open their posts.
	const sparing = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
	if (!sparing) lead(run);
}

export function stopLibrary() {
	const run = running;
	if (!run) return;
	running = undefined;
	run.stop.abort();
	run.worker.terminate();
	for (const pending of run.calls.values()) pending.reject(new Error('Stopped'));
	for (const wake of run.waiting) wake();
	library.counts = empty();
	library.syncing = false;
}

/** One tab at a time fetches; the others are told what it finds. */
function lead(run: Running) {
	if (run.leading) return;
	run.leading = true;
	const begin = () => {
		void call(run, { type: 'lead', on: true }).catch(() => {});
		void syncBookmarks(run);
	};
	if (!navigator.locks) return begin();
	void navigator.locks
		.request(`${DATABASE}:${run.did}`, { signal: run.stop.signal }, () => {
			begin();
			// Held for as long as this tab lives.
			return new Promise<void>((resolve) =>
				run.stop.signal.addEventListener('abort', () => resolve())
			);
		})
		.catch(() => {});
}

/** Hands the worker the account's repository when it is newer than the one last read. */
async function readRepo(run: Running) {
	try {
		const archive = await accountRepo(run.did);
		if (running !== run || (archive.rev && archive.rev === run.rev)) return;
		run.rev = archive.rev;
		await call(run, { type: 'archive', bytes: archive.bytes });
	} catch {
		// Not on the mirror, or offline: saved posts are still kept.
	}
}
/** Called when a newer copy of the repository has arrived in the background. */
export function refreshLibrary() {
	if (running) void readRepo(running);
}

/**
 * Saved posts are private, so they are not in the repository: they are read from the top
 * until a page holds nothing new, and once a day all the way through to notice removals.
 */
function syncBookmarks(run: Running): Promise<void> {
	if (run.bookmarks) return run.bookmarks;
	if (Date.now() - run.bookmarksAt < 60_000) return Promise.resolve();
	let begun: () => void = () => {};
	run.bookmarksBegun = new Promise<void>((resolve) => (begun = resolve));
	run.bookmarks = (async () => {
		await run.opened;
		const started = Date.now();
		const last = await call<number | undefined>(run, { type: 'meta', name: 'bookmarks' });
		const full = !last || started - last > DAY;
		const listed: string[] = [];
		let cursor: string | undefined;
		do {
			const page = await get('app.bsky.bookmark.getBookmarks', { limit: 100, cursor });
			// Saved posts are private: they are kept only for the account they were read as.
			if (running !== run || requestAccount() !== run.did) return;
			const change: Required<Pick<Change, 'docs' | 'refs'>> = { docs: [], refs: [] };
			const seen: PostView[] = [];
			for (const bookmark of page.bookmarks) {
				const uri = bookmark.subject.uri;
				listed.push(uri);
				if (bookmark.item.$type !== 'app.bsky.feed.defs#postView') continue;
				change.docs.push(toDoc(bookmark.item as PostView));
				seen.push(bookmark.item as PostView);
				const at = Date.parse(bookmark.createdAt ?? '') || started - listed.length;
				change.refs.push({ source: 'bookmarks', uri, at });
			}
			const uris = change.refs.map((ref) => ref.uri);
			const known = await call<boolean[]>(run, { type: 'known', source: 'bookmarks', uris });
			await call(run, { type: 'change', change });
			await call(run, { type: 'views', posts: seen });
			begun();
			cursor = page.cursor;
			if (!full && known.every(Boolean)) return;
		} while (cursor);
		await call(run, { type: 'unlisted', source: 'bookmarks', uris: listed, started });
		await call(run, { type: 'meta', name: 'bookmarks', value: started });
	})()
		.catch(() => {})
		.finally(() => {
			begun();
			run.bookmarks = undefined;
			run.bookmarksAt = Date.now();
		});
	return run.bookmarks;
}

/** Called when the reader opens their posts: brings them up to date now. */
export function wakeLibrary() {
	if (!running) return;
	lead(running);
	if (running.leading) void syncBookmarks(running);
}

/** Records at once what the reader just did, ahead of the copies that will confirm it. */
export function noteLibrary(source: Source, post: PostView, on: boolean) {
	const run = running;
	if (!run) return;
	const now = Date.now();
	// A post still being sent is held in reactive state, which cannot be handed over as is.
	post = $state.snapshot(post) as PostView;
	if (on) void call(run, { type: 'views', posts: [post] }).catch(() => {});
	const ref: Ref = { source, uri: post.uri, at: now };
	const change: Change = on
		? { docs: [toDoc(post)], refs: [ref] }
		: { refs: [{ ...ref, off: now }] };
	void call(run, { type: 'change', change }).catch(() => {});
}

/**
 * A page of one collection, newest first, narrowed by a query. It is found on this device
 * and shown from the copies kept here; the posts as they are now follow through `fresh`,
 * with those that no longer exist in `lost`. Only posts never seen before are waited for.
 * While older posts are still being fetched, a search follows them.
 */
export async function libraryPage(
	source: Source,
	q: string,
	me: string,
	cursor: string | undefined,
	fresh?: (posts: PostView[], lost: string[]) => void
): Promise<{ items: { post: PostView }[]; cursor?: string }> {
	if (me) startLibrary(me);
	const run = running;
	if (!run) return { items: [] };
	await run.opened;
	if (source !== 'bookmarks') await run.listed;
	else if (!cursor) {
		lead(run);
		if (run.leading) void syncBookmarks(run);
		// What is kept is shown at once; a first visit waits for the newest saved posts.
		if (!library.counts.bookmarks.total) await run.bookmarksBegun;
	}
	let found: PageResult;
	for (;;) {
		found = await call<PageResult>(run, { type: 'page', source, q, me, cursor, limit: PAGE });
		if (running !== run) return { items: [] };
		if (found.uris.length) break;
		cursor = found.cursor ?? cursor;
		if (found.done) {
			// Saved posts still being read may continue past what looks like the end.
			if (source !== 'bookmarks' || !run.bookmarks) break;
			await run.bookmarks;
		} else if (found.waiting) {
			// Older posts are being fetched; go on when more of them are there.
			await new Promise<void>((resolve) => {
				run.waiting.add(resolve);
				setTimeout(resolve, 5000);
			});
		}
	}
	const { uris } = found;
	const next = found.done ? undefined : found.cursor;
	const current = async () => {
		const { posts } = await get('app.bsky.feed.getPosts', { uris });
		const got = new Set<string>(posts.map((post) => post.uri));
		const lost = uris.filter((uri) => !got.has(uri));
		if (running === run) {
			void call(run, { type: 'views', posts }).catch(() => {});
			if (lost.length) void call(run, { type: 'check', uris: lost }).catch(() => {});
		}
		return { posts, lost };
	};
	const kept = found.views.filter((post) => !!post);
	if (!uris.length) return { items: [], cursor: next };
	if (kept.length === uris.length) {
		void current().then(
			({ posts, lost }) => fresh?.(posts, lost),
			() => {}
		);
		return { items: kept.map((post) => ({ post })), cursor: next };
	}
	const byUri = new Map<string, PostView>((await current()).posts.map((post) => [post.uri, post]));
	return {
		items: uris.flatMap((uri) => {
			const post = byUri.get(uri);
			return post ? [{ post }] : [];
		}),
		cursor: next
	};
}

/** Every post kept for an account, the most recently liked, saved or written first. */
export async function libraryDocs(did: string): Promise<Doc[]> {
	const db = await openDeviceDatabase(DATABASE, upgrade, VERSION);
	const tx = db.transaction(['docs', 'refs']);
	const all = <T>(store: string) =>
		new Promise<T[]>((resolve, reject) => {
			const request = tx.objectStore(store).getAll(accountRange(did));
			request.onsuccess = () => resolve(request.result as T[]);
			request.onerror = () => reject(request.error);
		});
	const [docs, refs] = await Promise.all([all<Doc>('docs'), all<Ref>('refs')]);
	const latest = new Map<string, number>();
	for (const ref of refs)
		if (!ref.off) latest.set(ref.uri, Math.max(latest.get(ref.uri) ?? 0, ref.at));
	return docs
		.filter((doc) => latest.has(doc.uri))
		.sort((a, b) => latest.get(b.uri)! - latest.get(a.uri)!);
}

/** Removes everything kept for an account, e.g. when it signs out. */
export async function wipeLibrary(did: string) {
	if (running?.did === did) stopLibrary();
	try {
		const db = await openDeviceDatabase(DATABASE, upgrade, VERSION);
		const tx = db.transaction(STORES, 'readwrite');
		for (const store of STORES) tx.objectStore(store).delete(accountRange(did));
	} catch {
		/* nothing stored */
	}
	try {
		// Vectors worked out from its posts, where semantic search was tried.
		const db = await openDeviceDatabase(EMBEDDINGS, (made) => made.createObjectStore('vectors'));
		db.transaction('vectors', 'readwrite').objectStore('vectors').delete(accountRange(did));
	} catch {
		/* nothing stored */
	}
}
