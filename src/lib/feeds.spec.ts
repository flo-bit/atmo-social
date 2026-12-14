import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtmosphereItem, AtmosphereKind, AtmosphereSource } from './atmosphere/types.js';
import type { FeedItem, FeedSource } from './feeds.js';

const FOR_YOU = 'at://did:plc:3guzzweuqraryl3rdkimjamk/app.bsky.feed.generator/for-you';
const DAYLIGHT_FOR_YOU =
	'at://did:plc:3guzzweuqraryl3rdkimjamk/app.bsky.feed.generator/daylight-for-you';
const VANILLA_FOR_YOU =
	'at://did:plc:3guzzweuqraryl3rdkimjamk/app.bsky.feed.generator/vanilla-for-you';

const mocks = vi.hoisted(() => ({
	get: vi.fn(),
	settings: { atmosphereInForYou: true, appsOff: [] as string[] },
	session: { signedIn: true, did: 'did:plc:alice' as string | null },
	allKinds: ['blog', 'event', 'grain', 'livestream', 'review', 'repo'] as AtmosphereKind[],
	enabledKinds: [] as AtmosphereKind[],
	atmospherePages: vi.fn(),
	fetchSkeleton: vi.fn(),
	hydrateBatch: vi.fn(),
	persist: vi.fn(),
	persisted: vi.fn<(key: string) => { data: unknown; at: number } | undefined>(),
	forget: vi.fn(),
	stored: new Map<string, { data: unknown; at: number }>(),
	seen: new Set<string>()
}));

vi.mock('./api.js', () => ({
	ApiError: class ApiError extends Error {
		constructor(
			public error: string,
			message: string | undefined,
			public status: number
		) {
			super(message || error);
		}
	},
	get: mocks.get,
	signedIn: () => mocks.session.signedIn,
	waitForAuth: async () => {},
	errorMessage: (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
}));
vi.mock('./state/ui.svelte.js', () => ({ settings: mocks.settings }));
vi.mock('./state/session.svelte.js', () => ({ session: mocks.session }));
vi.mock('./state/local-feeds.svelte.js', () => ({ localFeeds: { items: [] } }));
vi.mock('./state/library.svelte.js', () => ({ libraryPage: vi.fn() }));
vi.mock('./state/persist.js', () => ({
	persist: mocks.persist,
	persisted: mocks.persisted,
	forget: mocks.forget,
	persistedEntries: () => mocks.stored.entries()
}));
vi.mock('./atmosphere/seen.js', () => ({ isSeen: (uri: string) => mocks.seen.has(uri) }));
vi.mock('./atmosphere/hydrate.js', () => ({ hydrateAtmosphereBatch: mocks.hydrateBatch }));
vi.mock('./atmosphere/foryou.js', () => ({
	ALL_ATMOSPHERE_KINDS: mocks.allKinds,
	fetchForYouSkeleton: mocks.fetchSkeleton,
	enabledAtmosphereKinds: (kinds?: readonly AtmosphereKind[]) =>
		kinds ? kinds.filter((k) => mocks.enabledKinds.includes(k)) : [...mocks.enabledKinds],
	atmosphereSourceKey: (source: AtmosphereSource) =>
		`atmo:${source.provider}:${mocks.session.did ?? 'anon'}:${(source.kinds
			? source.kinds.filter((k) => mocks.enabledKinds.includes(k))
			: mocks.enabledKinds
		).join(',')}`
}));
vi.mock('./atmosphere/index.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('./atmosphere/index.js')>()),
	atmospherePages: mocks.atmospherePages
}));

const { saveKinds, selectedKinds } = await import('./atmosphere/preferences.svelte.js');
const { dropPagers } = await import('./state/pager.svelte.js');
const {
	companionSourcesFor,
	entryKey,
	feedPager,
	normalizeEntry,
	rowKey,
	sourceKey,
	withDeadline
} = await import('./feeds.js');

const makePost = (n: number, repostBy?: string): FeedItem =>
	({
		post: {
			uri: `at://did:plc:author/app.bsky.feed.post/p${n}`,
			cid: `cid-${n}`,
			author: { did: 'did:plc:author', handle: 'author.test' },
			record: {
				$type: 'app.bsky.feed.post',
				text: `Post ${n}`,
				createdAt: '2026-12-01T12:00:00.000Z'
			},
			indexedAt: '2026-12-01T12:00:00.000Z'
		},
		...(repostBy
			? {
					reason: {
						$type: 'app.bsky.feed.defs#reasonRepost',
						by: { did: repostBy, handle: 'reposter.test' },
						indexedAt: '2026-12-01T12:00:00.000Z'
					}
				}
			: {})
	}) as FeedItem;

