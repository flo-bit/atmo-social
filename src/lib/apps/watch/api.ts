import {
	FAVORITE_SLOTS,
	LIST_COLLECTION,
	LIST_ITEM_COLLECTION,
	REVIEW_COLLECTION,
	mediaIdentityOf,
	mediaKey,
	pickFavoritesList,
	recordPoster,
	supportedCreativeWorkType,
	yearOf,
	type MediaSummary,
	type ReviewCardModel,
	type ReviewRecordInput,
	type SupportedCreativeWorkType
} from '@atmo-dev/kit/watch-data';
import { inParallel } from '#lib/util/parallel.js';
import { reviewForCard } from './records.js';

// Films and shows are read from atmo.watch's public index. It holds Popfeed's records of every
// kind (music, books, games too); only films and shows are kept here. Its answers are taken as
// untrusted: Popfeed's records are indexed as written, so every field is checked, each row is
// read on its own (a bad one is left out, not the page), and rows are checked against the
// question they answer.
export const WATCH_HOST = 'https://atmo.watch';
export { LIST_ITEM_COLLECTION, REVIEW_COLLECTION };
const UNAVAILABLE = 'atmo.watch is unavailable';

type Param = string | number | boolean | readonly string[] | undefined;
type Json = Record<string, unknown>;

/** Anything wrong with an answer: its status, or its shape. Failures to connect stay TypeErrors. */
export class IndexError extends Error {
	name = 'IndexError';
	constructor(public status = 200) {
		super(UNAVAILABLE);
	}
}

/** A query of atmo.watch's index. Lists of DIDs go comma-separated, which the index reads. */
export async function xrpc(
	method: string,
	params: Record<string, Param> = {},
	{ signal }: { signal?: AbortSignal } = {}
): Promise<Json> {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value === undefined) continue;
		search.set(key, Array.isArray(value) ? value.join(',') : String(value));
	}
	const res = await fetch(
		`${WATCH_HOST}/xrpc/${method}?${search}`,
		signal ? { signal } : undefined
	);
	const body: unknown = await res.json().catch(() => undefined);
	// The index's own words are not for the reader: one message for every failed answer.
	if (!res.ok || !isObject(body) || 'error' in body) throw new IndexError(res.status);
	return body;
}

const isObject = (value: unknown): value is Json =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
/** A string field, or nothing. */
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** The list an answer holds under `key`; an answer without one is not an answer. */
function listOf(body: Json, key: string): unknown[] {
	const list = body[key];
	if (!Array.isArray(list)) throw new IndexError();
	return list;
}

/** Each row converted on its own: one that is malformed, or not wanted, is left out. */
function convert<R>(rows: unknown[], one: (row: Json) => R | undefined): R[] {
	return rows.flatMap((row) => {
		if (!isObject(row)) return [];
		try {
			const found = one(row);
			return found === undefined ? [] : [found];
		} catch {
			return [];
		}
	});
}

/** Each item once, the first time it comes. */
export function unique<T>(items: T[], key: (item: T) => string): T[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		const k = key(item);
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
}

/** Whether `uri` is a record of `collection` in `did`'s repository. */
const recordOf = (uri: unknown, did: string, collection: string) =>
	typeof uri === 'string' && uri.startsWith(`at://${did}/${collection}/`);

/**
 * A title as the index's own queries give it, in the shape Kit's cards take. Undefined for
 * anything but a film or show, and for a title with neither a name nor a picture.
 */
export function mediaOf(did: string, row: Json): MediaSummary | undefined {
	const creativeWorkType = supportedCreativeWorkType(row.creativeWorkType);
	const tmdbId = row.tmdbId;
	if (!creativeWorkType || typeof tmdbId !== 'number' || !Number.isSafeInteger(tmdbId))
		return undefined;
	if (tmdbId <= 0) return undefined;
	const posterCid = text(row.posterCid);
	const poster = recordPoster(did, {
		poster: posterCid ? { cid: posterCid } : undefined,
		posterUrl: text(row.posterUrl)
	});
	const title = text(row.title)?.trim() ?? '';
	if (!title && !poster) return undefined;
	return { creativeWorkType, tmdbId, title, poster, year: yearOf(text(row.releaseDate)) };
}

export type Page<T> = { items: T[]; cursor?: string };
/** A cursor that names the page it came with again ends the list. */
const next = (cursor: unknown, asked: string | undefined) =>
	typeof cursor === 'string' && cursor && cursor !== asked ? cursor : undefined;

