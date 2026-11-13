import type { AppBskyNotificationListNotifications } from '@atcute/bluesky';
import { get } from './api.js';
import { Pager, pager, type Page } from './state/pager.svelte.js';
import type { PostView, Profile } from './types.js';

type Notification = AppBskyNotificationListNotifications.Notification;

export type NotificationItem =
	| { kind: 'post'; key: string; reason: string; post: PostView; unread: boolean }
	| {
			kind: 'group';
			key: string;
			reason: string;
			authors: Profile[];
			subject?: PostView;
			unread: boolean;
			at: string;
	  };

const POSTS = ['reply', 'mention', 'quote', 'subscribed-post'];
const SUBJECTS = ['like', 'repost', 'like-via-repost', 'repost-via-repost'];

async function posts(uris: string[]): Promise<Map<string, PostView>> {
	const out = new Map<string, PostView>();
	const unique = [...new Set(uris)];
	for (let i = 0; i < unique.length; i += 25) {
		const r = await get('app.bsky.feed.getPosts', { uris: unique.slice(i, i + 25) });
		for (const post of r.posts) out.set(post.uri, post);
	}
	return out;
}

/** Collapse likes, reposts and follows into groups and hydrate the posts involved. */
export async function group(notifications: Notification[]): Promise<NotificationItem[]> {
	const byUri = await posts(
		notifications.flatMap((n) =>
			POSTS.includes(n.reason)
				? [n.uri]
				: SUBJECTS.includes(n.reason) && n.reasonSubject
					? [n.reasonSubject]
					: []
		)
	).catch(() => new Map<string, PostView>());

	const items: NotificationItem[] = [];
	const groups = new Map<string, Extract<NotificationItem, { kind: 'group' }>>();
	for (const n of notifications) {
		if (POSTS.includes(n.reason)) {
			const post = byUri.get(n.uri);
			if (post) items.push({ kind: 'post', key: n.uri, reason: n.reason, post, unread: !n.isRead });
			continue;
		}
		const reason = n.reason.replace('-via-repost', '');
		const id = `${reason}|${n.reasonSubject ?? ''}`;
		const existing = groups.get(id);
		if (existing) {
			if (!existing.authors.some((a) => a.did === n.author.did)) existing.authors.push(n.author);
			existing.unread ||= !n.isRead;
			continue;
		}
		const item = {
			kind: 'group' as const,
			key: n.uri,
			reason,
			authors: [n.author as Profile],
			subject: n.reasonSubject ? byUri.get(n.reasonSubject) : undefined,
			unread: !n.isRead,
			at: n.indexedAt
		};
		groups.set(id, item);
		items.push(item);
	}
	return items;
}

export function notificationPager(mentions: boolean): Pager<NotificationItem> {
	return pager(
		`notifications:${mentions}`,
		() =>
			new Pager(
				async (cursor): Promise<Page<NotificationItem>> => {
					const r = await get('app.bsky.notification.listNotifications', {
						cursor,
						limit: 40,
						reasons: mentions ? ['mention', 'reply', 'quote'] : undefined
					});
					return { items: await group(r.notifications), cursor: r.cursor };
				},
				{ persist: `notifications:${mentions}`, id: (item) => item.key }
			)
	);
}
