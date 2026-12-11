import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { ApiError, get } from './api.js';
import {
	atmospherePages,
	atmosphereSourceKey,
	enabledAtmosphereKinds,
	FOR_YOU_FEED_URI,
	type AtmosphereItem,
	type AtmosphereSource
} from './atmosphere/index.js';
import { selectedKinds } from './atmosphere/preferences.svelte.js';
import { isSeen } from './atmosphere/seen.js';
import { Blender } from './blend.js';
import { matchesLocalFeed, type FeedRules, type LocalFeedSource } from './local-feeds.js';
import { localFeeds } from './state/local-feeds.svelte.js';
import { dropPagers, Pager, pager, type Page } from './state/pager.svelte.js';
import { forget, persistedEntries } from './state/persist.js';
import { readQuery } from './search-query.js';
import type { Source } from './library/doc.js';
import { libraryPage } from './state/library.svelte.js';
import { session } from './state/session.svelte.js';
import { settings } from './state/ui.svelte.js';

/** A post in a feed; `via` is the source it came from when the feed mixes several. */
export type FeedItem = AppBskyFeedDefs.FeedViewPost & { via?: LocalFeedSource };
type PostView = AppBskyFeedDefs.PostView;

/** An item in a rendered timeline: a Bluesky post or a native Atmosphere item. */
export type TimelineEntry =
	{ kind: 'post'; item: FeedItem } | { kind: 'atmosphere'; item: AtmosphereItem };

/** Upgrade legacy persisted `FeedItem` snapshots (written before `TimelineEntry`) in place. */
export function normalizeEntry(raw: TimelineEntry | FeedItem): TimelineEntry {
	if ('kind' in raw && (raw.kind === 'post' || raw.kind === 'atmosphere')) return raw;
	return { kind: 'post', item: raw };
}

export type CompanionFeed = {
	source: AtmosphereSource;
	/** Relative to the primary feed's weight 3: weight 1 gives one row in four (25%). */
	weight: number;
};

const PRIMARY_WEIGHT = 3;

export type FeedSource =
	| { type: 'following' }
	| { type: 'feed'; uri: string }
	| { type: 'list'; uri: string }
	| { type: 'author'; actor: string; filter: string }
	| { type: 'likes'; actor: string }
	| { type: 'search'; q: string; sort: 'top' | 'latest' }
	| { type: 'quotes'; uri: string }
	| { type: 'bookmarks' }
	/** The account's own saved, liked, written or reposted posts, searched on this device. */
	| { type: 'library'; source: Source; q: string }
	/** A feed made on this device; `rev` changes when it is edited. */
	| { type: 'local'; id: string; rev: number };

/** Companion Atmosphere sources blended alongside a feed, when active. */
export function companionSourcesFor(source: FeedSource): CompanionFeed[] {
	if (
		source.type === 'feed' &&
		source.uri === FOR_YOU_FEED_URI &&
		settings.atmosphereInForYou &&
		session.signedIn
	) {
		const kinds = enabledAtmosphereKinds(selectedKinds());
		if (kinds.length) return [{ source: { provider: 'foryou', kinds }, weight: 1 }];
	}
	return [];
}

const baseKey = (s: FeedSource) => `feed:${Object.values(s).join('|')}`;

export function sourceKey(s: FeedSource): string {
	const base = baseKey(s);
	const companions = companionSourcesFor(s);
	if (!companions.length) return base;
	return `${base}|${companions.map((c) => `${atmosphereSourceKey(c.source)}:${c.weight}`).join('|')}`;
}

const wrap = (posts: PostView[]): FeedItem[] => posts.map((post) => ({ post }));
const LIMIT = 30;

// Set once an AppView turns out not to offer the search that takes filters as parameters.
let legacySearch = false;

