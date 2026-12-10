import { beforeEach, describe, expect, it, vi } from 'vitest';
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
	enabledKinds: ['blog', 'event', 'grain', 'livestream'] as AtmosphereKind[],
	atmospherePages: vi.fn(),
	persist: vi.fn(),
	persisted: vi.fn(() => undefined)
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
	errorMessage: (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
}));
vi.mock('./state/ui.svelte.js', () => ({ settings: mocks.settings }));
vi.mock('./state/session.svelte.js', () => ({ session: mocks.session }));
vi.mock('./state/local-feeds.svelte.js', () => ({ localFeeds: { items: [] } }));
vi.mock('./state/library.svelte.js', () => ({ libraryPage: vi.fn() }));
vi.mock('./state/persist.js', () => ({ persist: mocks.persist, persisted: mocks.persisted }));
vi.mock('./atmosphere/index.js', () => ({
	FOR_YOU_FEED_URI: FOR_YOU,
	enabledAtmosphereKinds: (kinds?: readonly AtmosphereKind[]) =>
		kinds ? kinds.filter((k) => mocks.enabledKinds.includes(k)) : [...mocks.enabledKinds],
	atmosphereSourceKey: (source: AtmosphereSource) =>
		`atmo:${source.provider}:${mocks.session.did ?? 'anon'}:${(source.kinds
			? source.kinds.filter((k) => mocks.enabledKinds.includes(k))
			: mocks.enabledKinds
		).join(',')}`,
	atmospherePages: mocks.atmospherePages
}));

const { dropPagers } = await import('./state/pager.svelte.js');
const { companionSourcesFor, entryKey, feedPager, normalizeEntry, rowKey, sourceKey } =
	await import('./feeds.js');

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
	mocks.persist.mockReset();
	mocks.persisted.mockReset();
	mocks.persisted.mockReturnValue(undefined);
	mocks.settings.atmosphereInForYou = true;
	mocks.settings.appsOff = [];
	mocks.session.signedIn = true;
	mocks.session.did = 'did:plc:alice';
	mocks.enabledKinds = ['blog', 'event', 'grain', 'livestream'];
});

describe('companionSourcesFor and sourceKey', () => {
	it('attaches the foryou companion only on the main For You feed when signed in and enabled', () => {
		const forYou: FeedSource = { type: 'feed', uri: FOR_YOU };
		expect(companionSourcesFor(forYou)).toEqual([{ source: { provider: 'foryou' }, weight: 1 }]);
		expect(sourceKey(forYou)).toContain('atmo:foryou:did:plc:alice:blog,event,grain,livestream:1');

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

describe('feedPager companion blending', () => {
	it('blends ~1 Atmosphere item per 5 posts (1 in 6) on For You across pages', async () => {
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
		expect(posts).toHaveLength(25);
		expect(atmo).toHaveLength(5);
		expect(posts.map((e) => e.item.post.uri)).toEqual(
			Array.from({ length: 25 }, (_, i) => makePost(i).post.uri)
		);
		expect(atmo.map((e) => e.item.uri)).toEqual(
			Array.from({ length: 5 }, (_, i) => makeAtmo(i).uri)
		);
		// Blended feeds do not persist synthetic Blender cursors.
		expect(mocks.persist).not.toHaveBeenCalled();

		// Page 2 continues cleanly without duplicates.
		await list.more();
		expect(list.items).toHaveLength(60);
		const keys = list.items.map(entryKey);
		expect(new Set(keys).size).toBe(60);
		expect(list.items.filter((e) => e.kind === 'atmosphere')).toHaveLength(10);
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
