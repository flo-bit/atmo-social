import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { get } from './api.js';
import { matchesLocalFeed, type FeedRules } from './local-feeds.js';
import { localFeeds } from './state/local-feeds.svelte.js';
import { Pager, pager, type Page } from './state/pager.svelte.js';

export type FeedItem = AppBskyFeedDefs.FeedViewPost;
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
	/** A feed made on this device; `rev` changes when it is edited. */
	| { type: 'local'; id: string; rev: number };

export const sourceKey = (s: FeedSource) => `feed:${Object.values(s).join('|')}`;

const wrap = (posts: PostView[]): FeedItem[] => posts.map((post) => ({ post }));
const LIMIT = 30;

async function fetchPage(
	source: Exclude<FeedSource, { type: 'local' }>,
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
			const r = await get('app.bsky.feed.searchPosts', {
				q: source.q,
				sort: source.sort,
				limit: 25,
				cursor
			});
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

/**
 * A page of a device feed: the next page of every source, narrowed by the feed's rules.
 * The cursor holds each source's own cursor; null marks a source that has run out.
 */
async function fetchLocalPage(
	feed: FeedRules,
	cursor: string | undefined
): Promise<Page<FeedItem>> {
	const cursors: (string | null)[] = cursor ? JSON.parse(cursor) : feed.sources.map(() => '');
	const items: FeedItem[] = [];
	let reached = false;
	// Strict rules can empty a whole page; look a little further before showing nothing.
	for (let round = 0; round < 4 && items.length < 8 && cursors.some((c) => c !== null); round++) {
		const pages = await Promise.all(
			feed.sources.map((source, index) =>
				cursors[index] === null
					? null
					: fetchPage(
							source.type === 'author' ? { ...source, filter: 'posts_no_replies' } : source,
							cursors[index] || undefined
						).catch(() => null)
			)
		);
		pages.forEach((page, index) => {
			if (!page) return void (cursors[index] = null);
			reached = true;
			cursors[index] = page.cursor ?? null;
			items.push(...page.items.filter((item) => matchesLocalFeed(feed, item)));
		});
	}
	if (!reached && !cursor) throw new Error('This feed could not be loaded.');
	if (feed.order === 'top') items.sort((a, b) => (b.post.likeCount ?? 0) - (a.post.likeCount ?? 0));
	else if (feed.sources.length > 1 || feed.order === 'latest')
		items.sort((a, b) => createdAt(b).localeCompare(createdAt(a)));
	return {
		items,
		cursor: cursors.some((c) => c !== null) ? JSON.stringify(cursors) : undefined
	};
}

/** The first posts of a recipe, for showing a fixed number of them somewhere. */
export async function loadFeedItems(feed: FeedRules, limit: number): Promise<FeedItem[]> {
	const items = new Map<string, FeedItem>();
	let cursor: string | undefined;
	for (let page = 0; page < 3 && items.size < limit; page++) {
		const next = await fetchLocalPage(feed, cursor);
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
				(cursor) => (feed ? fetchLocalPage(feed, cursor) : Promise.resolve({ items: [] })),
				{ key: rowKey, id: rowKey }
			);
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
