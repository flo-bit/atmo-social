import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';

const viewer = 'did:plc:readerreaderreaderreader';
const friend = 'did:plc:friendfriendfriendfriend';

const session = vi.hoisted(() => ({ did: '' as string | null, moderation: undefined as unknown }));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
vi.mock('#lib/pages/data.js', () => ({
	repoRecords: async () => [{ uri: 'at://x/app.bsky.graph.follow/1', value: { subject: friend } }]
}));
const lookups = vi.hoisted(() => ({ fail: false }));
vi.mock('../blog/author.js', () => ({
	loadAuthors: async (dids: string[]) => {
		if (lookups.fail) throw new Error('The app view is down');
		return new Map(
			dids.map((did) => [did, { did, handle: 'friend.test', labels: [], viewer: {} }])
		);
	}
}));

const { fewPerPerson, friendsReviews } = await import('./lists.js');

// Reviews r1 (newest) … r60, and later r0, newer than all of them.
let newest = 1;
let failing = false;
const NOW = Date.parse('2026-12-10T12:00:00Z');
const record = (n: number) => ({
	uri: `at://${friend}/social.popfeed.feed.review/r${n}`,
	did: friend,
	time_us: (NOW - n * 60_000) * 1000,
	value: {
		$type: 'social.popfeed.feed.review',
		creativeWorkType: 'movie',
		identifiers: { tmdbId: String(100 + n) },
		title: `Film ${n}`,
		text: 'Text',
		createdAt: new Date(NOW - n * 60_000).toISOString()
	}
});

beforeEach(() => {
	newest = 1;
	failing = false;
	lookups.fail = false;
	session.did = viewer;
	session.moderation = { viewerDid: viewer, prefs: parsePrefs([]).moderation };
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string) => {
			if (failing) return new Response('', { status: 503 });
			const url = new URL(input);
			const from = Number(url.searchParams.get('cursor') ?? newest);
			const limit = Number(url.searchParams.get('limit'));
			const records = Array.from({ length: limit }, (_, k) => from + k)
				.filter((n) => n <= 60)
				.map(record);
			return Response.json({
				records,
				...(from + limit <= 60 ? { cursor: String(from + limit) } : {})
			});
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

const names = (items: { uri: string }[]) => items.map((item) => item.uri.split('/').at(-1));
const range = (from: number, to: number) =>
	Array.from({ length: to - from + 1 }, (_, k) => `r${from + k}`);

describe("friends' reviews", () => {
	it('after a refresh that failed, Try again goes on with the list on screen', async () => {
		const pager = friendsReviews(`${viewer}-a`);
		await pager.more();
		await pager.more();
		expect(names(pager.items)).toEqual(range(1, 40));

		// Someone the reader follows writes a review; the index then fails the refresh.
		newest = 0;
		failing = true;
		await pager.refresh();
		expect(pager.error).toBe('atmo.watch is unavailable');
		expect(pager.items).toHaveLength(40);

		// Try again (InfiniteList's button calls `more()`): the list on screen goes on.
		failing = false;
		await pager.more();
		expect(names(pager.items)).toEqual(range(1, 60));
		expect(pager.done).toBe(true);

		// A refresh that works brings the new one in, on top.
		await pager.refresh();
		expect(names(pager.items)).toEqual(range(0, 19));
	});

	it('gives the same page again when its authors could not be looked up', async () => {
		const pager = friendsReviews(`${viewer}-b`);
		await pager.more();
		lookups.fail = true;
		await pager.more();
		expect(pager.error).toBe('The app view is down');
		lookups.fail = false;
		await pager.more();
		expect(names(pager.items)).toEqual(range(1, 40));
	});
});

describe('new from friends', () => {
	it('shows at most two things a person did', () => {
		const entries = ['a', 'a', 'b', 'a', 'c', 'b', 'b'].map((did, n) => ({ did, n }));
		expect(fewPerPerson(entries).map((entry) => entry.n)).toEqual([0, 1, 2, 4, 5]);
	});
});