/** Search posts; filters written in the query (see search-query.ts) become parameters. */
async function searchPosts(q: string, sort: 'top' | 'latest', cursor: string | undefined) {
	const legacy = () => get('app.bsky.feed.searchPosts', { q, sort, limit: 25, cursor });
	if (legacySearch) return legacy();
	try {
		return await get('app.bsky.feed.searchPostsV2', {
			...readQuery(q, session.did ?? undefined),
			sort: sort === 'latest' ? 'recent' : 'top',
			// Without this only recent posts are searched, and older dates find nothing.
			allTime: true,
			limit: 25,
			cursor
		});
	} catch (error) {
		// The two searches' cursors differ, so only a first page can change over.
		const unsupported =
			error instanceof ApiError && (error.status === 501 || error.error === 'MethodNotImplemented');
		if (!unsupported || cursor) throw error;
		legacySearch = true;
		return legacy();
	}
}

async function fetchPage(
	source: Exclude<FeedSource, { type: 'local' | 'library' }>,
	cursor: string | undefined
): Promise<Page<FeedItem>> {
	switch (source.type) {
		case 'following': {
			const r = await get('app.bsky.feed.getTimeline', { limit: LIMIT, cursor });
			return { items: r.feed, cursor: r.cursor };
		}
		case 'feed': {
			const r = await get('app.bsky.feed.getFeed', { feed: source.uri, limit: LIMIT, cursor });
			return { items: r.feed, cursor: r.cursor };
		}
		case 'list': {
			const r = await get('app.bsky.feed.getListFeed', { list: source.uri, limit: LIMIT, cursor });
			return { items: r.feed, cursor: r.cursor };
		}
		case 'author': {
			const r = await get('app.bsky.feed.getAuthorFeed', {
				actor: source.actor,
				filter: source.filter,
				includePins: source.filter === 'posts_and_author_threads',
				limit: LIMIT,
				cursor
			});
			return { items: r.feed, cursor: r.cursor };
		}
		case 'likes': {
			const r = await get('app.bsky.feed.getActorLikes', {
				actor: source.actor,
				limit: LIMIT,
				cursor
			});
			return { items: r.feed, cursor: r.cursor };
		}
		case 'search': {
			const r = await searchPosts(source.q, source.sort, cursor);
			return { items: wrap(r.posts), cursor: r.cursor };
		}
		case 'quotes': {
			const r = await get('app.bsky.feed.getQuotes', { uri: source.uri, limit: LIMIT, cursor });
			return { items: wrap(r.posts), cursor: r.cursor };
		}
		case 'bookmarks': {
			const r = await get('app.bsky.bookmark.getBookmarks', { limit: LIMIT, cursor });
			return {
				items: wrap(
					r.bookmarks
						.map((b) => b.item)
						.filter((item) => item.$type === 'app.bsky.feed.defs#postView') as PostView[]
				),
				cursor: r.cursor
			};
		}
	}
}

const createdAt = (item: FeedItem) =>
	(item.post.record as { createdAt?: string }).createdAt ?? item.post.indexedAt;

/** The sources of a device feed, each narrowed by the feed's rules, ready to take turns. */
function blender(feed: FeedRules) {
	const mixed = feed.sources.length > 1;
	return new Blender<FeedItem>(
		feed.sources.map((source) => ({
			weight: source.weight ?? 1,
			fetch: async (cursor) => {
				const page = await fetchPage(
					source.type === 'author' ? { ...source, filter: 'posts_no_replies' } : source,
					cursor
				);
				const items = page.items.filter((item) => matchesLocalFeed(feed, item));
				return {
					// In a mix every post remembers where it came from.
					items: mixed ? items.map((item) => ({ ...item, via: source })) : items,
					cursor: page.cursor
				};
			}
		})),
		(item) => item.post.uri
	);
}

/**
 * Pages of a device feed. What each source has given and not yet shown is kept between
 * pages, so the cursor only says that there is more; a first page starts over.
 */
function localPages(rules: () => FeedRules | undefined) {
	let mix: Blender<FeedItem> | undefined;
	let turn = 0;
	return async (cursor: string | undefined): Promise<Page<FeedItem>> => {
		const feed = rules();
		if (!feed) return { items: [] };
		const current = !cursor || !mix ? (mix = blender(feed)) : mix;
		const items: FeedItem[] = [];
		let done = false;
		// Strict rules can empty a whole page; look a little further before showing nothing.
		for (let round = 0; round < 3 && !items.length && !done; round++) {
			const page = await current.page();
			items.push(...page.items.map((entry) => entry.item));
			done = page.done;
		}
		if (feed.sources.length === 1) {
			if (feed.order === 'top')
				items.sort((a, b) => (b.post.likeCount ?? 0) - (a.post.likeCount ?? 0));
			else if (feed.order === 'latest')
				items.sort((a, b) => createdAt(b).localeCompare(createdAt(a)));
		}
		return { items, cursor: done || !items.length ? undefined : String(++turn) };
	};
}

