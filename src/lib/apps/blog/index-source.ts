import { loadPost } from './api.js';
import {
	HOT_DAYS,
	blogPost,
	hotScore,
	publicationKey,
	publicationOf,
	unlisted,
	type BlogPost,
	type Inline
} from './records.js';

// Where the Blog page's lists come from. One interface, two sources:
//
// 1. atmo.blog's index: public, read-only XRPC, readable from any origin. It is a listing: its
//    records carry no content, so a post's text is always read from its author's own server.
//    At most 60 requests a minute per address; beyond that it answers 429 with `Retry-After`.
// 2. When that fails outright, what other people recently recommended, read from microcosm's
//    public sample of the newest records of a collection. A few dozen posts, no paging.
//
// The method names and the shape live here and nowhere else.

export type IndexList = 'popular' | 'recent';
export type IndexedPost = {
	post: BlogPost;
	/** The author's handle, when the source knows it. */
	handle?: string;
	/** How many accounts recommend it. */
	recommends?: number;
	/** The author's say over where it is shown, when the source knows it. */
	inline?: Inline;
};
export type IndexPage = { items: IndexedPost[]; cursor?: string };
export type IndexSource = (list: IndexList, cursor?: string) => Promise<IndexPage>;

export const ATMO_BLOG = 'https://atmo.blog';
/** The Discover ranking, and the newest posts of publications that allow being discovered. */
export const METHODS: Record<IndexList, string> = {
	popular: 'blog.atmo.index.document.listHot',
	recent: 'blog.atmo.index.document.listDiscover'
};
const PAGE = 30;

type Indexed = { did?: unknown; rkey?: unknown; value?: unknown };
type IndexResponse = {
	records?: (Indexed & { publication?: Indexed; recommendsCount?: unknown })[];
	profiles?: { did?: unknown; handle?: unknown }[];
	cursor?: unknown;
};

/**
 * A page of atmo.blog's index as posts. Records that are not posts in a publication drop out.
 * A page may hold fewer posts than asked for, or none: the list ends only without a cursor.
 */
export function parseIndexPage(body: IndexResponse): IndexPage {
	const handles = new Map(
		(body.profiles ?? []).flatMap((profile) =>
			typeof profile.did === 'string' && typeof profile.handle === 'string'
				? [[profile.did, profile.handle] as const]
				: []
		)
	);
	const items = (body.records ?? []).flatMap((record): IndexedPost[] => {
		const { did, rkey, value } = record;
		if (typeof did !== 'string' || typeof rkey !== 'string') return [];
		const key = publicationKey(did, value);
		const source = record.publication;
		if (!key || source?.did !== did || source.rkey !== key) return [];
		const publication = publicationOf(did, key, source.value);
		const post =
			publication && blogPost(did, rkey, value, publication, source.value, { listing: true });
		if (!post) return [];
		const recommends = record.recommendsCount;
		return [
			{
				post,
				handle: handles.get(did),
				...(typeof recommends === 'number' ? { recommends } : {})
			}
		];
	});
	return {
		items,
		cursor: typeof body.cursor === 'string' && body.cursor ? body.cursor : undefined
	};
}

/** The index asked to wait. Not a failure of the index: the other source is not used for it. */
export class Busy extends Error {
	constructor(public until: number) {
		super('Too many requests. Try again in a moment.');
	}
}

/** Seconds a `Retry-After` header asks for: a number or a date. A minute when it says nothing. */
export function retryAfter(header: string | null, now = Date.now()): number {
	const value = header?.trim() ?? '';
	const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - now) / 1000;
	return Number.isFinite(seconds) ? Math.min(Math.max(Math.ceil(seconds), 1), 600) : 60;
}

type Clock = {
	fetch: (url: string, init?: RequestInit) => Promise<Response>;
	now: () => number;
	sleep: (ms: number) => Promise<unknown>;
};
const clock: Clock = {
	fetch: (url, init) => fetch(url, init),
	now: () => Date.now(),
	sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};