const makeAtmo = (n: number): AtmosphereItem =>
	({
		kind: 'blog',
		uri: `at://did:plc:writer/site.standard.document/a${n}`,
		rkey: `a${n}`,
		author: { did: 'did:plc:writer', handle: 'writer.test' },
		createdAt: '2026-12-01T12:00:00.000Z',
		covered: false,
		inline: 'readers',
		post: {
			rkey: `a${n}`,
			did: 'did:plc:writer',
			title: `Article ${n}`,
			url: `https://writer.test/a${n}`,
			publishedAt: '2026-12-01T12:00:00.000Z',
			publication: '3pub',
			publicationName: 'Notes',
			elsewhere: false,
			readable: true,
			labels: []
		}
	}) as AtmosphereItem;

beforeEach(() => {
	dropPagers();
	mocks.get.mockReset();
	mocks.atmospherePages.mockReset();
	mocks.fetchSkeleton.mockReset();
	mocks.hydrateBatch.mockReset();
	mocks.persist.mockReset();
	mocks.persisted.mockReset();
	mocks.persisted.mockImplementation((key: string) => mocks.stored.get(key));
	mocks.forget.mockReset();
	mocks.forget.mockImplementation((key: string) => mocks.stored.delete(key));
	mocks.stored.clear();
	mocks.seen.clear();
	mocks.settings.atmosphereInForYou = true;
	mocks.settings.appsOff = [];
	mocks.session.signedIn = true;
	mocks.session.did = 'did:plc:alice';
	mocks.enabledKinds = [...mocks.allKinds];
	saveKinds(mocks.enabledKinds);
});

