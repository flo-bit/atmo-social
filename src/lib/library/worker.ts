import { Archive } from '../repo/star-lite.js';
import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { toDoc, toView, type Doc, type Source } from './doc.js';
import { Index, type Change, type Ref } from './index.js';
import {
	accountRange,
	DATABASE,
	upgrade,
	VERSION,
	type FromWorker,
	type Listed,
	type Opened,
	type PageResult,
	type Request
} from './protocol.js';
import { compile } from './query.js';

// Keeps the account's saved, liked, own and reposted posts searchable on this device. It
// holds them in memory, stores them, and fetches the content of those it has only an
// address for, a few at a time, most recent first. All of it happens off the page's thread.

const PUBLIC = 'https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts';
const BATCH = 25;
/** Requests under way at once, and the rest between rounds: about 200 posts a second. */
const PARALLEL = 3;
const REST = 150;

const send = (message: FromWorker) => postMessage(message);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let did = '';
let db: IDBDatabase | undefined;
let channel: BroadcastChannel | undefined;
const index = new Index();
let following: Set<string> | undefined;

const request = <T>(made: IDBRequest<T>) =>
	new Promise<T>((resolve, reject) => {
		made.onsuccess = () => resolve(made.result);
		made.onerror = () => reject(made.error);
	});

async function open(account: string): Promise<Opened> {
	did = account;
	try {
		db = await new Promise<IDBDatabase>((resolve, reject) => {
			const opening = indexedDB.open(DATABASE, VERSION);
			opening.onupgradeneeded = (event) => {
				upgrade(opening.result);
				// Posts fetched before copies for showing were kept are fetched once more.
				if (event.oldVersion === 1) opening.transaction?.objectStore('docs').clear();
			};
			opening.onsuccess = () => resolve(opening.result);
			opening.onerror = () => reject(opening.error);
		});
		// A reset deletes the database; holding on to it would block that.
		db.onversionchange = () => {
			db?.close();
			db = undefined;
		};
		const tx = db.transaction(['docs', 'refs', 'gone', 'meta']);
		const range = accountRange(did);
		const all = <T>(store: string) => request<T[]>(tx.objectStore(store).getAll(range));
		const [docs, refs, goneAt, goneKeys, metaKeys, metaValues] = await Promise.all([
			all<Doc>('docs'),
			all<Ref>('refs'),
			all<number>('gone'),
			request(tx.objectStore('gone').getAllKeys(range)),
			request(tx.objectStore('meta').getAllKeys(range)),
			all<unknown>('meta')
		]);
		index.apply({
			docs,
			refs,
			gone: goneKeys.map((key, at) => [(key as string[])[1], goneAt[at]])
		});
		metaKeys.forEach((key, at) => meta.set((key as string[])[1], metaValues[at]));
		// Posts that are in no collection any more, e.g. since unliked.
		const kept = new Set(refs.map((ref) => ref.uri));
		const orphans = docs.filter((doc) => !kept.has(doc.uri)).map((doc) => doc.uri);
		if (orphans.length) commit({ dropDocs: orphans });
	} catch {
		// Private mode or a blocked database: what is fetched lasts for this visit only.
	}
	const follows = meta.get('following');
	if (Array.isArray(follows)) following = new Set(follows as string[]);
	channel = new BroadcastChannel(`${DATABASE}:${did}`);
	channel.onmessage = (event: MessageEvent<{ change?: Change; syncing?: boolean }>) => {
		if (event.data.change) index.apply(event.data.change);
		if (event.data.syncing !== undefined) elsewhere = event.data.syncing;
		report();
	};
	report();
	return { rev: meta.get('rev') as string | undefined };
}

const meta = new Map<string, unknown>();
function setMeta(name: string, value: unknown) {
	meta.set(name, value);
	try {
		db?.transaction('meta', 'readwrite').objectStore('meta').put(value, [did, name]);
	} catch {
		/* not stored */
	}
}

/** Applies a change here, stores it, and tells the account's other tabs. */
function commit(change: Change) {
	index.apply(change);
	// Tabs opened while this one fetches learn of it with the next change.
	channel?.postMessage({ change, syncing: running && !stalled });
	report();
	try {
		if (!db) return;
		const tx = db.transaction(['docs', 'refs', 'gone', 'views'], 'readwrite');
		const docs = tx.objectStore('docs');
		const refs = tx.objectStore('refs');
		const gone = tx.objectStore('gone');
		for (const uri of change.dropDocs ?? []) {
			docs.delete([did, uri]);
			tx.objectStore('views').delete([did, uri]);
		}
		for (const doc of change.docs ?? []) {
			docs.put(doc, [did, doc.uri]);
			gone.delete([did, doc.uri]);
		}
		for (const [uri, at] of change.gone ?? []) gone.put(at, [did, uri]);
		for (const [source, uri] of change.dropRefs ?? []) refs.delete([did, source, uri]);
		for (const ref of change.refs ?? []) refs.put(ref, [did, ref.source, ref.uri]);
	} catch {
		/* not stored; it is fetched again another time */
	}
}

