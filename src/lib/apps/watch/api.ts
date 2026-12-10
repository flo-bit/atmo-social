import {
	FAVORITE_SLOTS,
	LIST_ITEM_COLLECTION,
	REVIEW_COLLECTION,
	pickFavoritesList,
	recordPoster,
	reviewFromRecord,
	supportedCreativeWorkType,
	yearOf,
	type MediaSummary,
	type ReviewCardModel,
	type ReviewRecordInput
} from '@atmo-dev/kit/watch-data';

// Films and shows are read from atmo.watch's public index. It holds Popfeed's records of every
// kind (music, books, games too); only films and shows are kept here.
export const WATCH_HOST = 'https://atmo.watch';
export { LIST_ITEM_COLLECTION, REVIEW_COLLECTION };

type Param = string | number | boolean | readonly string[] | undefined;

/** A query of atmo.watch's index. Lists of DIDs go comma-separated, which the index reads. */
export async function xrpc<T>(
	method: string,
	params: Record<string, Param> = {},
	{ signal }: { signal?: AbortSignal } = {}
): Promise<T> {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value === undefined) continue;
		search.set(key, Array.isArray(value) ? value.join(',') : String(value));
	}
	const res = await fetch(
		`${WATCH_HOST}/xrpc/${method}?${search}`,
		signal ? { signal } : undefined
	);
	const body = await res.json().catch(() => ({}));
	if (!res.ok || body.error) {
		// A server error says nothing the reader can use.
		const said = res.status < 500 && typeof body.message === 'string' ? body.message : '';
		throw Object.assign(new Error(said || 'atmo.watch is unavailable'), { status: res.status });
	}
	return body as T;
}

/** A title as the index's own queries give it. */
export type MediaRow = {
	creativeWorkType: string;
	tmdbId: number;
	title?: string;
	posterUrl?: string;
	/** The poster blob on the record, by its CID. */
	posterCid?: string;
	releaseDate?: string;
};

/** A row in the shape Kit's cards take; undefined for anything but a film or show. */
export function mediaOf(did: string, row: MediaRow): MediaSummary | undefined {
	const creativeWorkType = supportedCreativeWorkType(row.creativeWorkType);
	if (!creativeWorkType || !Number.isSafeInteger(row.tmdbId) || row.tmdbId <= 0) return undefined;
	const poster = recordPoster(did, {
		poster: row.posterCid ? { cid: row.posterCid } : undefined,
		posterUrl: row.posterUrl
	});
	const title = row.title?.trim() ?? '';
	// Nothing to show for it: no name and no picture.
	if (!title && !poster) return undefined;
	return { creativeWorkType, tmdbId: row.tmdbId, title, poster, year: yearOf(row.releaseDate) };
}

export type Page<T> = { items: T[]; cursor?: string };
/** A cursor that names the page it came with again ends the list. */
const next = (cursor: string | undefined, asked: string | undefined) =>
	cursor && cursor !== asked ? cursor : undefined;

export type Watched = MediaSummary & { rating?: number };

/** One page of what an account watched, latest first, one entry per title with its rating. */
export async function watchedPage(did: string, cursor?: string): Promise<Page<Watched>> {
	const found = await xrpc<{ items: (MediaRow & { rating?: number })[]; cursor?: string }>(
		'watch.atmo.review.getProfileFilms',
		{ actor: did, sort: 'date', limit: 60, cursor }
	);
	return {
		items: found.items.flatMap((row) => {
			const media = mediaOf(did, row);
			return media ? [{ ...media, ...(row.rating ? { rating: row.rating } : {}) }] : [];
		}),
		cursor: next(found.cursor, cursor)
	};
}

/** One page of an account's watchlist, newest first. */
export async function watchlistPage(did: string, cursor?: string): Promise<Page<MediaSummary>> {
	const found = await xrpc<{ items: MediaRow[]; cursor?: string }>(
		'watch.atmo.listItem.getProfileWatchlist',
		{ actor: did, limit: 60, cursor }
	);
	return {
		items: found.items.flatMap((row) => mediaOf(did, row) ?? []),
		cursor: next(found.cursor, cursor)
	};
}

/** A review record as the index lists it. */
export type IndexedReview = ReviewRecordInput & { time_us?: number };
/** A review with the time the index orders it by. */
export type Timed = { review: ReviewCardModel; at: number };

/**
 * Whether a record labels itself (`labels.values`). Popfeed's reviews define no labels, and a
 * card has no cover to show one behind, so such a review is left out whatever the label says.
 */
export function selfLabelled(value: unknown): boolean {
	const labels = (value as { labels?: { values?: unknown } } | null | undefined)?.labels;
	return Array.isArray(labels?.values) && labels.values.length > 0;
}

