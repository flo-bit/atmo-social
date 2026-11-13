import { errorMessage } from '../api.js';

type Entry = { data: unknown; at: number };
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const LIMIT = 120;
/** Data this recent is shown without asking the network again. */
const FRESH = 15_000;

function remember(key: string, data: unknown) {
	store.delete(key);
	store.set(key, { data, at: Date.now() });
	if (store.size > LIMIT) store.delete(store.keys().next().value!);
}

/** Share one request between a prefetch and the screen that needs its result. */
function request<T>(key: string, fetch: () => Promise<T>): Promise<T> {
	let pending = inflight.get(key) as Promise<T> | undefined;
	if (!pending) {
		pending = fetch().then((data) => {
			remember(key, data);
			return data;
		});
		inflight.set(key, pending);
		const done = () => inflight.get(key) === pending && inflight.delete(key);
		pending.then(done, done);
	}
	return pending;
}

/** One-shot request with stale-while-revalidate caching across navigation. */
export class Query<T> {
	data = $state.raw<T | undefined>();
	error = $state<string | null>(null);
	loading = $state(false);
	#key: string;
	#fetch: () => Promise<T>;

	constructor(key: string, fetch: () => Promise<T>) {
		this.#key = key;
		this.#fetch = fetch;
		const hit = store.get(key);
		this.data = hit?.data as T | undefined;
		if (hit && Date.now() - hit.at < FRESH) return;
		// Start outside the reactive computation that created the query.
		queueMicrotask(() => void this.reload());
	}

	async reload() {
		this.loading = true;
		this.error = null;
		try {
			this.data = await request(this.#key, this.#fetch);
		} catch (e) {
			this.error = errorMessage(e);
		} finally {
			this.loading = false;
		}
	}

	/** Local edit after a mutation; also updates the cached copy. */
	set(data: T) {
		this.data = data;
		remember(this.#key, data);
	}
}

export const query = <T>(key: string, fetch: () => Promise<T>) => new Query(key, fetch);

/** Warm the cache ahead of a likely navigation. Failures are left for the screen to report. */
export function prefetch<T>(key: string, fetch: () => Promise<T>): Promise<T | undefined> {
	const hit = store.get(key);
	if (hit && Date.now() - hit.at < FRESH) return Promise.resolve(hit.data as T);
	return request(key, fetch).catch(() => undefined);
}

export function dropQueries(prefix = '') {
	for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
}