// Progress, at most a few times a second.
let reporting = false;
/** Whether another tab is fetching. */
let elsewhere = false;
function report() {
	if (reporting) return;
	reporting = true;
	setTimeout(() => {
		reporting = false;
		send({ progress: { counts: index.counts(), syncing: (running && !stalled) || elsewhere } });
	}, 250);
}

// Fetching.

let leading = false;
let running = false;
/** Waiting to try again after requests failed. */
let stalled = false;
let queue: string[] = [];

type PostView = AppBskyFeedDefs.PostView;
/** Keeps posts as they are now, for showing them at once another time. */
function keepViews(posts: PostView[]) {
	try {
		const store = db?.transaction('views', 'readwrite').objectStore('views');
		for (const post of posts) store?.put(toView(post), [did, post.uri]);
	} catch {
		/* not kept; they are fetched when shown */
	}
}

/** The posts among `uris` that exist; null when the request should be tried again. */
async function fetchPosts(uris: string[]): Promise<PostView[] | null> {
	const query = uris.map((uri) => `uris=${encodeURIComponent(uri)}`).join('&');
	let response: Response;
	try {
		response = await fetch(`${PUBLIC}?${query}`);
	} catch {
		return null;
	}
	if (response.status === 400 && uris.length > 1) {
		// One malformed address fails the whole request; ask one at a time.
		const docs: PostView[] = [];
		for (const uri of uris) {
			const single = await fetchPosts([uri]);
			if (!single) return null;
			docs.push(...single);
		}
		return docs;
	}
	if (response.status === 400) return [];
	if (!response.ok) return null;
	try {
		const { posts } = (await response.json()) as { posts?: PostView[] };
		return Array.isArray(posts) ? posts : null;
	} catch {
		return null;
	}
}

async function hydrate() {
	if (running || !leading) return;
	running = true;
	channel?.postMessage({ syncing: true });
	report();
	let failures = 0;
	try {
		while (leading) {
			if (!queue.length) queue = index.missing(Date.now());
			if (!queue.length) break;
			const batches = Array.from({ length: PARALLEL }, () => queue.splice(0, BATCH)).filter(
				(batch) => batch.length
			);
			const results = await Promise.all(batches.map(fetchPosts));
			const now = Date.now();
			const change: Required<Pick<Change, 'docs' | 'gone'>> = { docs: [], gone: [] };
			let failed = false;
			results.forEach((posts, at) => {
				if (!posts) {
					failed = true;
					queue.unshift(...batches[at]);
					return;
				}
				const found = new Set<string>(posts.map((post) => post.uri));
				change.docs.push(...posts.map(toDoc));
				keepViews(posts);
				for (const uri of batches[at]) if (!found.has(uri)) change.gone.push([uri, now]);
			});
			if (change.docs.length || change.gone.length) commit(change);
			if (failed) {
				failures++;
				stalled = true;
				report();
				await sleep(Math.min(300_000, 2000 * 2 ** failures));
				stalled = false;
			} else {
				failures = 0;
				await sleep(REST);
			}
		}
	} finally {
		running = false;
		channel?.postMessage({ syncing: false });
		report();
	}
}

/** Puts posts that were just added in front of whatever is being fetched. */
function soon(change: Change) {
	const uris = (change.refs ?? []).filter((ref) => !ref.off).map((ref) => ref.uri);
	if (running && uris.length) queue.unshift(...uris.slice(0, 200));
	void hydrate();
}

// Reading the account's own repository.

const S32 = '234567abcdefghijklmnopqrstuvwxyz';
/** The time a record key was made, in milliseconds; undefined for keys that are not times. */
function keyTime(rkey: string): number | undefined {
	if (rkey.length !== 13) return undefined;
	let micros = 0;
	for (let at = 0; at < 11; at++) {
		const value = S32.indexOf(rkey[at]);
		if (value < 0) return undefined;
		micros = micros * 32 + value;
	}
	return Math.floor(micros / 1000);
}
const madeAt = (value: Record<string, unknown>) => Date.parse(String(value.createdAt)) || 0;
const POST = /^at:\/\/[^/]+\/app\.bsky\.feed\.post\/[^/]+$/;

