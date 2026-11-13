import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { get } from './api.js';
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
	| { type: 'bookmarks' };

export const sourceKey = (s: FeedSource) => `feed:${Object.values(s).join('|')}`;

const wrap = (posts: PostView[]): FeedItem[] => posts.map((post) => ({ post }));
const LIMIT = 30;

async function fetchPage(source: FeedSource, cursor: string | undefined): Promise<Page<FeedItem>> {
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

export function feedPager(source: FeedSource): Pager<FeedItem> {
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

/** URI of the newest item, to detect new posts without disturbing the loaded list. */
export async function peekLatest(source: FeedSource): Promise<string | undefined> {
	const page = await fetchPage(source, undefined);
	const first = page.items.find((item) => item.reason?.$type !== 'app.bsky.feed.defs#reasonPin');
	return first && rowKey(first);
}

export const rowKey = (item: FeedItem) =>
	item.reason?.$type === 'app.bsky.feed.defs#reasonRepost'
		? `${item.post.uri}|${item.reason.by.did}`
		: item.post.uri;
