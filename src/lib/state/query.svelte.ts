import { errorMessage } from '../api.js';
import { persist, persistedEntries } from './persist.js';

/**
 * The app's request cache. Every one-shot read goes through here:
 *
 * - `query(key, fetch)` shows whatever is cached at once and refreshes it in the background
 * - `prefetch(key, fetch)` warms an entry ahead of a likely navigation
 * - `seed(key, data)` stores a partial view already on screen, to render until the full one arrives
 *
 * Concurrent requests for a key share one network call, and selected keys survive reloads.
 */
type Entry = { data: unknown; at: number };
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const LIMIT = 2000;
/** Data this recent is shown without asking the network again. */
const FRESH = 30_000;
/** Small, widely reused views worth keeping across reloads. */
const DURABLE = /^(profile|feed|list|pack|explore|collections):/;

function remember(key: string, data: unknown, at = Date.now()) {
	store.delete(key);
	store.set(key, { data, at });
	if (store.size > LIMIT) store.delete(store.keys().next().value!);
}

/** Share one request between a prefetch and the screen that needs its result. */
function request<T>(key: string, fetch: () => Promise<T>): Promise<T> {
	let pending = inflight.get(key) as Promise<T> | undefined;
	if (!pending) {
		pending = fetch().then((data) => {
			remember(key, data);
			if (DURABLE.test(key)) persist(`query:${key}`, data);
			return data;
		});
		inflight.set(key, pending);
		const done = () => inflight.get(key) === pending && inflight.delete(key);
		pending.then(done, done);
	}
	return pending;
}

export class Query<T> {
	data = $state.raw<T | undefined>();
	error = $state<string | null>(null);
	loading = $state(false);
	#key: string | null;
	#fetch: () => Promise<T>;

	constructor(key: string | null, fetch: () => Promise<T>, fresh = FRESH) {
		this.#key = key;
		this.#fetch = fetch;
		const hit = key === null ? undefined : store.get(key);
		this.data = hit?.data as T | undefined;
		if (hit && Date.now() - hit.at < fresh) return;
		// Start outside the reactive computation that created the query.
		queueMicrotask(() => void this.reload());
	}

	async reload() {
		this.loading = true;
		this.error = null;
		try {
			this.data = await (this.#key === null ? this.#fetch() : request(this.#key, this.#fetch));
		} catch (e) {
			this.error = errorMessage(e);
		} finally {
			this.loading = false;
		}
	}

	/** Local edit after a mutation; also updates the cached copy. */
	set(data: T) {
		this.data = data;
		if (this.#key !== null) remember(this.#key, data);
	}
}

/** A null key keeps a read local to this screen. `fresh` defaults to 30 seconds. */
export const query = <T>(
	key: string | null,
	fetch: () => Promise<T>,
	{ fresh }: { fresh?: number } = {}
) => new Query(key, fetch, fresh);

/** Warm the cache ahead of a likely navigation. Failures are left for the screen to report. */
export function prefetch<T>(key: string, fetch: () => Promise<T>): Promise<T | undefined> {
	const hit = store.get(key);
	if (hit && Date.now() - hit.at < FRESH) return Promise.resolve(hit.data as T);
	return request(key, fetch).catch(() => undefined);
}

/** Provide a stand-in for a key that has nothing yet. It is always refreshed when used. */
export function seed(key: string, data: unknown) {
	if (!store.has(key)) remember(key, data, 0);
}

export const cached = <T>(key: string) => store.get(key)?.data as T | undefined;

export function dropQueries(prefix = '') {
	for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
}

/** Bring back the durable entries of the account whose cache was just loaded. */
export function restoreQueries() {
	for (const [key, entry] of persistedEntries())
		if (key.startsWith('query:') && !store.has(key.slice(6)))
			// Restored data is shown immediately but treated as stale.
			remember(key.slice(6), entry.data, 0);
}
