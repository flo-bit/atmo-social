import { get, post as call } from '../api.js';
import { Pager, pager, type Page } from '../state/pager.svelte.js';
import { session } from '../state/session.svelte.js';
import type { PostView } from '../types.js';
import { group, wanted, type Raw } from './group.js';
import { assemble, visible, type NotificationItem } from './hydrate.js';

export type { NotificationItem };
import { seenUpTo, whenReady, type Top } from './unread.js';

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

/** The first page of the full list as last loaded, and whose it is, for marking it as seen. */
export const top = $state<{ current: (Top & { did: string | null }) | null }>({ current: null });
let marked: Top | null = null;
/** Tabs showing a page with a post that could not be loaded. */
const partial = $state<Partial<Record<Tab, boolean>>>({});
export const isPartial = (tab: Tab) => !!partial[tab];
/** How many pages in a row gave a tab no rows. */
const empties = $state<Partial<Record<Tab, number>>>({});
/**
 * After this many pages without a row the list stops loading on its own: a tab for something
 * rare would otherwise read the account's whole history looking for it.
 */
export const EMPTY_PAGES = 3;
export const isHeld = (tab: Tab) => (empties[tab] ?? 0) >= EMPTY_PAGES;
export function resume(tab: Tab) {
	empties[tab] = 0;
}

const chunks = <T>(items: T[], size: number) =>
	Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
		items.slice(i * size, (i + 1) * size)
	);

/** The posts asked for, and which of them could not be asked for successfully. */
async function posts(uris: string[]) {
	const found = new Map<string, PostView>();
	const failed = new Set<string>();
	await Promise.all(
		chunks(uris, 25).map((part) =>
			get('app.bsky.feed.getPosts', { uris: part }).then(
				(r) => {
					for (const post of r.posts) found.set(post.uri, post);
				},
				() => {
					for (const uri of part) failed.add(uri);
				}
			)
		)
	);
	return { found, failed };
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

/** Group a page and load what its rows show. */
export async function hydrate(notifications: readonly Raw[], together = true) {
	const options = session.moderation;
	const rows = group(
		notifications.filter((n) => visible(n, options)),
		{ together }
	);
	const [{ found, failed }, names] = await Promise.all([
		posts(wanted(rows)),
		targets([...new Set(rows.flatMap((row) => row.target ?? []))])
	]);
	return assemble(rows, { posts: found, failed, names }, options);
}

export function notificationPager(tab: Tab = 'all'): Pager<NotificationItem> {
	const { reasons, separate } = TABS.find((t) => t.value === tab) ?? TABS[0];
	return pager(
		`notifications:${tab}`,
		() =>
			new Pager(
				async (cursor): Promise<Page<NotificationItem>> => {
					// Which rows are left out goes by the account's preferences (mutes, muted words,
					// labels), and the page is kept as decided. Right after a first sign-in they
					// may still be loading.
					await whenReady(() => session.prefsReady);
					const requestedAt = Date.now();
					const r = await get('app.bsky.notification.listNotifications', {
						cursor,
						limit: 50,
						reasons
					});
					const { items, complete } = await hydrate(r.notifications, !separate);
					empties[tab] = items.length ? 0 : (cursor ? (empties[tab] ?? 0) : 0) + 1;
					if (!complete) partial[tab] = true;
					else if (!cursor) partial[tab] = false;
					if (!cursor && tab === 'all') {
						const newest = r.notifications[0] && Date.parse(r.notifications[0].indexedAt);
						// A page with a post that failed to load is not one the reader has seen, and
						// it replaces an earlier page: that one is not what is on screen any more.
						top.current = complete
							? { requestedAt, newestAt: newest || undefined, did: session.did }
							: null;
					}
					return { items, cursor: r.cursor };
				},
				{ persist: `notifications-rows:${tab}`, key: (item) => item.key, id: (item) => item.id }
			)
	);
}

/** Whether the full list as loaded has been marked as seen. */
export const isSeen = () => !!top.current && top.current === marked;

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