/** A wait this short is sat out, once; a longer one is told to the reader. */
const SHORT_WAIT = 5;

export function createAtmoBlogIndex({ fetch, now, sleep }: Clock = clock): IndexSource {
	let busyUntil = 0;
	return async (list, cursor) => {
		const search = new URLSearchParams({
			limit: String(PAGE),
			hydratePublication: 'true',
			profiles: 'true'
		});
		if (cursor) search.set('cursor', cursor);
		const url = `${ATMO_BLOG}/xrpc/${METHODS[list]}?${search}`;
		for (let attempt = 0; ; attempt++) {
			// Nothing is asked again before the time the index named.
			if (now() < busyUntil) throw new Busy(busyUntil);
			const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
			if (response.status === 429) {
				const seconds = retryAfter(response.headers.get('retry-after'), now());
				busyUntil = now() + seconds * 1000;
				if (attempt > 0 || seconds > SHORT_WAIT) throw new Busy(busyUntil);
				await sleep(seconds * 1000);
				continue;
			}
			if (!response.ok) throw new Error('Index unavailable');
			return parseIndexPage((await response.json()) as IndexResponse);
		}
	};
}
export const atmoBlogIndex = createAtmoBlogIndex();

const UFOS = 'https://ufos-api.microcosm.blue';
const RECOMMEND = 'site.standard.graph.recommend';
const DOCUMENT =
	/^at:\/\/(did:[a-z]+:[A-Za-z0-9._:%-]+)\/site\.standard\.document\/([a-zA-Z0-9._~-]+)$/;

type Sample = { did?: unknown; record?: { document?: unknown } };

/**
 * Documents by how many other accounts recommend them, from a sample of recommendation
 * records. An author recommending their own post does not count.
 */
export function countRecommends(sample: Sample[]) {
	const by = new Map<string, { did: string; rkey: string; from: Set<string> }>();
	for (const { did, record } of sample) {
		const match = typeof record?.document === 'string' ? DOCUMENT.exec(record.document) : null;
		if (!match || typeof did !== 'string' || did === match[1]) continue;
		const entry = by.get(match[0]) ?? { did: match[1], rkey: match[2], from: new Set() };
		entry.from.add(did);
		by.set(match[0], entry);
	}
	return [...by.values()].map(({ did, rkey, from }) => ({ did, rkey, recommends: from.size }));
}

/** The order of a list: atmo.blog's ranking within its window, or newest first. */
export function order(items: IndexedPost[], list: IndexList, now = Date.now()): IndexedPost[] {
	const age = (item: IndexedPost) => (now - Date.parse(item.post.publishedAt)) / 86_400_000;
	if (list === 'recent')
		return [...items].sort((a, b) => age(a) - age(b) || (a.post.rkey < b.post.rkey ? -1 : 1));
	const score = (item: IndexedPost) => hotScore(item.recommends ?? 0, age(item));
	return items
		.filter((item) => age(item) <= HOT_DAYS)
		.sort((a, b) => score(b) - score(a) || (a.post.rkey < b.post.rkey ? -1 : 1));
}

/**
 * What has arrived of `work` after `ms`, in its order, and whether anything is still out.
 * Sooner when all of it has. The promises must not reject.
 */
export async function arrivedWithin<T>(
	work: Promise<T>[],
	ms: number
): Promise<{ done: T[]; pending: boolean }> {
	const results = new Map<number, T>();
	const all = Promise.all(
		work.map((item, index) => item.then((value) => void results.set(index, value)))
	);
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([all, new Promise((resolve) => (timer = setTimeout(resolve, ms)))]);
	clearTimeout(timer);
	return {
		done: work.flatMap((_, index) => (results.has(index) ? [results.get(index)!] : [])),
		pending: results.size < work.length
	};
}