describe('companionSourcesFor and sourceKey', () => {
	it('keeps selection per account independently of app switches and requests only enabled kinds', async () => {
		const source = { type: 'feed', uri: FOR_YOU } as const;
		saveKinds(['event', 'blog']);
		mocks.enabledKinds = ['blog', 'grain'];
		expect(sourceKey(source)).toContain('alice:blog:1');
		mocks.get.mockResolvedValue({ feed: [makePost(1)] });
		mocks.atmospherePages.mockReturnValue(async () => ({ items: [] }));
		await feedPager(source).more();
		expect(mocks.atmospherePages).toHaveBeenCalledWith(
			{ provider: 'foryou', kinds: ['blog'] },
			expect.any(AbortSignal)
		);
		mocks.session.did = 'did:plc:bob';
		expect(selectedKinds()).toBeUndefined();
		saveKinds([]);
		expect(companionSourcesFor(source)).toEqual([]);
		mocks.session.did = 'did:plc:alice';
		mocks.enabledKinds.push('event');
		expect(selectedKinds()).toEqual(['blog', 'event']);
		expect(sourceKey(source)).toContain('alice:blog,event:1');
	});

	it.each(['None', 'refresh', 'account switch'])(
		'stops a pending skeleton on %s before it can start detail reads',
		async (change) => {
			const { atmospherePages } =
				await vi.importActual<typeof import('./atmosphere/index.js')>('./atmosphere/index.js');
			mocks.atmospherePages.mockImplementation(atmospherePages);
			mocks.get.mockResolvedValue({ feed: [makePost(1)] });
			let resolve!: (value: unknown) => void;
			mocks.fetchSkeleton
				.mockReturnValueOnce(new Promise((done) => (resolve = done)))
				.mockResolvedValue({ feed: [] });
			const list = feedPager(FOR_YOU_SOURCE);
			const pending = list.more();
			await vi.waitFor(() => expect(mocks.fetchSkeleton).toHaveBeenCalledTimes(1));
			const { signal } = mocks.fetchSkeleton.mock.calls[0][0];
			expect(signal.aborted).toBe(false);
			if (change === 'None') {
				saveKinds([]);
				feedPager(FOR_YOU_SOURCE);
			} else if (change === 'refresh') {
				await list.refresh();
				expect(mocks.fetchSkeleton.mock.calls[1][0].signal.aborted).toBe(false);
			} else dropPagers();
			expect(signal.aborted).toBe(true);
			// Even a transport that ignores cancellation must not start more work.
			resolve({ feed: [{ record: makeAtmo(1).uri }], cursor: 'next' });
			await pending;
			expect(mocks.hydrateBatch).not.toHaveBeenCalled();
			expect(mocks.fetchSkeleton).toHaveBeenCalledTimes(change === 'refresh' ? 2 : 1);
		}
	);

	it('discards late snapshots and starts fresh when returning to a selection', async () => {
		const source = { type: 'feed', uri: FOR_YOU } as const;
		const first = feedPager(source);
		mocks.get.mockResolvedValue({ feed: [makePost(1)] });
		mocks.atmospherePages.mockReturnValue(async () => ({ items: [makeAtmo(1)] }));
		const pending = first.refresh();
		saveKinds([]);
		const plain = feedPager(source);
		await pending;
		expect(mocks.persist).not.toHaveBeenCalled();
		await plain.more();
		expect(plain.items.map((row) => row.kind)).toEqual(['post']);
		saveKinds(mocks.enabledKinds);
		expect(feedPager(source)).not.toBe(first);
	});

	it('attaches the foryou companion only on the main For You feed when signed in and enabled', () => {
		const forYou: FeedSource = { type: 'feed', uri: FOR_YOU };
		expect(companionSourcesFor(forYou)).toEqual([
			{ source: { provider: 'foryou', kinds: mocks.enabledKinds }, weight: 1 }
		]);
		expect(sourceKey(forYou)).toContain(
			'atmo:foryou:did:plc:alice:blog,event,grain,livestream,review,repo:1'
		);

		const others: FeedSource[] = [
			{ type: 'following' },
			{ type: 'feed', uri: DAYLIGHT_FOR_YOU },
			{ type: 'feed', uri: VANILLA_FOR_YOU },
			{ type: 'author', actor: 'did:plc:alice', filter: 'posts_and_author_threads' },
			{ type: 'list', uri: 'at://did:plc:alice/app.bsky.graph.list/1' },
			{ type: 'likes', actor: 'did:plc:alice' },
			{ type: 'search', q: 'atmo', sort: 'latest' },
			{ type: 'bookmarks' }
		];
		for (const source of others) {
			expect(companionSourcesFor(source)).toEqual([]);
			expect(sourceKey(source)).not.toContain('atmo:');
		}
	});

	it('disables companion blending when setting is off, signed out, or all apps are off', () => {
		const forYou: FeedSource = { type: 'feed', uri: FOR_YOU };
		const blendedKey = sourceKey(forYou);

		mocks.settings.atmosphereInForYou = false;
		expect(companionSourcesFor(forYou)).toEqual([]);
		expect(sourceKey(forYou)).not.toBe(blendedKey);
		expect(sourceKey(forYou)).not.toContain('atmo:');

		mocks.settings.atmosphereInForYou = true;
		mocks.session.signedIn = false;
		expect(companionSourcesFor(forYou)).toEqual([]);

		mocks.session.signedIn = true;
		mocks.enabledKinds = [];
		expect(companionSourcesFor(forYou)).toEqual([]);

		mocks.enabledKinds = ['event', 'grain'];
		expect(companionSourcesFor(forYou)).toHaveLength(1);
		expect(sourceKey(forYou)).toContain('event,grain');
		expect(sourceKey(forYou)).not.toBe(blendedKey);
	});
});

describe('Following pagination', () => {
	it.each([{ cycle: ['a'] }, { cycle: ['a', 'b'] }])(
		'stops when the timeline repeats a cursor: $cycle',
		async ({ cycle }) => {
			for (const cursor of cycle) mocks.get.mockResolvedValueOnce({ feed: [makePost(1)], cursor });
			mocks.get.mockResolvedValueOnce({ feed: [makePost(2)], cursor: 'a' });
			const list = feedPager({ type: 'following' });
			for (let i = 0; i < cycle.length; i++) await list.more();
			expect(list.done).toBe(false);
			await list.more();
			expect(list.done).toBe(true);
			expect(list.items.at(-1)).toEqual({ kind: 'post', item: makePost(2) });
			await list.more();
			expect(mocks.get).toHaveBeenCalledTimes(cycle.length + 1);

			mocks.get.mockResolvedValueOnce({ feed: [makePost(3)], cursor: 'a' });
			await list.refresh();
			expect(list.done).toBe(false);
		}
	);
});

