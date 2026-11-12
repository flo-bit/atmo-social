import { errorMessage } from '../api.js';

export type Page<T> = { items: T[]; cursor?: string };

/** Cursor-paginated list with loading and error state. */
export class Pager<T> {
	items = $state.raw<T[]>([]);
	loading = $state(false);
	loaded = $state(false);
	done = $state(false);
	error = $state<string | null>(null);
	#cursor: string | undefined;
	#generation = 0;
	#fetch: (cursor: string | undefined) => Promise<Page<T>>;
	#key?: (item: T) => string;

	constructor(fetch: (cursor: string | undefined) => Promise<Page<T>>, key?: (item: T) => string) {
		this.#fetch = fetch;
		this.#key = key;
	}

	get empty() {
		return this.loaded && !this.items.length && !this.error;
	}

	async more() {
		if (this.loading || this.done) return;
		const generation = this.#generation;
		this.loading = true;
		this.error = null;
		try {
			const page = await this.#fetch(this.#cursor);
			if (generation !== this.#generation) return;
			let items = page.items;
			if (this.#key) {
				const key = this.#key;
				const seen = new Set(this.items.map(key));
				items = items.filter((item) => {
					const k = key(item);
					if (seen.has(k)) return false;
					seen.add(k);
					return true;
				});
			}
			this.items = [...this.items, ...items];
			this.#cursor = page.cursor;
			// An unchanged or missing cursor ends pagination.
			this.done = !page.cursor;
			this.loaded = true;
		} catch (e) {
			if (generation !== this.#generation) return;
			this.error = errorMessage(e);
		} finally {
			if (generation === this.#generation) this.loading = false;
		}
	}

	async refresh() {
		const generation = ++this.#generation;
		this.loading = true;
		this.error = null;
		try {
			const page = await this.#fetch(undefined);
			if (generation !== this.#generation) return;
			this.items = page.items;
			this.#cursor = page.cursor;
			this.done = !page.cursor;
			this.loaded = true;
		} catch (e) {
			if (generation !== this.#generation) return;
			this.error = errorMessage(e);
		} finally {
			if (generation === this.#generation) this.loading = false;
		}
	}

	/** Local edits after a mutation, e.g. removing a deleted item. */
	update(fn: (items: T[]) => T[]) {
		this.items = fn(this.items);
	}
}

const cache = new Map<string, Pager<any>>();
const LIMIT = 40;

/** Keep lists alive across navigation so going back restores content and scroll position. */
export function pager<T>(key: string, create: () => Pager<T>): Pager<T> {
	let hit = cache.get(key);
	if (hit) cache.delete(key);
	else hit = create();
	cache.set(key, hit);
	if (cache.size > LIMIT) cache.delete(cache.keys().next().value!);
	return hit;
}
export function dropPagers(prefix = '') {
	for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
}
