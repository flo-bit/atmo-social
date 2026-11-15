import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { get, resolveDid } from '../api.js';

// Reading and counting for pages that show numbers. Everything is a public read, kept for
// the session so that redrawing a page does not fetch again.

const kept = new Map<string, Promise<unknown>>();
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
	let hit = kept.get(key) as Promise<T> | undefined;
	if (!hit) {
		hit = load();
		hit.catch(() => kept.delete(key));
		kept.set(key, hit);
	}
	return hit;
}

export type RepoRecord<T = Record<string, unknown>> = { uri: string; cid: string; value: T };

/** Where an account keeps its records. */
export async function pdsOf(did: string): Promise<string> {
	const url = did.startsWith('did:web:')
		? `https://${decodeURIComponent(did.slice(8))}/.well-known/did.json`
		: `https://plc.directory/${did}`;
	const document = (await (await fetch(url)).json()) as {
		service?: { id: string; serviceEndpoint: string }[];
	};
	const pds = document.service?.find((service) => service.id.endsWith('#atproto_pds'));
	if (!pds || !/^https:\/\//.test(pds.serviceEndpoint)) throw new Error('Account not found');
	return pds.serviceEndpoint.replace(/\/$/, '');
}

/**
 * Records of one kind from an account's own repository, newest first, e.g. every post,
 * like or follow it has made. `since` (an ISO date) stops at older records, judged by
 * their `createdAt`; `max` caps how many are read (default 3000).
 */
export function repoRecords<T = Record<string, unknown>>(
	repo: string,
	collection: string,
	options: { since?: string; max?: number } = {}
): Promise<RepoRecord<T>[]> {
	const max = Math.min(options.max ?? 3000, 20_000);
	return once(`records|${repo}|${collection}|${options.since ?? ''}|${max}`, async () => {
		const did = await resolveDid(repo.replace(/^@/, ''));
		const pds = await pdsOf(did);
		const records: RepoRecord<T>[] = [];
		let cursor: string | undefined;
		while (records.length < max) {
			const search = new URLSearchParams({ repo: did, collection, limit: '100' });
			if (cursor) search.set('cursor', cursor);
			const response = await fetch(`${pds}/xrpc/com.atproto.repo.listRecords?${search}`);
			if (!response.ok) throw new Error('These records could not be read');
			const page = (await response.json()) as { records: RepoRecord<T>[]; cursor?: string };
			let older = false;
			for (const record of page.records) {
				const made = (record.value as { createdAt?: string }).createdAt;
				if (options.since && made && made < options.since) older = true;
				else records.push(record);
			}
			if (older || !page.cursor || !page.records.length) break;
			cursor = page.cursor;
		}
		return records.slice(0, max);
	});
}

/**
 * An account's posts with their like, repost and reply counts, newest first. Replies and
 * reposts are left out unless asked for. `max` defaults to 500.
 */
export function authorPosts(
	actor: string,
	options: { since?: string; max?: number; replies?: boolean; reposts?: boolean } = {}
): Promise<AppBskyFeedDefs.PostView[]> {
	const max = Math.min(options.max ?? 500, 5000);
	const key = `posts|${actor}|${options.since ?? ''}|${max}|${options.replies}|${options.reposts}`;
	return once(key, async () => {
		const posts: AppBskyFeedDefs.PostView[] = [];
		let cursor: string | undefined;
		while (posts.length < max) {
			const page = await get('app.bsky.feed.getAuthorFeed', {
				actor: actor.replace(/^@/, ''),
				filter: options.replies ? 'posts_with_replies' : 'posts_no_replies',
				limit: 100,
				cursor
			});
			let older = false;
			for (const item of page.feed) {
				const repost = item.reason?.$type === 'app.bsky.feed.defs#reasonRepost';
				if (repost && !options.reposts) continue;
				const made = (item.post.record as { createdAt?: string }).createdAt ?? item.post.indexedAt;
				// A repost of an old post does not mean the account's own posts have run out.
				if (options.since && made < options.since) older ||= !repost;
				else posts.push(item.post);
			}
			if (older || !page.cursor || !page.feed.length) break;
			cursor = page.cursor;
		}
		return posts.slice(0, max);
	});
}

/** The local calendar day of a time, as YYYY-MM-DD. */
export function dayOf(time: string | Date): string {
	const date = new Date(time);
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** How many items fall on each day (or each month with `by: 'month'`, as YYYY-MM). */
export function countBy<T>(
	items: T[],
	time: (item: T) => string | undefined,
	by: 'day' | 'month' = 'day',
	amount: (item: T) => number = () => 1
): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const item of items) {
		const at = time(item);
		if (!at || Number.isNaN(Date.parse(at))) continue;
		const key = by === 'month' ? dayOf(at).slice(0, 7) : dayOf(at);
		counts[key] = (counts[key] ?? 0) + amount(item);
	}
	return counts;
}

/** The `count` items with the highest `score`. */
export const top = <T>(items: T[], count: number, score: (item: T) => number): T[] =>
	[...items].sort((a, b) => score(b) - score(a)).slice(0, count);

export const sum = <T>(items: T[], amount: (item: T) => number): number =>
	items.reduce((total, item) => total + amount(item), 0);

/** When a post was written. */
export const postedAt = (post: AppBskyFeedDefs.PostView): string =>
	(post.record as { createdAt?: string }).createdAt ?? post.indexedAt;