describe('feedPager companion blending', () => {
	it('blends one Atmosphere item in four rows on For You across pages', async () => {
		mocks.get.mockImplementation(async (_nsid: string, params: { cursor?: string }) => {
			const offset = Number(params.cursor ?? 0);
			return {
				feed: Array.from({ length: 30 }, (_, i) => makePost(offset + i)),
				cursor: offset < 60 ? String(offset + 30) : undefined
			};
		});
		mocks.atmospherePages.mockReturnValue(async (cursor?: string) => {
			const offset = Number(cursor ?? 0);
			return {
				items: Array.from({ length: 6 }, (_, i) => makeAtmo(offset + i)),
				cursor: offset < 12 ? String(offset + 6) : undefined
			};
		});

		const list = feedPager({ type: 'feed', uri: FOR_YOU });
		await list.more();

		expect(list.items).toHaveLength(30);
		const posts = list.items.filter((e) => e.kind === 'post');
		const atmo = list.items.filter((e) => e.kind === 'atmosphere');
		expect(posts).toHaveLength(23);
		expect(atmo).toHaveLength(7);
		expect(posts.map((e) => e.item.post.uri)).toEqual(
			Array.from({ length: 23 }, (_, i) => makePost(i).post.uri)
		);
		expect(atmo.map((e) => e.item.uri)).toEqual(
			Array.from({ length: 7 }, (_, i) => makeAtmo(i).uri)
		);
		// Spread out, not bunched: never two Atmosphere rows in a row.
		const kinds = list.items.map((e) => e.kind[0]).join('');
		expect(kinds).not.toContain('aa');
		// The first page is kept for a warm start, without the mix's cursor.
		expect(mocks.persist).toHaveBeenCalledTimes(1);
		const [savedKey, saved] = mocks.persist.mock.calls[0] as [string, { items: unknown[] }];
		expect(savedKey).toBe(`pager:${sourceKey({ type: 'feed', uri: FOR_YOU })}`);
		expect(saved.items).toHaveLength(30);
		expect(saved).not.toHaveProperty('cursor');

		// Page 2 continues cleanly without duplicates.
		await list.more();
		expect(list.items).toHaveLength(60);
		const keys = list.items.map(entryKey);
		expect(new Set(keys).size).toBe(60);
		expect(list.items.filter((e) => e.kind === 'atmosphere')).toHaveLength(15);
	});

	it('does not request Atmosphere items on other feeds', async () => {
		mocks.get.mockResolvedValue({
			feed: [makePost(0), makePost(1)],
			cursor: undefined
		});

		const list = feedPager({ type: 'feed', uri: DAYLIGHT_FOR_YOU });
		await list.more();

		expect(mocks.atmospherePages).not.toHaveBeenCalled();
		expect(list.items).toHaveLength(2);
		expect(list.items.every((e) => e.kind === 'post')).toBe(true);
	});

	it('fails open when atmospherePages returns empty or rejects', async () => {
		mocks.get.mockResolvedValue({
			feed: Array.from({ length: 10 }, (_, i) => makePost(i)),
			cursor: undefined
		});
		mocks.atmospherePages.mockReturnValue(async () => ({ items: [] }));

		const emptyList = feedPager({ type: 'feed', uri: FOR_YOU });
		await emptyList.more();
		expect(emptyList.error).toBeNull();
		expect(emptyList.items).toHaveLength(10);
		expect(emptyList.items.every((e) => e.kind === 'post')).toBe(true);

		dropPagers();
		mocks.atmospherePages.mockReturnValue(async () => {
			throw new Error('foryou unavailable');
		});

		const failingList = feedPager({ type: 'feed', uri: FOR_YOU });
		await failingList.more();
		expect(failingList.error).toBeNull();
		expect(failingList.items).toHaveLength(10);
		expect(failingList.items.every((e) => e.kind === 'post')).toBe(true);
	});

	it('surfaces primary feed errors even when companion succeeds with empty results', async () => {
		mocks.get.mockRejectedValue(new Error('AppView down'));
		mocks.atmospherePages.mockReturnValue(async () => ({ items: [] }));

		const list = feedPager({ type: 'feed', uri: FOR_YOU });
		await list.more();

		expect(list.items).toEqual([]);
		expect(list.error).toBe('AppView down');
	});
});

