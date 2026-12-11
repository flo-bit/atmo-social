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

const { fewPerPerson, friendsReviews, mergedPager } = await import('./lists.js');
const { Merged } = await import('./api.js');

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

describe('a list read through Merged', () => {
	it('lets Try again wait for a page still loading, rather than read it a second time', async () => {
		// One lane of reviews r1 (newest) … r100, 10 a request; requests can be held back.
		type Item = { review: { uri: string }; at: number };
		let gate: Promise<void> | undefined;
		const lane = async (cursor?: string) => {
			if (gate) await gate;
			const from = Number(cursor ?? 1);
			const items = Array.from({ length: 10 }, (_, k) => from + k)
				.filter((n) => n <= 100)
				.map((n): Item => ({ review: { uri: `r${n}` }, at: 1_000 - n }));
			return { items, cursor: from + 10 <= 100 ? String(from + 10) : undefined };
		};
		let buildFails = false;
		const build = async () => {
			if (buildFails) throw new Error('refresh failed');
			return new Merged([lane], (item: Item) => item.at);
		};
		const pager = mergedPager(build as never, async (found) => found.map((e) => e.review) as never);
		await pager.more();
		expect(names(pager.items)).toEqual(range(1, 20));

		// The next page is under way and slow.
		let open!: () => void;
		gate = new Promise((resolve) => (open = resolve));
		const scrolling = pager.more();
		await new Promise((resolve) => setTimeout(resolve, 0));

		// A pull to refresh fails at once, and Try again asks for the same page meanwhile.
		buildFails = true;
		await pager.refresh();
		expect(pager.error).toBe('refresh failed');
		buildFails = false;
		const retry = pager.more();
		await new Promise((resolve) => setTimeout(resolve, 0));
		gate = undefined;
		open();
		await Promise.all([scrolling, retry]);
		// Bounded, so that a list that stops going on fails here rather than hanging.
		for (let n = 0; n < 10 && !pager.done; n++) await pager.more();

		expect(names(pager.items)).toEqual(range(1, 100));
	});
});

describe('new from friends', () => {
	it('shows at most two things a person did', () => {
		const entries = ['a', 'a', 'b', 'a', 'c', 'b', 'b'].map((did, n) => ({ did, n }));
		expect(fewPerPerson(entries).map((entry) => entry.n)).toEqual([0, 1, 2, 4, 5]);
	});
});
