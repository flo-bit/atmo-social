import type { AppBskyNotificationListNotifications } from '@atcute/bluesky';
import type { Profile } from '../types.js';

export type Raw = AppBskyNotificationListNotifications.Notification;

/** What a row says happened. Reasons this app does not know become `unknown`. */
export type Kind =
	| 'like'
	| 'repost'
	| 'like-via-repost'
	| 'repost-via-repost'
	| 'feed-like'
	| 'follow'
	| 'follow-back'
	| 'starterpack-joined'
	| 'verified'
	| 'unverified'
	| 'contact-match'
	| 'reply'
	| 'mention'
	| 'quote'
	| 'subscribed-post'
	| 'unknown';

/** One row of the list: a single notification, or several that say the same thing. */
export type Group = {
	/** The newest notification in the group. */
	key: string;
	kind: Kind;
	unread: boolean;
	/** When the newest notification in the group was indexed. */
	at: string;
	/** The people in it, each once, newest first. */
	authors: Profile[];
	/** Posts the row is about, newest first: the posts liked, or the posts themselves. */
	posts: string[];
	/** A starter pack or feed the row is about. */
	target?: string;
};

/** Rows that are a post by someone else, shown as the post. */
export const POST_KINDS: readonly Kind[] = ['reply', 'mention', 'quote', 'subscribed-post'];
/** Kinds where several people doing the same thing share a row. */
const SHARED: readonly Kind[] = [
	'like',
	'repost',
	'like-via-repost',
	'repost-via-repost',
	'feed-like',
	'follow',
	'starterpack-joined'
];
/** Kinds where one person doing the same thing to several posts shares a row. */
const REPEATED: readonly Kind[] = ['like', 'repost', 'like-via-repost', 'repost-via-repost'];
const KNOWN: readonly string[] = [
	'follow',
	// Only the service can tell that a follow answers one: its list does not say so today, and
	// following someone now says nothing about who followed first.
	'follow-back',
	'repost',
	'like-via-repost',
	'repost-via-repost',
	'starterpack-joined',
	'verified',
	'unverified',
	'contact-match',
	'reply',
	'mention',
	'quote',
	'subscribed-post'
];
/** Notifications further apart than this are separate events. */
export const WINDOW = 48 * 3600_000;

export function kindOf(n: Raw): Kind {
	if (n.reason === 'like')
		return n.reasonSubject?.includes('/app.bsky.feed.generator/') ? 'feed-like' : 'like';
	return KNOWN.includes(n.reason) ? (n.reason as Kind) : 'unknown';
}

/** The post a like or repost is of. Through a repost, the service names the repost instead. */
function likedPost(n: Raw): string | undefined {
	const uri = (n.record as { subject?: { uri?: unknown } } | null)?.subject?.uri;
	return typeof uri === 'string' ? uri : n.reasonSubject;
}

type Draft = Group & { subject: string };
const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) < WINDOW;

/**
 * Turn the service's list (newest first) into rows.
 *
 * - People who liked or reposted the same post, followed, or joined through the same starter
 *   pack within two days of each other share a row.
 * - One person who liked or reposted several posts in that time shares a row too.
 * - Posts from an account with alerts on share a row per account.
 * - Replies, mentions and quotes stand alone.
 *
 * With `together` off every notification is a row of its own, as in a list of new followers.
 */
export function group(notifications: readonly Raw[], { together = true } = {}): Group[] {
	const rows: Draft[] = [];
	for (const n of notifications) {
		const kind = kindOf(n);
		const subject = n.reasonSubject ?? '';
		const shared = SHARED.includes(kind);
		const posted = kind === 'subscribed-post';
		const row =
			together && (shared || posted)
				? rows.find(
						(r) =>
							r.kind === kind &&
							near(r.at, n.indexedAt) &&
							(posted ? r.authors[0].did === n.author.did : r.subject === subject)
					)
				: undefined;
		if (row) {
			row.unread ||= !n.isRead;
			if (posted) {
				if (!row.posts.includes(n.uri)) row.posts.push(n.uri);
			} else if (!row.authors.some((a) => a.did === n.author.did)) row.authors.push(n.author);
			continue;
		}
		const post = POST_KINDS.includes(kind)
			? n.uri
			: REPEATED.includes(kind)
				? likedPost(n)
				: undefined;
		rows.push({
			key: `${kind}:${n.uri}`,
			kind,
			unread: !n.isRead,
			at: n.indexedAt,
			authors: [n.author],
			posts: post ? [post] : [],
			target: kind === 'feed-like' || kind === 'starterpack-joined' ? subject : undefined,
			subject
		});
	}

	// One person and several posts: fold the later rows into the first.
	const out: Draft[] = [];
	for (const row of rows) {
		const first =
			together && REPEATED.includes(row.kind) && row.authors.length === 1
				? out.find(
						(r) =>
							r.kind === row.kind &&
							r.authors.length === 1 &&
							r.authors[0].did === row.authors[0].did &&
							near(r.at, row.at)
					)
				: undefined;
		if (!first) {
			out.push(row);
			continue;
		}
		first.unread ||= row.unread;
		for (const post of row.posts) if (!first.posts.includes(post)) first.posts.push(post);
	}
	return out.map((row): Group => {
		const { key, kind, unread, at, authors, posts, target } = row;
		return { key, kind, unread, at, authors, posts, target };
	});
}

/** How a row reads: who, how many more, and what they did. */
export function describe(row: Pick<Group, 'kind' | 'authors' | 'posts'>): {
	/** The people named. */
	names: Profile[];
	/** How many more there are. */
	others: number;
	action: string;
} {
	const { authors } = row;
	const names = authors.slice(0, authors.length === 2 ? 2 : 1);
	const many = row.posts.length > 1 ? `${row.posts.length} of your` : 'your';
	const s = row.posts.length > 1 ? 's' : '';
	const actions: Record<Kind, string> = {
		like: `liked ${many} post${s}`,
		repost: `reposted ${many} post${s}`,
		'like-via-repost': `liked ${many} repost${s}`,
		'repost-via-repost': `reposted ${many} repost${s}`,
		'feed-like': 'liked your feed',
		follow: 'followed you',
		'follow-back': 'followed you back',
		'starterpack-joined': 'joined through your starter pack',
		verified: 'verified you',
		unverified: 'removed their verification of you',
		'contact-match': 'from your contacts is here',
		reply: 'replied to you',
		mention: 'mentioned you',
		quote: 'quoted you',
		'subscribed-post': row.posts.length > 1 ? `posted ${row.posts.length} times` : 'posted',
		unknown: 'sent you a notification'
	};
	return { names, others: authors.length - names.length, action: actions[row.kind] };
}

/** The posts to load for a page of rows: every post shown, without loading a long tail. */
export function wanted(rows: readonly Group[], perRow = 10): string[] {
	return [...new Set(rows.flatMap((row) => row.posts.slice(0, perRow)))];
}