function readArchive(bytes: Uint8Array) {
	const archive = new Archive(bytes);
	const owner = archive.did ?? did;
	if (owner !== did) throw new Error('Not this account');
	// Nothing in the copy is newer than its last change.
	const taken = (archive.rev && keyTime(archive.rev)) || Date.now();
	const subjects = (collection: string): Listed[] =>
		archive.records(collection).flatMap(({ rkey, value }) => {
			const uri = (value.subject as { uri?: unknown } | undefined)?.uri;
			return typeof uri === 'string' && POST.test(uri)
				? [{ uri, at: keyTime(rkey) ?? madeAt(value), key: rkey }]
				: [];
		});
	list('likes', subjects('app.bsky.feed.like'), taken);
	list('reposts', subjects('app.bsky.feed.repost'), taken);
	list(
		'posts',
		archive.records('app.bsky.feed.post').map(({ rkey, value }) => ({
			uri: `at://${did}/app.bsky.feed.post/${rkey}`,
			at: madeAt(value) || keyTime(rkey) || 0
		})),
		taken
	);
	const follows = archive
		.records('app.bsky.graph.follow')
		.flatMap(({ value }) => (typeof value.subject === 'string' ? [value.subject] : []));
	following = new Set(follows);
	setMeta('following', follows);
	if (archive.rev) setMeta('rev', archive.rev);
}

function list(source: Source, items: Listed[], taken: number) {
	const change = index.diff(source, items, taken);
	if (change.refs?.length || change.dropRefs?.length) commit(change);
	void hydrate();
}

/** Drops posts the reader could not be shown, if they turn out not to exist any more. */
async function check(uris: string[]) {
	const posts = await fetchPosts(uris.slice(0, BATCH));
	if (!posts) return;
	const found = new Set<string>(posts.map((post) => post.uri));
	const lost = uris.filter((uri) => !found.has(uri));
	if (lost.length)
		commit({ dropDocs: lost, gone: lost.map((uri): [string, number] => [uri, Date.now()]) });
}

let compiled: { key: string; test: ReturnType<typeof compile> } | undefined;
async function page(message: Extract<Request, { type: 'page' }>): Promise<PageResult> {
	const key = `${message.me}\n${message.q}`;
	if (compiled?.key !== key)
		compiled = { key, test: compile(message.q, message.me || undefined, () => following) };
	const fetching = (running && !stalled) || elsewhere;
	const found = index.page(message.source, compiled.test, message.cursor, message.limit, fetching);
	return {
		...found,
		views: await views(found.uris),
		waiting: !found.done && found.uris.length < message.limit
	};
}

/** The kept posts, each with what is known here of how the viewer stands with it. */
async function views(uris: string[]): Promise<(PostView | undefined)[]> {
	if (!db || !uris.length) return uris.map(() => undefined);
	try {
		const store = db.transaction('views').objectStore('views');
		const kept = await Promise.all(
			uris.map((uri) => request<PostView | undefined>(store.get([did, uri])))
		);
		const record = (source: Source, collection: string, uri: string) => {
			const key = index.ref(source, uri)?.key;
			return key ? `at://${did}/${collection}/${key}` : undefined;
		};
		return kept.map((post) => {
			if (!post) return undefined;
			const viewer = {
				like: record('likes', 'app.bsky.feed.like', post.uri),
				repost: record('reposts', 'app.bsky.feed.repost', post.uri),
				bookmarked: index.has('bookmarks', post.uri)
			};
			return { ...post, viewer } as PostView;
		});
	} catch {
		return uris.map(() => undefined);
	}
}

async function handle(message: Request): Promise<unknown> {
	switch (message.type) {
		case 'open':
			return open(message.did);
		case 'lead':
			leading = message.on;
			// The tab that was fetching has gone, or this one would not have been chosen.
			if (leading) elsewhere = false;
			if (leading) void hydrate();
			return;
		case 'archive':
			return readArchive(message.bytes);
		case 'listing':
			return list(message.source, message.items, message.taken);
		case 'change':
			commit(message.change);
			return soon(message.change);
		case 'known':
			return message.uris.map((uri) => index.has(message.source, uri));
		case 'unlisted': {
			const change = index.unlisted(message.source, new Set(message.uris), message.started);
			if (change.dropRefs?.length) commit(change);
			return;
		}
		case 'page':
			return page(message);
		case 'check':
			// Not waited for: other requests go on meanwhile.
			return void check(message.uris);
		case 'views':
			return keepViews(message.posts);
		case 'meta':
			if (message.value !== undefined) setMeta(message.name, message.value);
			return meta.get(message.name);
	}
}

// Requests are answered in the order they came, so that none is read before `open` is done.
let last: Promise<unknown> = Promise.resolve();
addEventListener('message', (event: MessageEvent<Request & { id: number }>) => {
	const { id, ...message } = event.data;
	last = last
		.then(() => handle(message as Request))
		.then(
			(result) => send({ id, result }),
			(error) => send({ id, error: error instanceof Error ? error.message : String(error) })
		);
});
