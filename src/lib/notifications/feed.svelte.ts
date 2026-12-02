import { get, post as call } from '../api.js';
import { leftOut, profileUi } from '../moderation.js';
import { Pager, pager, type Page } from '../state/pager.svelte.js';
import { session } from '../state/session.svelte.js';
import type { PostView } from '../types.js';
import { recordHref } from '../util/uri.js';
import { group, wanted, POST_KINDS, type Group, type Raw } from './group.js';
import { seenUpTo, type Top } from './unread.js';

export type Tab = 'all' | 'mentions' | 'follows' | 'alerts';
export const TABS: readonly {
	value: Tab;
	label: string;
	reasons?: string[];
	/** Every notification is a row of its own. */
	separate?: boolean;
	empty: string;
}[] = [
	{ value: 'all', label: 'All', empty: 'No notifications yet' },
	{
		value: 'mentions',
		label: 'Mentions',
		reasons: ['mention', 'reply', 'quote'],
		empty: 'No mentions yet'
	},
	{
		value: 'follows',
		label: 'Follows',
		reasons: ['follow'],
		separate: true,
		empty: 'No new followers yet'
	},
	{
		value: 'alerts',
		label: 'Post alerts',
		reasons: ['subscribed-post'],
		empty: 'Use the bell on a profile to get its posts here'
	}
];

export type NotificationItem = Omit<Group, 'posts' | 'target'> & {
	/** Changes when the row does. */
	id: string;
	/** How many posts the row is about, loaded or not. */
	postCount: number;
	posts: PostView[];
	target?: { name?: string; href?: string };
};

/** The first page of the full list as last loaded, and whose it is, for marking it as seen. */
export const top = $state<{ current: (Top & { did: string | null }) | null }>({ current: null });
let marked: Top | null = null;

const chunks = <T>(items: T[], size: number) =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
		items.slice(i * size, (i + 1) * size)
	);

async function posts(uris: string[]): Promise<Map<string, PostView>> {
	const pages = await Promise.all(
		chunks(uris, 25).map((part) =>
			get('app.bsky.feed.getPosts', { uris: part }).then(
				(r) => r.posts,
				() => []
			)
		)
	);
	return new Map(pages.flat().map((post) => [post.uri, post]));
}

/** Names of the starter packs and feeds rows are about. */
async function targets(uris: string[]): Promise<Map<string, string>> {
	const packs = uris.filter((uri) => uri.includes('/app.bsky.graph.starterpack/'));
	const feeds = uris.filter((uri) => uri.includes('/app.bsky.feed.generator/'));
	const [a, b] = await Promise.all([
		packs.length
			? get('app.bsky.graph.getStarterPacks', { uris: packs.slice(0, 25) }).then(
					(r) =>
						r.starterPacks.map((p) => [p.uri, (p.record as { name?: string }).name ?? ''] as const),
					() => []
				)
			: [],
		feeds.length
			? get('app.bsky.feed.getFeedGenerators', { feeds: feeds.slice(0, 25) }).then(
					(r) => r.feeds.map((f) => [f.uri, f.displayName] as const),
					() => []
				)
			: []
	]);
	return new Map([...a, ...b]);
}

/** Someone not followed whose account is hidden here does not get a row. */
const shown = (n: Raw) =>
	!!n.author.viewer?.following || !profileUi(n.author, 'list', session.moderation).filters.length;

/** Group a page and load what its rows show. */
export async function hydrate(
	notifications: readonly Raw[],
	together = true
): Promise<NotificationItem[]> {
	const rows = group(notifications.filter(shown), { together });
	const [byUri, names] = await Promise.all([
		posts(wanted(rows)),
		targets([...new Set(rows.flatMap((row) => row.target ?? []))])
	]);
	return rows.flatMap((row) => {
		const theirs = POST_KINDS.includes(row.kind);
		const followed = !!row.authors[0].viewer?.following;
		const found = row.posts
			.flatMap((uri) => byUri.get(uri) ?? [])
			// A stranger's post that the reader's settings hide, by a muted word for one.
			.filter((post) => !theirs || followed || !leftOut(post, session.moderation));
		// A reply that has been deleted since has nothing to show.
		if (theirs && !found.length) return [];
		return [
			{
				...row,
				id: `${row.key}|${row.authors.length}|${row.posts.length}|${row.unread}`,
				postCount: theirs ? found.length : row.posts.length,
				posts: found,
				target: row.target
					? { name: names.get(row.target) || undefined, href: recordHref(row.target) }
					: undefined
			}
		];
	});
}

export function notificationPager(tab: Tab = 'all'): Pager<NotificationItem> {
	const { reasons, separate } = TABS.find((t) => t.value === tab) ?? TABS[0];
	return pager(
		`notifications:${tab}`,
		() =>
			new Pager(
				async (cursor): Promise<Page<NotificationItem>> => {
					const requestedAt = Date.now();
					const r = await get('app.bsky.notification.listNotifications', {
						cursor,
						limit: 50,
						reasons
					});
					const items = await hydrate(r.notifications, !separate);
					if (!cursor && tab === 'all') {
						const newest = r.notifications[0] && Date.parse(r.notifications[0].indexedAt);
						top.current = { requestedAt, newestAt: newest || undefined, did: session.did };
					}
					return { items, cursor: r.cursor };
				},
				{ persist: `notifications-rows:${tab}`, key: (item) => item.key, id: (item) => item.id }
			)
	);
}

/**
 * Tell the service that the loaded first page of the full list has been seen. The other tabs
 * leave things out, so they mark nothing. Returns whether there was a new page to mark.
 */
export function markSeen(): boolean {
	const page = top.current;
	if (!page || page === marked || page.did !== session.did) return false;
	marked = page;
	session.unreadNotifications = 0;
	void call('app.bsky.notification.updateSeen', { seenAt: seenUpTo(page).toISOString() }).catch(
		() => {}
	);
	return true;
}