export type Watched = MediaSummary & { rating?: number };
const rating = (value: unknown) =>
	typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10
		? value
		: undefined;

/** One page of what an account watched, latest first, one entry per title with its rating. */
export async function watchedPage(did: string, cursor?: string): Promise<Page<Watched>> {
	const found = await xrpc('watch.atmo.review.getProfileFilms', {
		actor: did,
		sort: 'date',
		limit: 60,
		cursor
	});
	const items = convert(listOf(found, 'items'), (row): Watched | undefined => {
		const media = mediaOf(did, row);
		const stars = rating(row.rating);
		return media && (stars ? { ...media, rating: stars } : media);
	});
	return { items: unique(items, mediaKey), cursor: next(found.cursor, cursor) };
}

/** One page of an account's watchlist, newest first. */
export async function watchlistPage(did: string, cursor?: string): Promise<Page<MediaSummary>> {
	const found = await xrpc('watch.atmo.listItem.getProfileWatchlist', {
		actor: did,
		limit: 60,
		cursor
	});
	const items = convert(listOf(found, 'items'), (row) => mediaOf(did, row));
	return { items: unique(items, mediaKey), cursor: next(found.cursor, cursor) };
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
	const labels = isObject(value) && isObject(value.labels) ? value.labels.values : undefined;
	return Array.isArray(labels) && labels.length > 0;
}

/** When the index took a record in, in milliseconds: what it orders reviews by. */
function indexedAt(record: Json): number {
	if (typeof record.time_us === 'number' && Number.isFinite(record.time_us))
		return record.time_us / 1000;
	const value = isObject(record.value) ? record.value : {};
	return Date.parse(text(value.createdAt) ?? '') || 0;
}

/**
 * A written review of a film or show, as a list shows it. Left out: other kinds of work,
 * reviews without text or without a title (some of Popfeed's own records name only the TMDB
 * id), reviews that label themselves, and records that are not a review in their author's
 * repository.
 */
export function writtenReview(record: Json): Timed | undefined {
	const did = text(record.did);
	if (!did || !recordOf(record.uri, did, REVIEW_COLLECTION)) return undefined;
	if (!isObject(record.value) || selfLabelled(record.value)) return undefined;
	const review = reviewForCard({
		uri: record.uri as string,
		did,
		value: record.value as ReviewRecordInput['value'],
		likesCount: count(record.likesCount),
		commentsCount: count(record.commentsCount)
	});
	if (!review || !review.text.trim() || !review.media.title.trim()) return undefined;
	return { review, at: indexedAt(record) };
}

