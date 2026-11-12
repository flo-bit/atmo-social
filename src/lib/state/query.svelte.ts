import { errorMessage } from '../api.js';

const store = new Map<string, unknown>();
const LIMIT = 80;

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
		this.data = store.get(key) as T | undefined;
		// Start outside the reactive computation that created the query.
		queueMicrotask(() => void this.reload());
	}

	async reload() {
		this.loading = true;
		this.error = null;
		try {
			const data = await this.#fetch();
			this.data = data;
			store.delete(this.#key);
			store.set(this.#key, data);
			if (store.size > LIMIT) store.delete(store.keys().next().value!);
		} catch (e) {
			this.error = errorMessage(e);
		} finally {
			this.loading = false;
		}
	}

	/** Local edit after a mutation; also updates the cached copy. */
	set(data: T) {
		this.data = data;
		store.set(this.#key, data);
	}
}

export const query = <T>(key: string, fetch: () => Promise<T>) => new Query(key, fetch);
export function dropQueries(prefix = '') {
	for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
}
