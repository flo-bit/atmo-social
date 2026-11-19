import { SOURCES, type Doc, type Source } from './doc.js';
import { entryOf, type Entry } from './query.js';

// The kept posts as they are held in memory: which posts each collection contains, newest
// first, and the searchable form of every post whose content has been fetched.

/** A post's place in a collection. `off` marks one removed here that a mirror may still list. */
export type Ref = {
	source: Source;
	uri: string;
	at: number;
	off?: number;
	/** The key of the like or repost record, once the account's repository has shown it. */
	key?: string;
};
/** One step of bringing the kept posts up to date; applied in memory, stored, and shared. */
export type Change = {
	docs?: Doc[];
	/** Posts whose content is no longer to be kept. */
	dropDocs?: string[];
	refs?: Ref[];
	dropRefs?: [Source, string][];
	gone?: [string, number][];
};
export type Counts = Record<Source, { total: number; indexed: number }>;

/** A mirror's copy can trail the account by a few minutes; younger changes are left alone. */
const LAG = 10 * 60_000;
/** A post that could not be fetched is asked for again after this long. */
const RETRY = 30 * 24 * 3600_000;

const before = (a: Ref, b: { at: number; uri: string }) =>
	a.at !== b.at ? a.at > b.at : a.uri < b.uri;
const key = (source: Source, uri: string) => `${source}\n${uri}`;
const lists = <T>(make: () => T) =>
	Object.fromEntries(SOURCES.map((source) => [source, make()])) as Record<Source, T>;

export class Index {
	#entries = new Map<string, Entry>();
	#refs = new Map<string, Ref>();
	#off = new Map<string, Ref>();
	#gone = new Map<string, number>();
	#lists = lists<Ref[]>(() => []);
	/** Lists that had refs appended and need sorting before they are read. */
	#unsorted = new Set<Source>();

	apply(change: Change) {
		for (const uri of change.dropDocs ?? []) this.#entries.delete(uri);
		for (const doc of change.docs ?? []) {
			this.#entries.set(doc.uri, entryOf(doc));
			this.#gone.delete(doc.uri);
		}
		for (const [uri, at] of change.gone ?? []) if (!this.#entries.has(uri)) this.#gone.set(uri, at);
		for (const [source, uri] of change.dropRefs ?? []) this.#drop(source, uri);
		for (const ref of change.refs ?? []) {
			this.#drop(ref.source, ref.uri);
			if (ref.off) this.#off.set(key(ref.source, ref.uri), ref);
			else {
				this.#refs.set(key(ref.source, ref.uri), ref);
				this.#lists[ref.source].push(ref);
				this.#unsorted.add(ref.source);
			}
		}
	}

	#drop(source: Source, uri: string) {
		const id = key(source, uri);
		this.#off.delete(id);
		const ref = this.#refs.get(id);
		if (!ref) return;
		this.#refs.delete(id);
		const list = this.#list(source);
		const at = this.#position(list, ref);
		if (list[at] === ref) list.splice(at, 1);
	}

	#list(source: Source): Ref[] {
		const list = this.#lists[source];
		if (this.#unsorted.delete(source)) list.sort((a, b) => (before(a, b) ? -1 : 1));
		return list;
	}

	/** Where `ref` is, or would be put, in a list that is newest first. */
	#position(list: Ref[], ref: { at: number; uri: string }): number {
		let low = 0;
		let high = list.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (before(list[middle], ref)) low = middle + 1;
			else high = middle;
		}
		return low;
	}

	has(source: Source, uri: string) {
		return this.#refs.has(key(source, uri));
	}
	ref(source: Source, uri: string) {
		return this.#refs.get(key(source, uri));
	}

	/**
	 * The next `limit` posts of a collection that pass `test`, newest first, after `cursor`.
	 * Without a test every post counts, fetched or not; with one, only those that can be read.
	 * `wait` stops a search at the first post still to be fetched, so that it can go on from
	 * there once that post has arrived. `done` says the collection has been read to its end.
	 */
	page(
		source: Source,
		test: ((entry: Entry) => boolean) | null,
		cursor: string | undefined,
		limit: number,
		wait = false
	): { uris: string[]; cursor?: string; done: boolean } {
		const list = this.#list(source);
		let at = 0;
		if (cursor) {
			const split = cursor.indexOf('|');
			const last = { at: Number(cursor.slice(0, split)), uri: cursor.slice(split + 1) };
			at = this.#position(list, last);
			if (list[at]?.uri === last.uri) at++;
		}
		const uris: string[] = [];
		for (; at < list.length && uris.length < limit; at++) {
			const ref = list[at];
			if (this.#gone.has(ref.uri) && !this.#entries.has(ref.uri)) continue;
			if (test) {
				const entry = this.#entries.get(ref.uri);
				if (!entry && wait) break;
				if (!entry || !test(entry)) continue;
			}
			uris.push(ref.uri);
		}
		const last = list[at - 1];
		return { uris, cursor: last ? `${last.at}|${last.uri}` : cursor, done: at >= list.length };
	}

	/** Posts in any collection whose content has not been fetched, the most recent first. */
	missing(now: number): string[] {
		const found = new Map<string, number>();
		for (const ref of this.#refs.values()) {
			if (this.#entries.has(ref.uri)) continue;
			const tried = this.#gone.get(ref.uri);
			if (tried !== undefined && now - tried < RETRY) continue;
			if ((found.get(ref.uri) ?? -Infinity) < ref.at) found.set(ref.uri, ref.at);
		}
		return [...found].sort((a, b) => b[1] - a[1]).map(([uri]) => uri);
	}

	/**
	 * What has to change for a collection to hold exactly `items`, as listed by a copy of
	 * the account taken at `taken`. Changes made here since then are kept.
	 */
	diff(source: Source, items: { uri: string; at: number; key?: string }[], taken: number): Change {
		const settled = taken - LAG;
		const listed = new Set<string>();
		const change: Required<Pick<Change, 'refs' | 'dropRefs'>> = { refs: [], dropRefs: [] };
		for (const { uri, at, key: record } of items) {
			if (listed.has(uri)) continue;
			listed.add(uri);
			const id = key(source, uri);
			const off = this.#off.get(id);
			// Removed here after the copy was taken: the copy has not caught up.
			if (off && off.off! > settled) continue;
			const ref = this.#refs.get(id);
			if (!ref || ref.at !== at || ref.key !== record)
				change.refs.push(record ? { source, uri, at, key: record } : { source, uri, at });
		}
		for (const ref of this.#list(source))
			if (!listed.has(ref.uri) && ref.at < settled) change.dropRefs.push([source, ref.uri]);
		for (const ref of this.#off.values())
			if (ref.source === source && !listed.has(ref.uri) && ref.off! < settled)
				change.dropRefs.push([source, ref.uri]);
		return change;
	}

	/** Refs of a collection that a complete listing begun at `started` did not contain. */
	unlisted(source: Source, listed: Set<string>, started: number): Change {
		return {
			dropRefs: this.#list(source)
				.filter((ref) => !listed.has(ref.uri) && ref.at < started - LAG)
				.map((ref): [Source, string] => [source, ref.uri])
		};
	}

	/** How many posts each collection holds, and how many of them can be searched. */
	counts(): Counts {
		const counts = lists(() => ({ total: 0, indexed: 0 }));
		for (const ref of this.#refs.values()) {
			if (this.#entries.has(ref.uri)) counts[ref.source].indexed++;
			else if (this.#gone.has(ref.uri)) continue;
			counts[ref.source].total++;
		}
		return counts;
	}
}
