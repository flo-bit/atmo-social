import { get } from '../api.js';
import { recordHref } from '../util/uri.js';
import type { LocalFeedSource } from '../local-feeds.js';
import type { SavedFeed } from './prefs.js';

/**
 * Names and avatars of saved feeds and lists. Kept in local storage: tab bars are laid
 * out from them, so they have to be available before any request returns.
 */
export type FeedMeta = { name: string; avatar?: string; by?: string; href?: string };
const KEY = 'atmo-social:feed-meta';

function read(): Record<string, FeedMeta> {
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '{}');
	} catch {
		return {};
	}
}
export const feedMeta = $state<Record<string, FeedMeta>>(
	typeof localStorage === 'undefined' ? {} : read()
);
const requested = new Set<string>();

function learn(uri: string, meta: FeedMeta) {
	feedMeta[uri] = meta;
	try {
		localStorage.setItem(KEY, JSON.stringify(feedMeta));
	} catch {
		/* storage full or unavailable */
	}
}

/** Fetch details for saved feeds that are not known yet, and refresh known ones once. */
export function loadFeedMeta(saved: Pick<SavedFeed, 'type' | 'value'>[]) {
	const wanted = saved.filter((f) => f.type !== 'timeline' && !requested.has(f.value));
	for (const f of wanted) requested.add(f.value);
	const feeds = wanted.filter((f) => f.type === 'feed').map((f) => f.value);
	if (feeds.length)
		void get('app.bsky.feed.getFeedGenerators', { feeds })
			.then((r) => {
				for (const feed of r.feeds)
					learn(feed.uri, {
						name: feed.displayName,
						avatar: feed.avatar,
						by: feed.creator.handle,
						href: recordHref(feed.uri, feed.creator)
					});
			})
			.catch(() => feeds.forEach((uri) => requested.delete(uri)));
	for (const { value: uri } of wanted.filter((f) => f.type === 'list'))
		void get('app.bsky.graph.getList', { list: uri, limit: 1 })
			.then(({ list }) =>
				learn(uri, {
					name: list.name,
					avatar: list.avatar,
					by: list.creator.handle,
					href: recordHref(uri, list.creator)
				})
			)
			.catch(() => requested.delete(uri));
}

/** The same for the feeds and lists a device feed takes its posts from. */
export const loadSourceMeta = (sources: LocalFeedSource[]) =>
	loadFeedMeta(
		sources.flatMap((source) =>
			source.type === 'feed' || source.type === 'list'
				? [{ type: source.type, value: source.uri }]
				: []
		)
	);

/** Known names by address, for naming sources. */
export const feedNames = (): Record<string, string> =>
	Object.fromEntries(Object.entries(feedMeta).map(([uri, meta]) => [uri, meta.name]));