const FOR_YOU_SOURCE: FeedSource = { type: 'feed', uri: FOR_YOU };

/** Pages of 30 posts from the primary feed, with a cursor while there are more. */
const postPages = (pages = 3) =>
	mocks.get.mockImplementation(async (_nsid: string, params: { cursor?: string }) => {
		const offset = Number(params.cursor ?? 0);
		return {
			feed: Array.from({ length: 30 }, (_, i) => makePost(offset + i)),
			cursor: offset < (pages - 1) * 30 ? String(offset + 30) : undefined
		};
	});

/** Companion pages of 6 Atmosphere items, `start` on. */
const atmoPages = (start = 0) =>
	mocks.atmospherePages.mockReturnValue(async (cursor?: string) => {
		const offset = start + Number(cursor ?? 0);
		return {
			items: Array.from({ length: 6 }, (_, i) => makeAtmo(offset + i)),
			cursor: String(Number(cursor ?? 0) + 6)
		};
	});

const atmoCount = (items: { kind: string }[]) =>
	items.filter((e) => e.kind === 'atmosphere').length;

describe('a slow companion', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('does not hold up For You posts for more than the deadline', async () => {
		vi.useFakeTimers();
		postPages();
		let answer: ((page: { items: AtmosphereItem[]; cursor?: string }) => void) | undefined;
		const asked: (string | undefined)[] = [];
		mocks.atmospherePages.mockReturnValue((cursor?: string) => {
			asked.push(cursor);
			return new Promise((resolve) => (answer = resolve));
		});

		const list = feedPager(FOR_YOU_SOURCE);
		const first = list.more();
		await vi.advanceTimersByTimeAsync(2900);
		expect(list.loaded).toBe(false);
		await vi.advanceTimersByTimeAsync(200);
		await first;
		expect(list.error).toBeNull();
		expect(list.items).toHaveLength(30);
		expect(atmoCount(list.items)).toBe(0);
		expect(mocks.atmospherePages.mock.calls[0][1].aborted).toBe(false);

		// The late answer is kept for the same cursor and blended into the next page, which
		// does not wait again meanwhile.
		answer!({ items: [makeAtmo(0), makeAtmo(1)], cursor: '6' });
		const second = list.more();
		// Its next page is slow too, and the page goes on without it after the deadline.
		await vi.advanceTimersByTimeAsync(3000);
		await second;
		expect(asked).toEqual([undefined, '6']);
		expect(atmoCount(list.items)).toBe(2);
		expect(new Set(list.items.map(entryKey)).size).toBe(list.items.length);
	});

	it('gives the deadline once in all, for a cursor asked again', async () => {
		vi.useFakeTimers();
		const slow = vi.fn(() => new Promise<{ items: number[] }>(() => {}));
		const fetch = withDeadline(slow, 3000);
		const one = fetch('5');
		await vi.advanceTimersByTimeAsync(3000);
		expect(await one).toEqual({ items: [], cursor: '5', later: true });
		const again = fetch('5');
		await vi.advanceTimersByTimeAsync(0);
		expect(await again).toEqual({ items: [], cursor: '5', later: true });
		expect(slow).toHaveBeenCalledTimes(1);
	});
});

describe('For You errors after the first page', () => {
	it('show as the list error with a retry that goes on where it stopped', async () => {
		postPages(4);
		atmoPages();
		const list = feedPager(FOR_YOU_SOURCE);
		await list.more();
		await list.more();
		const before = list.items.length;

		const fine = mocks.get.getMockImplementation()!;
		mocks.get.mockRejectedValueOnce(new Error('AppView hiccup'));
		await list.more();
		expect(list.error).toBe('AppView hiccup');
		expect(list.done).toBe(false);
		expect(list.items).toHaveLength(before);

		mocks.get.mockImplementation(fine);
		await list.more();
		expect(list.error).toBeNull();
		const posts = list.items.flatMap((e) => (e.kind === 'post' ? [e.item.post.uri] : []));
		// Every post in order, none skipped or repeated.
		expect(posts).toEqual(posts.map((_, i) => makePost(i).post.uri));
		expect(new Set(list.items.map(entryKey)).size).toBe(list.items.length);
	});

	it('belong to the mix that asked: a refresh does not see the old one fail', async () => {
		postPages(4);
		atmoPages();
		const list = feedPager(FOR_YOU_SOURCE);
		await list.more();

		let fail: ((error: Error) => void) | undefined;
		const fine = mocks.get.getMockImplementation()!;
		mocks.get.mockImplementation((nsid: string, params: { cursor?: string }) =>
			params.cursor === '30' ? new Promise((_, reject) => (fail = reject)) : fine(nsid, params)
		);
		const stale = list.more();
		const fresh = list.refresh();
		await vi.waitFor(() => expect(fail).toBeDefined());
		fail!(new Error('old page failed'));
		await Promise.all([stale, fresh]);
		expect(list.error).toBeNull();
		expect(list.items).toHaveLength(30);

		mocks.get.mockImplementation(fine);
		await list.more();
		expect(list.error).toBeNull();
		expect(list.items).toHaveLength(60);
	});
});