/**
 * Reviews of films and shows with text; records of other kinds, empty ones and ones that label
 * themselves are left out.
 */
export function writtenReviews(records: IndexedReview[]): Timed[] {
	return records.flatMap((record) => {
		if (selfLabelled(record.value)) return [];
		const review = reviewFromRecord(record);
		if (!review || !review.text.trim()) return [];
		const at = record.time_us ? record.time_us / 1000 : Date.parse(review.createdAt) || 0;
		return [{ review, at }];
	});
}

type ReviewPage = { records: IndexedReview[]; cursor?: string };

/** One page of written reviews, newest first: everyone's, or one account's. */
export async function reviewPage(
	cursor?: string,
	{ actor, limit = 30 }: { actor?: string; limit?: number } = {}
): Promise<Page<Timed>> {
	const found = await xrpc<ReviewPage>('watch.atmo.review.listWrittenRecords', {
		actor,
		order: 'desc',
		limit,
		cursor
	});
	return { items: writtenReviews(found.records), cursor: next(found.cursor, cursor) };
}

type ListItem = { uri: string; did: string; value: Record<string, any> };
type ListRecord = {
	uri: string;
	value: { listType?: string; itemOrder?: string[]; name?: string };
	items?: ListItem[];
	itemsCount?: number;
};

/** An item of a list as a title; undefined for anything but a film or show. */
export function listItemMedia(item: ListItem): MediaSummary | undefined {
	return mediaOf(item.did, {
		creativeWorkType: item.value.creativeWorkType,
		tmdbId: Number(item.value.identifiers?.tmdbId),
		title: item.value.title,
		posterUrl: item.value.posterUrl,
		posterCid: item.value.poster?.ref?.$link ?? item.value.poster?.cid,
		releaseDate: item.value.releaseDate
	});
}

/** Items in the list's own order (`itemOrder`), then by position, then newest first. */
export function orderItems<T extends ListItem>(items: T[], order: string[] = []): T[] {
	const at = new Map(order.map((uri, index) => [uri, index]));
	const added = (item: T) => Date.parse(item.value.addedAt) || 0;
	const last = Number.MAX_SAFE_INTEGER;
	return [...items].sort(
		(a, b) =>
			(at.get(a.uri) ?? last) - (at.get(b.uri) ?? last) ||
			(a.value.position ?? last) - (b.value.position ?? last) ||
			added(b) - added(a)
	);
}

/** The account's favourite four, in their order: the first items of its favourites list. */
export async function favourites(did: string): Promise<MediaSummary[]> {
	const { records } = await xrpc<{ records: ListRecord[] }>('watch.atmo.list.listRecords', {
		actor: did,
		listType: 'favorites',
		limit: 50,
		hydrateItems: 50
	});
	const list = pickFavoritesList(records);
	if (!list) return [];
	let items = list.items ?? [];
	// A long list was cut short; its own order may begin with items that were not sent.
	if ((list.itemsCount ?? 0) > items.length) {
		const found = await xrpc<{ records: ListItem[] }>('watch.atmo.listItem.listRecords', {
			listUri: list.uri,
			limit: 200
		});
		items = found.records;
	}
	return orderItems(items, list.value.itemOrder)
		.flatMap((item) => listItemMedia(item) ?? [])
		.slice(0, FAVORITE_SLOTS);
}

/** What friends did, as `listActivity` gives it. */
export type ActivityRow = MediaRow & {
	uri: string;
	did: string;
	kind: string;
	watchedAt: string;
	rating?: number;
	isRevisit?: boolean;
	hasText?: boolean;
};
export type Activity = {
	uri: string;
	did: string;
	kind: 'review' | 'watched' | 'liked' | 'watchlist';
	media: MediaSummary;
	watchedAt: string;
	rating?: number;
	isRevisit: boolean;
	hasText: boolean;
};
const KINDS = new Set(['review', 'watched', 'liked', 'watchlist']);

export function activityOf(row: ActivityRow): Activity | undefined {
	const media = mediaOf(row.did, row);
	if (!media || !KINDS.has(row.kind)) return undefined;
	return {
		uri: row.uri,
		did: row.did,
		kind: row.kind as Activity['kind'],
		media,
		watchedAt: row.watchedAt,
		...(row.rating ? { rating: row.rating } : {}),
		isRevisit: row.isRevisit === true,
		hasText: row.hasText === true
	};
}

/**
 * The index takes the people to ask about in the address, so many of them go in several
 * requests of this many.
 */
export const BATCH = 200;
/** Requests to the index at once. */
const PARALLEL = 4;