/** The first posts of a recipe, for showing a fixed number of them somewhere. */
export async function loadFeedItems(feed: FeedRules, limit: number): Promise<FeedItem[]> {
	const items = new Map<string, FeedItem>();
	const fetch = localPages(() => feed);
	let cursor: string | undefined;
	for (let page = 0; page < 3 && items.size < limit; page++) {
		const next = await fetch(cursor);
		for (const item of next.items) if (!items.has(rowKey(item))) items.set(rowKey(item), item);
		if (!(cursor = next.cursor)) break;
	}
	return [...items.values()].slice(0, limit);
}

const toEntries = (page: Page<FeedItem>): Page<TimelineEntry> => ({
	items: page.items.map((item): TimelineEntry => ({ kind: 'post', item })),
	cursor: page.cursor
});

/** How long a page waits for a companion before it goes on without it. */
export const COMPANION_DEADLINE = 3000;

/**
 * A companion's pages, given at most `deadline` ms in all. One that takes longer gives nothing
 * for now (`later`, same cursor); its answer is kept and given when that cursor is asked for
 * again, and until then later pages do not wait for it.
 */
export function withDeadline<T>(
	fetch: (cursor: string | undefined) => Promise<Page<T>>,
	deadline = COMPANION_DEADLINE
): (cursor: string | undefined) => Promise<Page<T> & { later?: boolean }> {
	let pending:
		{ cursor: string | undefined; promise: Promise<Page<T>>; started: number } | undefined;
	return async (cursor) => {
		if (!pending || pending.cursor !== cursor) {
			const promise = fetch(cursor);
			// A late failure is nobody's to report.
			promise.catch(() => {});
			pending = { cursor, promise, started: Date.now() };
		}
		const job = pending;
		const left = Math.max(0, deadline - (Date.now() - job.started));
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<undefined>((resolve) => {
			timer = setTimeout(() => resolve(undefined), left);
		});
		try {
			const page = await Promise.race([job.promise, late]);
			if (!page) return { items: [], cursor, later: true };
			if (pending === job) pending = undefined;
			return page;
		} catch (error) {
			if (pending === job) pending = undefined;
			throw error;
		} finally {
			clearTimeout(timer);
		}
	};
}

/**
 * Blend a primary feed with one or more companion Atmosphere sources. Companion failures and
 * delays are absorbed so primary posts continue uninterrupted; a primary failure is the page's.
 */
function blendedPages(
	source: Exclude<FeedSource, { type: 'local' | 'library' }>,
	companions: CompanionFeed[]
) {
	// Everything a mix knows lives with it, so a page still loading for an old mix cannot
	// touch the one that replaced it.
	type Mix = { blender: Blender<TimelineEntry>; turn: number; controller: AbortController };
	let mix: Mix | undefined;
	const cancel = () => mix?.controller.abort();

	const createMix = (controller: AbortController): Mix => ({
		controller,
		turn: 0,
		blender: new Blender<TimelineEntry>(
			[
				{
					weight: PRIMARY_WEIGHT,
					required: true,
					fetch: async (cursor) => toEntries(await fetchPage(source, cursor))
				},
				...companions.map((companion) => {
					const fetchCompanion = withDeadline(atmospherePages(companion.source, controller.signal));
					return {
						weight: companion.weight,
						fetch: async (cursor: string | undefined) => {
							const page = await fetchCompanion(cursor);
							return {
								items: page.items.map((item): TimelineEntry => ({ kind: 'atmosphere', item })),
								cursor: page.cursor,
								later: page.later
							};
						}
					};
				})
			],
			entryKey
		)
	});

	const fetch = async (cursor: string | undefined): Promise<Page<TimelineEntry>> => {
		// A deadline only pauses this companion. A new first page replaces the mix entirely.
		if (!cursor || !mix) {
			cancel();
			mix = createMix(new AbortController());
		}
		const current = mix;
		const page = await current.blender.page();
		const items = page.items.map((entry) => entry.item);
		return { items, cursor: page.done || !items.length ? undefined : String(++current.turn) };
	};
	return { fetch, cancel };
}

