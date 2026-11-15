import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { get, resolveDid } from '../api.js';
import { accountRepo, repoState } from '../state/repo.svelte.js';

// Reading and counting for pages that show numbers. Everything is a public read, kept for
// the session so that redrawing a page does not fetch again.

const kept = new Map<string, Promise<unknown>>();
function once<T>(key: string, load: () => Promise<T>): Promise<T> {
	// A newer copy of an account's repository makes everything worked out before stale.
	key = `${repoState.version}|${key}`;
	let hit = kept.get(key) as Promise<T> | undefined;
	if (!hit) {
		hit = load();
		hit.catch(() => kept.delete(key));
		kept.set(key, hit);
	}
	return hit;
}

export type RepoRecord<T = Record<string, unknown>> = { uri: string; value: T };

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

/** Page by page from the account's own server, for an account the mirror does not have. */
async function listed<T>(did: string, collection: string, since: string | undefined, max: number) {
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
			if (since && made && made < since) older = true;
			else records.push({ uri: record.uri, value: record.value });
		}
		if (older || !page.cursor || !page.records.length) break;
		cursor = page.cursor;
	}
	return records;
}

/**
 * Records of one kind from an account's own repository, newest first, e.g. every post,
 * like or follow it has made. They come from the account's whole repository, fetched in
 * one go (and already on this device for the signed-in account), so asking for several
 * kinds costs nothing extra. `since` (an ISO date) leaves out older records, judged by
 * their `createdAt`; `max` caps how many are returned (default 5000).
 */
export function repoRecords<T = Record<string, unknown>>(
	repo: string,
	collection: string,
	options: { since?: string; max?: number } = {}
): Promise<RepoRecord<T>[]> {
	const max = Math.min(options.max ?? 5000, 50_000);
	return once(`records|${repo}|${collection}|${options.since ?? ''}|${max}`, async () => {
		const did = await resolveDid(repo.replace(/^@/, ''));
		const archive = await accountRepo(did).catch(() => null);
		if (!archive) return (await listed<T>(did, collection, options.since, max)).slice(0, max);
		const records: RepoRecord<T>[] = [];
		const all = archive.records(collection);
		for (let index = all.length - 1; index >= 0 && records.length < max; index--) {
			const { rkey, value } = all[index];
			const made = (value as { createdAt?: string }).createdAt;
			if (options.since && made && made < options.since) continue;
			records.push({ uri: `at://${did}/${collection}/${rkey}`, value: value as T });
		}
		return records;
	});
}

/** Runs `work` over the items, a few at a time. */
async function inParallel<T, R>(
	items: T[],
	limit: number,
	work: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (next < items.length) {
				const index = next++;
				results[index] = await work(items[index]);
			}
		})
	);
	return results;
}

/**
 * An account's own posts with their like, repost and reply counts, newest first. Replies
 * are left out unless asked for. `max` defaults to 500. The posts are found in the
 * account's repository; only their counts are looked up, 25 posts a request.
 */
export function authorPosts(
	actor: string,
	options: { since?: string; max?: number; replies?: boolean } = {}
): Promise<AppBskyFeedDefs.PostView[]> {
	const max = Math.min(options.max ?? 500, 5000);
	const key = `posts|${actor}|${options.since ?? ''}|${max}|${options.replies}`;
	return once(key, async () => {
		const records = await repoRecords<{ reply?: unknown }>(actor, 'app.bsky.feed.post', {
			since: options.since
		});
		const uris = records
			.filter((record) => options.replies || !record.value.reply)
			.slice(0, max)
			.map((record) => record.uri);
		const batches = Array.from({ length: Math.ceil(uris.length / 25) }, (_, index) =>
			uris.slice(index * 25, index * 25 + 25)
		);
		const found = await inParallel(batches, 6, (batch) =>
			get('app.bsky.feed.getPosts', { uris: batch }).then(
				(result) => result.posts,
				() => [] as AppBskyFeedDefs.PostView[]
			)
		);
		// In the order asked for; a post that has since been deleted is simply absent.
		const posts = new Map<string, AppBskyFeedDefs.PostView>(
			found.flat().map((post) => [post.uri, post])
		);
		return uris.flatMap((uri) => posts.get(uri) ?? []);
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