function count(value: unknown) {
	return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

/** Written reviews among the records, newest first as the index gave them. */
export const writtenReviews = (records: unknown[]): Timed[] => convert(records, writtenReview);

/** A page of a list that `Merged` reads, with how far back the index went: see `Lane.mark`. */
export type LanePage<T> = Page<T> & { mark?: number };

/**
 * One page of written reviews from the index, as a lane of `Merged`. `belongs` checks a record
 * against the question (whose reviews were asked for); the mark is the oldest record the index
 * sent, kept or not.
 */
async function reviewLane(
	method: string,
	params: Record<string, Param>,
	cursor: string | undefined,
	belongs: (did: string) => boolean
): Promise<LanePage<Timed>> {
	const found = await xrpc(method, { ...params, order: 'desc', cursor });
	const records = listOf(found, 'records');
	const sent = convert(records, (record) => record);
	const items = writtenReviews(sent.filter((record) => belongs(text(record.did) ?? '')));
	const marks = sent.map(indexedAt);
	return {
		items,
		cursor: next(found.cursor, cursor),
		...(marks.length ? { mark: Math.min(...marks) } : {})
	};
}

const WORKS: SupportedCreativeWorkType[] = ['movie', 'tv_show'];
const at = (item: Timed) => item.at;

/**
 * Written reviews of films and shows, newest first: everyone's, or one account's. The index
 * picks them out by kind of work, films and shows each a list of its own, merged.
 */
export function reviewLists(actor?: string, limit = 30): Merged<Timed> {
	return new Merged(
		WORKS.map(
			(creativeWorkType) => (cursor?: string) =>
				reviewLane(
					'watch.atmo.review.listWrittenRecords',
					{ actor, creativeWorkType, limit },
					cursor,
					(did) => !actor || did === actor
				)
		),
		at
	);
}

type ListItem = { uri: string; did: string; value: Json };

/** An item of a list as a title; undefined for anything but a film or show. */
export function listItemMedia(item: ListItem): MediaSummary | undefined {
	const identity = mediaIdentityOf(item.value as Parameters<typeof mediaIdentityOf>[0]);
	if (!identity) return undefined;
	const poster = recordPoster(item.did, item.value);
	const title = text(item.value.title)?.trim() ?? '';
	if (!title && !poster) return undefined;
	return { ...identity, title, poster, year: yearOf(text(item.value.releaseDate)) };
}

/** Items in the list's own order (`itemOrder`), then by position, then newest first. */
export function orderItems<T extends ListItem>(items: T[], order: string[] = []): T[] {
	const at = new Map(order.map((uri, index) => [uri, index]));
	const added = (item: T) => Date.parse(text(item.value.addedAt) ?? '') || 0;
	const last = Number.MAX_SAFE_INTEGER;
	const position = (item: T) =>
		typeof item.value.position === 'number' && Number.isFinite(item.value.position)
			? item.value.position
			: last;
	return [...items].sort(
		(a, b) =>
			(at.get(a.uri) ?? last) - (at.get(b.uri) ?? last) ||
			position(a) - position(b) ||
			added(b) - added(a)
	);
}

/**
 * The account's favourite four, in their order: the first titles of its favourites list. The
 * index joins a list to its items by the list's address alone, and anyone can write an item that
 * names someone else's list: only the account's own items count.
 */
export async function favourites(did: string): Promise<MediaSummary[]> {
	const found = await xrpc('watch.atmo.list.listRecords', {
		actor: did,
		listType: 'favorites',
		limit: 50,
		hydrateItems: 50
	});
	const lists = convert(listOf(found, 'records'), (record) =>
		recordOf(record.uri, did, LIST_COLLECTION) && isObject(record.value)
			? {
					uri: record.uri as string,
					value: record.value,
					items: record.items,
					itemsCount: record.itemsCount
				}
			: undefined
	);
	const list = pickFavoritesList(lists);
	if (!list) return [];
	const own = (items: unknown[]) =>
		convert(items, (item): ListItem | undefined =>
			item.did === did &&
			recordOf(item.uri, did, LIST_ITEM_COLLECTION) &&
			isObject(item.value) &&
			item.value.listUri === list.uri
				? { uri: item.uri as string, did, value: item.value }
				: undefined
		);
	const sent = Array.isArray(list.items) ? list.items : [];
	let items = own(sent);
	// A long list was cut short; its own order may begin with items that were not sent.
	if (typeof list.itemsCount === 'number' && list.itemsCount > sent.length)
		items = own(
			listOf(
				await xrpc('watch.atmo.listItem.listRecords', {
					listUri: list.uri,
					actor: did,
					limit: 200
				}),
				'records'
			)
		);
	const order = Array.isArray(list.value.itemOrder)
		? list.value.itemOrder.filter((uri): uri is string => typeof uri === 'string')
		: [];
	const titles = orderItems(items, order).flatMap((item) => {
		try {
			return listItemMedia(item) ?? [];
		} catch {
			return [];
		}
	});
	// The same title twice (an owner's duplicate) is one favourite.
	return unique(titles, mediaKey).slice(0, FAVORITE_SLOTS);
}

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

/** What a friend did, as `listActivity` gives it; undefined when malformed or not wanted. */
export function activityOf(row: Json): Activity | undefined {
	const did = text(row.did);
	const kind = text(row.kind);
	const watchedAt = text(row.watchedAt);
	if (!did || !kind || !KINDS.has(kind) || !watchedAt) return undefined;
	// The record must be the person's own.
	if (typeof row.uri !== 'string' || !row.uri.startsWith(`at://${did}/`)) return undefined;
	const media = mediaOf(did, row);
	if (!media) return undefined;
	const stars = rating(row.rating);
	return {
		uri: row.uri,
		did,
		kind: kind as Activity['kind'],
		media,
		watchedAt,
		...(stars ? { rating: stars } : {}),
		isRevisit: row.isRevisit === true,
		hasText: row.hasText === true
	};
}

/**
 * The index takes the people to ask about in the address, so many of them go in several
 * requests of this many.
 */
export const BATCH = 200;
/** Requests to the index at once, for one list. */
const PARALLEL = 4;

export function batches<T>(items: readonly T[], size = BATCH): T[][] {
	const found: T[][] = [];
	for (let index = 0; index < items.length; index += size)
		found.push(items.slice(index, index + size));
	return found;
}

/**
 * `inParallel`, but a failure stops what has not started, lets what has started settle (its
 * answer is kept, not asked for twice), and only then is thrown.
 */
export async function settled<T, R>(
	items: T[],
	work: (item: T) => Promise<R>,
	limit = PARALLEL
): Promise<R[]> {
	let failure: { error: unknown } | undefined;
	const results = await inParallel(items, limit, async (item) => {
		if (failure) return undefined as R;
		try {
			return await work(item);
		} catch (error) {
			failure ??= { error };
			return undefined as R;
		}
	});
	if (failure) throw failure.error;
	return results;
}

const time = (value: string) => Date.parse(value) || 0;

/**
 * The newest things the given people did, newest first, `limit` of them, asked for in batches.
 * Each batch gives its own newest; together they hold the newest of all. Rows about anyone
 * not asked about are left out.
 */
export async function activity(dids: readonly string[], limit: number): Promise<Activity[]> {
	const pages = await settled(batches(dids), async (actors) => {
		const found = await xrpc('watch.atmo.review.listActivity', { actors, limit });
		const asked = new Set(actors);
		return convert(listOf(found, 'items'), activityOf).filter((entry) => asked.has(entry.did));
	});
	return unique(
		pages.flat().sort((a, b) => time(b.watchedAt) - time(a.watchedAt)),
		(entry) => entry.uri
	).slice(0, limit);
}

type Lane<T> = {
	fetch: (cursor?: string) => Promise<LanePage<T>>;
	buffer: T[];
	cursor?: string;
	done: boolean;
	/**
	 * The time of the oldest record the index has sent for this list, kept or not. Whatever it
	 * still holds is older: an item at least as new can be handed out without asking it again.
	 */
	mark?: number;
};

/** How many times one call to `Merged.next` may ask its lists for more. */
export const ROUNDS = 3;

/**
 * Several lists, each newest first, read as one list newest first. An item is handed out only
 * once every list that may still hold a newer one has shown what comes next, so the order holds
 * across pages.
 */
export class Merged<T> {
	#lanes: Lane<T>[];
	#at: (item: T) => number;

	constructor(lists: ((cursor?: string) => Promise<LanePage<T>>)[], at: (item: T) => number) {
		this.#lanes = lists.map((fetch) => ({ fetch, buffer: [], done: false }));
		this.#at = at;
	}

	get done() {
		return this.#lanes.every((lane) => lane.done && !lane.buffer.length);
	}

	async #read(lane: Lane<T>) {
		const page = await lane.fetch(lane.cursor);
		lane.buffer.push(...page.items);
		const last = page.items.at(-1);
		const mark = page.mark ?? (last === undefined ? undefined : this.#at(last));
		if (mark !== undefined) lane.mark = Math.min(mark, lane.mark ?? mark);
		lane.done = !page.cursor || page.cursor === lane.cursor;
		lane.cursor = page.cursor;
	}

	/**
	 * Up to `limit` more items. Lists are asked at most `ROUNDS` times: with fewer items (even
	 * none) it is not done, and the next call goes on. A failed request leaves everything as it
	 * was, to try again.
	 */
	async next(limit: number): Promise<T[]> {
		const taken: [Lane<T>, T][] = [];
		let rounds = 0;
		try {
			while (taken.length < limit) {
				let newest: Lane<T> | undefined;
				for (const lane of this.#lanes)
					if (
						lane.buffer.length &&
						(!newest || this.#at(lane.buffer[0]) > this.#at(newest.buffer[0]))
					)
						newest = lane;
				const head = newest && this.#at(newest.buffer[0]);
				// Lists that may still hold something newer than the head are asked first.
				const behind = this.#lanes.filter(
					(lane) =>
						!lane.done &&
						!lane.buffer.length &&
						(head === undefined || lane.mark === undefined || head < lane.mark)
				);
				if (behind.length) {
					if (rounds === ROUNDS) break;
					rounds++;
					await settled(behind, (lane) => this.#read(lane));
					continue;
				}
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
	return new Merged(
		batches(dids).map((actors) => {
			const asked = new Set(actors);
			return (cursor?: string) =>
				reviewLane('watch.atmo.review.listWrittenByActors', { actors, limit }, cursor, (did) =>
					asked.has(did)
				);
		}),
		at
	);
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