/**
 * Snapshots kept for other variants of a feed, such as For You with and without Atmosphere
 * items. Only the variant shown now may come back on a reload: the others are out of date.
 */
function forgetVariants(base: string, key: string) {
	// Switching back must start a fresh mix, not revive seen rows or an old request.
	const matches = (variant: string) => variant === base || variant.startsWith(`${base}|atmo:`);
	dropPagers(matches);
	for (const [name] of [...persistedEntries()]) {
		const variant = name.slice('pager:'.length);
		if (!name.startsWith('pager:') || variant === key) continue;
		if (matches(variant)) forget(name);
	}
}

export function feedPager(source: FeedSource): Pager<TimelineEntry> {
	const key = sourceKey(source);
	if (source.type === 'local') {
		return pager(key, () => {
			const feed = localFeeds.items.find((entry) => entry.id === source.id);
			const next = localPages(() => feed);
			return new Pager(async (cursor) => toEntries(await next(cursor)), {
				key: entryKey,
				id: entryKey
			});
		});
	}
	if (source.type === 'library') {
		// Shown from this device at once; the posts as they are now replace them as they arrive.
		return pager(key, () => {
			const list: Pager<TimelineEntry> = new Pager(
				async (cursor) =>
					toEntries(
						await libraryPage(source.source, source.q, session.did ?? '', cursor, (posts, lost) => {
							const fresh = new Map<string, PostView>(posts.map((post) => [post.uri, post]));
							const gone = new Set(lost);
							list.update((items) =>
								items.flatMap((raw): TimelineEntry[] => {
									const entry = normalizeEntry(raw);
									if (entry.kind !== 'post') return [entry];
									if (gone.has(entry.item.post.uri)) return [];
									const post = fresh.get(entry.item.post.uri);
									return [post ? { kind: 'post', item: { ...entry.item, post } } : entry];
								})
							);
						})
					),
				{ key: entryKey, id: entryKey }
			);
			return list;
		});
	}
	const companions = companionSourcesFor(source);
	if (companions.length) {
		return pager(key, () => {
			forgetVariants(baseKey(source), key);
			// The mix lives in memory, so its first page is kept without a cursor: after a
			// reload it is shown at once, and reading on starts a fresh mix.
			const { fetch, cancel } = blendedPages(source, companions);
			const list = new Pager(fetch, {
				onInvalidate: cancel,
				key: entryKey,
				id: entryKey,
				persist: key,
				persistCursor: false,
				deferSwap: true
			});
			// A reload is a new visit: Atmosphere items seen on the last one are not shown again.
			list.update((items) =>
				items.filter((raw) => {
					const entry = normalizeEntry(raw);
					return entry.kind !== 'atmosphere' || !isSeen(entry.item.uri);
				})
			);
			return list;
		});
	}
	// Timelines the reader returns to start from their last state after a reload.
	const durable = ['following', 'feed', 'list', 'bookmarks'].includes(source.type);
	return pager(key, () => {
		if (source.type === 'feed' && source.uri === FOR_YOU_FEED_URI)
			forgetVariants(baseKey(source), key);
		return new Pager(async (cursor) => toEntries(await fetchPage(source, cursor)), {
			persist: durable ? key : undefined,
			deferSwap: true,
			id: entryKey
		});
	});
}

export const rowKey = (item: FeedItem) =>
	item.reason?.$type === 'app.bsky.feed.defs#reasonRepost'
		? `${item.post.uri}|${item.reason.by.did}`
		: item.post.uri;

export const entryKey = (raw: TimelineEntry | FeedItem): string => {
	const entry = normalizeEntry(raw);
	return entry.kind === 'atmosphere' ? entry.item.uri : rowKey(entry.item);
};