const SAMPLE_TTL = 5 * 60_000;
/** How long the list waits before showing what it has; authors' servers differ a lot. */
const FIRST = 2500;
/** How long it waits for the rest before going on without the posts still out. */
const PATIENCE = 12_000;
/** The cursor of a first page shown before every post was in: the rest follow. */
const LATE = 'ufos:late';

async function sampledPost(entry: {
	did: string;
	rkey: string;
	recommends: number;
}): Promise<IndexedPost[]> {
	const found = await loadPost(entry.did, entry.rkey).catch(() => null);
	// A publication may ask to be left out of lists like this one.
	const prefs = (found?.publicationValue as { preferences?: { showInDiscover?: unknown } })
		?.preferences;
	if (!found || prefs?.showInDiscover === false) return [];
	// Nor does a post whose author or publication carries a label atmo.blog lists nothing under.
	if (unlisted(found.post.labels)) return [];
	return [
		{
			post: found.post,
			handle: found.account.handle,
			recommends: entry.recommends,
			inline: found.inline
		}
	];
}

type Sampled = {
	until: number;
	early: Promise<{ items: IndexedPost[]; pending: boolean }>;
	rest: Promise<IndexedPost[]>;
	/** Everything, once it is in. */
	complete?: IndexedPost[];
};
let sampled: Sampled | undefined;
function sample(): Sampled {
	if (sampled && Date.now() < sampled.until) return sampled;
	const work = (async () => {
		const response = await fetch(`${UFOS}/records?collection=${RECOMMEND}`, {
			signal: AbortSignal.timeout(10_000)
		});
		if (!response.ok) throw new Error('Could not load posts');
		return countRecommends((await response.json()) as Sample[])
			.slice(0, 40)
			.map(sampledPost);
	})();
	const entry: Sampled = {
		until: Date.now() + SAMPLE_TTL,
		early: work.then(async (posts) => {
			const { done, pending } = await arrivedWithin(posts, FIRST);
			return { items: done.flat(), pending };
		}),
		rest: work.then(async (posts) => {
			const { done, pending } = await arrivedWithin(posts, PATIENCE);
			// A list with holes is asked for again soon.
			if (pending) entry.until = Date.now() + 20_000;
			else entry.complete = done.flat();
			return done.flat();
		})
	};
	sampled = entry;
	entry.rest.catch(() => sampled === entry && (sampled = undefined));
	return entry;
}

/**
 * The first page is what is in after a moment; with posts still out, its cursor asks for the
 * rest, which the list appends (so until it is refreshed, late posts sit below their rank).
 */
export const recommendedSample: IndexSource = async (list, cursor) => {
	if (cursor && cursor !== LATE) return { items: [] };
	const entry = sample();
	if (cursor === LATE) return { items: order(await entry.rest, list) };
	if (entry.complete) return { items: order(entry.complete, list) };
	const { items, pending } = await entry.early;
	return { items: order(items, list), cursor: pending ? LATE : undefined };
};

/** How long the other source stands in after the index failed, before the index is asked again. */
const STAND_IN = 5 * 60_000;

/**
 * atmo.blog's index; the sample only when the index fails outright (unreachable, an error
 * answer), and then for a few minutes. Being asked to wait is not a failure: the reader is
 * told, and the list can be tried again.
 */
export function createBlogIndex(
	index: IndexSource,
	fallback: IndexSource,
	now: () => number = Date.now
): IndexSource {
	let downUntil = 0;
	return async (list, cursor) => {
		if (cursor === LATE) return fallback(list, cursor);
		// A cursor of the index means nothing to the sample: a failure there is the list's error.
		if (cursor) return index(list, cursor);
		if (now() >= downUntil) {
			try {
				return await index(list);
			} catch (error) {
				if (error instanceof Busy) throw error;
				downUntil = now() + STAND_IN;
			}
		}
		return fallback(list);
	};
}
export const blogIndex = createBlogIndex(atmoBlogIndex, recommendedSample);