export function batches<T>(items: readonly T[], size = BATCH): T[][] {
	const found: T[][] = [];
	for (let index = 0; index < items.length; index += size)
		found.push(items.slice(index, index + size));
	return found;
}

/** Runs `work` over the items, `limit` at a time, keeping their order. */
export async function inTurns<T, R>(
	items: readonly T[],
	work: (item: T) => Promise<R>,
	limit = PARALLEL
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (next < items.length) {
				const index = next++;
				results[index] = await work(items[index]);
			}
		})
	);
	return results;
}

const time = (value: string) => Date.parse(value) || 0;

/**
 * The newest things the given people did, newest first, `limit` of them, asked for in batches.
 * Each batch gives its own newest; together they hold the newest of all.
 */
export async function activity(dids: readonly string[], limit: number): Promise<Activity[]> {
	const pages = await inTurns(batches(dids), (actors) =>
		xrpc<{ items: ActivityRow[] }>('watch.atmo.review.listActivity', { actors, limit })
	);
	const seen = new Set<string>();
	return pages
		.flatMap((page) => page.items)
		.sort((a, b) => time(b.watchedAt) - time(a.watchedAt))
		.flatMap((row) => {
			if (seen.has(row.uri)) return [];
			seen.add(row.uri);
			return activityOf(row) ?? [];
		})
		.slice(0, limit);
}

type Lane<T> = {
	fetch: (cursor?: string) => Promise<Page<T>>;
	buffer: T[];
	cursor?: string;
	done: boolean;
};

/**
 * Several lists, each newest first, read as one list newest first. An item is handed out only
 * once every list that may still hold a newer one has shown what comes next, so the order holds
 * across pages.
 */
export class Merged<T> {
	#lanes: Lane<T>[];
	#at: (item: T) => number;

	constructor(lists: ((cursor?: string) => Promise<Page<T>>)[], at: (item: T) => number) {
		this.#lanes = lists.map((fetch) => ({ fetch, buffer: [], done: false }));
		this.#at = at;
	}

	get done() {
		return this.#lanes.every((lane) => lane.done && !lane.buffer.length);
	}

	async #fill(lane: Lane<T>) {
		const page = await lane.fetch(lane.cursor);
		lane.buffer.push(...page.items);
		lane.done = !page.cursor || page.cursor === lane.cursor;
		lane.cursor = page.cursor;
	}

	/** The next `limit` items. A failed request leaves everything as it was, to try again. */
	async next(limit: number): Promise<T[]> {
		const taken: [Lane<T>, T][] = [];
		try {
			while (taken.length < limit) {
				await inTurns(
					this.#lanes.filter((lane) => !lane.buffer.length && !lane.done),
					(lane) => this.#fill(lane)
				);
				// A list that came back empty but goes on is asked again before anything is handed out.
				if (this.#lanes.some((lane) => !lane.buffer.length && !lane.done)) continue;
				let newest: Lane<T> | undefined;
				for (const lane of this.#lanes)
					if (
						lane.buffer.length &&
						(!newest || this.#at(lane.buffer[0]) > this.#at(newest.buffer[0]))
					)
						newest = lane;
				if (!newest) break;
				taken.push([newest, newest.buffer.shift()!]);
			}
		} catch (error) {
			for (const [lane, item] of taken.reverse()) lane.buffer.unshift(item);
			throw error;
		}
		return taken.map(([, item]) => item);
	}
}

/** The written reviews of the given people, newest first, asked for in batches. */
export function friendReviews(dids: readonly string[], limit = 25): Merged<Timed> {
	const lane =
		(actors: string[]) =>
		async (cursor?: string): Promise<Page<Timed>> => {
			const found = await xrpc<ReviewPage>('watch.atmo.review.listWrittenByActors', {
				actors,
				order: 'desc',
				limit,
				cursor
			});
			return { items: writtenReviews(found.records), cursor: next(found.cursor, cursor) };
		};
	return new Merged(batches(dids).map(lane), (item) => item.at);
}

const DID = /^did:[a-z]+:[a-zA-Z0-9._:%-]{1,2048}$/;
/** Most follows read, newest first: as many as atmo.watch itself reads. */
export const MAX_FOLLOWS = 2500;

/** The accounts the follow records name, newest first, once each, without the reader. */
export function followedDids(records: { value: { subject?: unknown } }[], viewer: string) {
	const found = new Set<string>();
	for (const { value } of records)
		if (typeof value.subject === 'string' && DID.test(value.subject) && value.subject !== viewer)
			found.add(value.subject);
	return [...found].slice(0, MAX_FOLLOWS);
}
