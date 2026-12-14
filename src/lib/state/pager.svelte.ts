import { errorMessage } from '../api.js';
import { persist, persisted } from './persist.js';

export type Page<T> = { items: T[]; cursor?: string };
type Options<T> = {
	/** Stop any background work owned by the discarded list. */
	onInvalidate?: () => void;
	/** Identity of an item; duplicates across pages are dropped. */
	key?: (item: T) => string;
	/** Identity used only to tell whether a refreshed first page differs. Defaults to `key`. */
	id?: (item: T) => string;
	/** Keep the first page across reloads under this name. */
	persist?: string;
	/**
	 * Whether the kept page's cursor is kept too (the default). Without it, a restored page
	 * is shown until the reader goes on, which then starts from a fresh first page.
	 */
	persistCursor?: boolean;
	/**
	 * When a restored list turns out to be outdated while it is on screen, hold the new page
	 * in `pending` instead of swapping content under the reader. It is not offered: the
	 * reader gets newer items by refreshing the list.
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
	/** A newer first page held back; see `deferSwap`. */
	pending = $state.raw<Page<T> | null>(null);
	/** Set by the view while the list is on screen. */
	shown = false;
	/** Views holding on to this list; it stays in the cache meanwhile. */
	held = 0;
	/** A restored snapshot that has not been compared with the network yet. */
	#unchecked = false;
	/** The cursor came with a restored snapshot and may no longer be accepted. */
	#restored = false;
	#cursor: string | undefined;
	#consumed = new Set<string>();
	#generation = 0;
	/** Showing a restored snapshot whose cursor is unknown, as older versions saved them. */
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
		const data = saved ? (saved.data as { items?: T[]; cursor?: string | null }) : undefined;
		if (data?.items?.length) {
			this.items = data.items;
			this.loaded = true;
			// With its cursor, the restored list goes on from where it ends.
			if (data.cursor === undefined) this.#stale = true;
			else {
				this.#cursor = data.cursor ?? undefined;
				this.done = !data.cursor;
				this.#restored = true;
			}
			this.#unchecked = true;
			queueMicrotask(() => {
				if (this.#unchecked) void this.revalidate();
			});
		}
	}

	get empty() {
		return this.loaded && !this.items.length && !this.error;
	}

	#apply(page: Page<T>) {
		this.items = page.items;
		this.#cursor = page.cursor;
		this.#consumed.clear();
		this.done = !page.cursor;
		this.loaded = true;
		this.pending = null;
		this.#stale = false;
		this.#restored = false;
		if (this.#options.persist)
			persist(
				`pager:${this.#options.persist}`,
				this.#options.persistCursor === false
					? { items: page.items }
					: { items: page.items, cursor: page.cursor ?? null }
			);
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
			// Keep the last page, but never automatically request a successful page twice.
			if (this.#cursor) this.#consumed.add(this.#cursor);
			this.#cursor = page.cursor;
			this.done = !page.cursor || this.#consumed.has(page.cursor);
			this.#restored = false;
		} catch (e) {
			if (generation !== this.#generation) return;
			this.error = errorMessage(e);
			// Trying again starts over from a fresh first page.
			if (this.#restored) this.#stale = true;
		} finally {
			if (generation === this.#generation) this.loading = false;
		}
		// The view may have asked for the next page before the snapshot could be checked.
		if (this.#unchecked && !this.loading) void this.revalidate();
	}

	/** Replace the list with a fresh first page. */
	async refresh() {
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
		this.#unchecked = false;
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
			const defer = !force && this.#options.deferSwap;
			if (defer && changed && this.shown) this.pending = page;
			// Nothing newer: what has been read on to stays.
			else if (defer && !changed && this.items.length > page.items.length) this.#stale = false;
			else this.#apply(page);
		} catch (e) {
			if (generation !== this.#generation) return;
			if (force) this.error = errorMessage(e);
		} finally {
			if (generation === this.#generation) this.loading = false;
		}
	}

	/** Discard pending work before a cache or account change can redirect its writes. */
	invalidate() {
		this.#unchecked = false;
		this.#generation++;
		this.#options.onInvalidate?.();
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
	if (cache.size > LIMIT)
		for (const [old, entry] of cache)
			if (!entry.held) {
				cache.delete(old);
				break;
			}
	return hit;
}
export function dropPagers(match: string | ((key: string) => boolean) = '') {
	for (const [key, list] of cache) {
		if (typeof match === 'string' ? !key.startsWith(match) : !match(key)) continue;
		// Prefix evictions after a mutation leave mounted lists in use. Account and
		// variant changes, on the other hand, replace those lists completely.
		if (!match || typeof match === 'function') list.invalidate();
		cache.delete(key);
	}
}
