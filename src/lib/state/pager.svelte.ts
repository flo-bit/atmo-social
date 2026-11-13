import { errorMessage } from '../api.js';
import { persist, persisted } from './persist.js';

export type Page<T> = { items: T[]; cursor?: string };
type Options<T> = {
	/** Identity of an item; duplicates across pages are dropped. */
	key?: (item: T) => string;
	/** Identity used only to tell whether a refreshed first page differs. Defaults to `key`. */
	id?: (item: T) => string;
	/** Keep the first page across reloads under this name. */
	persist?: string;
	/**
	 * When a restored list turns out to be outdated while the reader is scrolled into it,
	 * hold the new page in `pending` instead of swapping content under them.
	 */
	deferSwap?: boolean;
};

/** Cursor-paginated list with loading and error state. */
export class Pager<T> {
	items = $state.raw<T[]>([]);
	loading = $state(false);
	loaded = $state(false);
	done = $state(false);
	error = $state<string | null>(null);
	/** A newer first page waiting to be shown; see `deferSwap`. */
	pending = $state.raw<Page<T> | null>(null);
	#cursor: string | undefined;
	#generation = 0;
	/** Showing a restored snapshot whose cursor is unknown. */
	#stale = false;
	#fetch: (cursor: string | undefined) => Promise<Page<T>>;
	#options: Options<T>;

	constructor(
		fetch: (cursor: string | undefined) => Promise<Page<T>>,
		options: Options<T> | ((item: T) => string) = {}
	) {
		this.#fetch = fetch;
		this.#options = typeof options === 'function' ? { key: options } : options;
		const saved = this.#options.persist && persisted(`pager:${this.#options.persist}`);
		const items = (saved && (saved.data as { items?: T[] }).items) || undefined;
		if (items?.length) {
			this.items = items;
			this.loaded = true;
			this.#stale = true;
			queueMicrotask(() => void this.revalidate());
		}
	}

	get empty() {
		return this.loaded && !this.items.length && !this.error;
	}

	#apply(page: Page<T>) {
		this.items = page.items;
		this.#cursor = page.cursor;
		// An unchanged or missing cursor ends pagination.
		this.done = !page.cursor;
		this.loaded = true;
		this.pending = null;
		this.#stale = false;
		if (this.#options.persist) persist(`pager:${this.#options.persist}`, { items: page.items });
	}

	async more() {
		if (this.#stale) return this.revalidate(true);
		if (this.loading || this.done) return;
		const generation = this.#generation;
		const first = !this.loaded;
		this.loading = true;
		this.error = null;
		try {
			const page = await this.#fetch(this.#cursor);
			if (generation !== this.#generation) return;
			if (first) return this.#apply(page);
			let items = page.items;
			const key = this.#options.key;
			if (key) {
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
			this.done = !page.cursor;
		} catch (e) {
			if (generation !== this.#generation) return;
			this.error = errorMessage(e);
		} finally {
			if (generation === this.#generation) this.loading = false;
		}
	}

	/** Replace the list with a fresh first page. */
	async refresh() {
		if (this.pending) return this.#apply(this.pending);
		const generation = ++this.#generation;
		this.loading = true;
		this.error = null;
		try {
			const page = await this.#fetch(undefined);
			if (generation !== this.#generation) return;
			this.#apply(page);
		} catch (e) {
			if (generation !== this.#generation) return;
			this.error = errorMessage(e);
		} finally {
			if (generation === this.#generation) this.loading = false;
		}
	}

	/**
	 * Quietly bring a shown list up to date. Unlike `refresh`, a failure keeps what is on
	 * screen, and with `deferSwap` a changed page waits for the reader.
	 */
	async revalidate(force = false) {
		if (this.pending) return force ? this.#apply(this.pending) : undefined;
		if (this.loading) return;
		const generation = ++this.#generation;
		this.loading = true;
		try {
			const page = await this.#fetch(undefined);
			if (generation !== this.#generation) return;
			const key = this.#options.id ?? this.#options.key;
			const changed =
				!key ||
				!page.items.length !== !this.items.length ||
				(page.items.length > 0 && key(page.items[0]) !== key(this.items[0]));
			if (!force && changed && this.#options.deferSwap && scrollY > 400) this.pending = page;
			else this.#apply(page);
		} catch (e) {
			if (generation !== this.#generation) return;
			if (force) this.error = errorMessage(e);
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
const LIMIT = 120;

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