describe('For You warm start', () => {
	const blendedKey = () => `pager:${sourceKey(FOR_YOU_SOURCE)}`;

	it('shows the kept blended page after a reload and reads on from a fresh mix', async () => {
		postPages();
		atmoPages();
		mocks.stored.set(blendedKey(), {
			at: Date.now(),
			data: {
				items: [
					{ kind: 'post', item: makePost(100) },
					{ kind: 'atmosphere', item: makeAtmo(100) },
					{ kind: 'atmosphere', item: makeAtmo(101) }
				]
			}
		});
		mocks.seen.add(makeAtmo(101).uri);

		const list = feedPager(FOR_YOU_SOURCE);
		// At once, before any request; the item seen on the last visit is left out.
		expect(list.loaded).toBe(true);
		expect(list.items.map(entryKey)).toEqual([makePost(100).post.uri, makeAtmo(100).uri]);
		expect(mocks.get).not.toHaveBeenCalled();

		await list.more();
		expect(list.items).toHaveLength(30);
		expect(list.items.map(entryKey)[0]).toBe(makePost(0).post.uri);
	});

	it('does not revalidate a discarded snapshot under a different account', async () => {
		mocks.stored.set(blendedKey(), {
			at: Date.now(),
			data: { items: [{ kind: 'post', item: makePost(1) }] }
		});
		expect(feedPager(FOR_YOU_SOURCE).loaded).toBe(true);
		dropPagers();
		mocks.session.did = 'did:plc:other';
		await Promise.resolve();
		expect(mocks.atmospherePages).not.toHaveBeenCalled();
		expect(mocks.get).not.toHaveBeenCalled();
	});

	it('never brings back the snapshot of the other For You variant', () => {
		const plainKey = `pager:feed:feed|${FOR_YOU}`;
		const stale = { at: Date.now(), data: { items: [{ kind: 'post', item: makePost(9) }] } };
		const others = { at: Date.now(), data: { items: [] } };
		mocks.stored.set(plainKey, stale);
		mocks.stored.set('pager:feed:following', others);
		mocks.stored.set(blendedKey(), stale);

		feedPager(FOR_YOU_SOURCE);
		expect(mocks.stored.has(plainKey)).toBe(false);
		expect(mocks.stored.has(blendedKey())).toBe(true);
		expect(mocks.stored.has('pager:feed:following')).toBe(true);

		// Turned off, the blended page goes and the plain list starts without a snapshot.
		const blended = blendedKey();
		mocks.settings.atmosphereInForYou = false;
		const plain = feedPager(FOR_YOU_SOURCE);
		expect(mocks.stored.has(blended)).toBe(false);
		expect(plain.loaded).toBe(false);
	});
});

describe('normalizeEntry and entryKey', () => {
	it('upgrades legacy persisted FeedItem objects without kind cleanly', () => {
		const legacy = makePost(1);
		const repost = makePost(2, 'did:plc:bob');

		expect(normalizeEntry(legacy)).toEqual({ kind: 'post', item: legacy });
		expect(entryKey(legacy)).toBe(rowKey(legacy));
		expect(entryKey(repost)).toBe(`${repost.post.uri}|did:plc:bob`);

		const wrapped = { kind: 'post' as const, item: legacy };
		expect(normalizeEntry(wrapped)).toBe(wrapped);

		const atmo = { kind: 'atmosphere' as const, item: makeAtmo(3) };
		expect(normalizeEntry(atmo)).toBe(atmo);
		expect(entryKey(atmo)).toBe(atmo.item.uri);
	});
});
