import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { ApiError, get } from './api.js';
import { Blender } from './blend.js';
import { matchesLocalFeed, type FeedRules, type LocalFeedSource } from './local-feeds.js';
import { localFeeds } from './state/local-feeds.svelte.js';
import { Pager, pager, type Page } from './state/pager.svelte.js';
import { readQuery } from './search-query.js';
import type { Source } from './library/doc.js';
import { libraryPage } from './state/library.svelte.js';
import { session } from './state/session.svelte.js';

/** A post in a feed; `via` is the source it came from when the feed mixes several. */
export type FeedItem = AppBskyFeedDefs.FeedViewPost & { via?: LocalFeedSource };
type PostView = AppBskyFeedDefs.PostView;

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

export const sourceKey = (s: FeedSource) => `feed:${Object.values(s).join('|')}`;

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

export function feedPager(source: FeedSource): Pager<FeedItem> {
	if (source.type === 'local') {
		return pager(sourceKey(source), () => {
			const feed = localFeeds.items.find((entry) => entry.id === source.id);
			return new Pager(
				localPages(() => feed),
				{ key: rowKey, id: rowKey }
			);
		});
	}
	if (source.type === 'library') {
		// Shown from this device at once; the posts as they are now replace them as they arrive.
		return pager(sourceKey(source), () => {
			const list: Pager<FeedItem> = new Pager(
				(cursor) =>
					libraryPage(source.source, source.q, session.did ?? '', cursor, (posts, lost) => {
						const fresh = new Map<string, PostView>(posts.map((post) => [post.uri, post]));
						const gone = new Set(lost);
						list.update((items) =>
							items.flatMap((item) => {
								if (gone.has(item.post.uri)) return [];
								const post = fresh.get(item.post.uri);
								return [post ? { ...item, post } : item];
							})
						);
					}),
				{ key: rowKey, id: rowKey }
			);
			return list;
		});
	}
	// Timelines the reader returns to start from their last state after a reload.
	const durable = ['following', 'feed', 'list', 'bookmarks'].includes(source.type);
	return pager(
		sourceKey(source),
		() =>
			new Pager((cursor) => fetchPage(source, cursor), {
				persist: durable ? sourceKey(source) : undefined,
				deferSwap: true,
				id: rowKey
			})
	);
}

export const rowKey = (item: FeedItem) =>
	item.reason?.$type === 'app.bsky.feed.defs#reasonRepost'
		? `${item.post.uri}|${item.reason.by.did}`
		: item.post.uri;
