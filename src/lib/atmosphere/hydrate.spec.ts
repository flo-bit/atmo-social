import type { AppBskyActorDefs } from '@atcute/bluesky';
import type { ModerationOptions } from '@atcute/bluesky-moderation';
import type { LivestreamView } from '@atmo-dev/kit/streamplace-data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoadedPost } from '#lib/apps/blog/api.js';
import type { EventResponse } from '#lib/apps/events/api.js';
import type { GrainGallery } from '#lib/apps/grain/api.js';
import { parsePrefs } from '#lib/state/prefs.js';
import { cached, dropQueries } from '#lib/state/query.svelte.js';
import { clearShadows, patchProfile } from '#lib/state/shadow.svelte.js';

const {
	mockAuthorsOf,
	mockLoadPost,
	mockLoadAccount,
	mockGetRepo,
	mockGetEvent,
	mockLoadGallery,
	mockGetLiveStreamsCached,
	mockSession
} = vi.hoisted(() => ({
	mockAuthorsOf: vi.fn(),
	mockLoadPost: vi.fn(),
	mockLoadAccount: vi.fn(),
	mockGetRepo: vi.fn(),
	mockGetEvent: vi.fn(),
	mockLoadGallery: vi.fn(),
	mockGetLiveStreamsCached: vi.fn(),
	mockSession: {
		moderationContext: 'login' as string | null | undefined,
		did: 'did:plc:viewerviewerviewerviewer' as string | null,
		moderation: {} as ModerationOptions
	}
}));

vi.mock('#lib/apps/streamplace/api.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/apps/streamplace/api.js')>();
	return {
		...actual,
		authorsOf: mockAuthorsOf
	};
});
vi.mock('#lib/apps/blog/api.js', () => ({ loadPost: mockLoadPost, loadAccount: mockLoadAccount }));
vi.mock('@atmo-dev/kit/tangled-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('@atmo-dev/kit/tangled-data')>()),
	getRepo: mockGetRepo
}));
vi.mock('#lib/apps/events/api.js', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/apps/events/api.js')>()),
	getEvent: mockGetEvent
}));
vi.mock('#lib/apps/grain/api.js', () => ({ loadGallery: mockLoadGallery }));
vi.mock('@atmo-dev/kit/streamplace-data', () => ({
	getLiveStreamsCached: mockGetLiveStreamsCached
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session: mockSession }));

import { hydrateAtmosphereBatch, visibleAtmosphereItem } from './hydrate.js';

const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const VIEWER = 'did:plc:viewerviewerviewerviewer';
const ALICE = 'did:plc:alicealicealicealicealic';
const BOB = 'did:plc:bobbobbobbobbobbobbobbob';
const CAROL = 'did:plc:carolcarolcarolcarolcaro';

const modOptions = (raw: unknown[] = [], viewer: string | null = VIEWER): ModerationOptions => ({
	viewerDid: (viewer ?? undefined) as any,
	prefs: parsePrefs(raw as any).moderation
});

const adultWarnOptions = () =>
	modOptions([
		{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true },
		{
			$type: 'app.bsky.actor.defs#contentLabelPref',
			label: 'porn',
			visibility: 'warn',
			labelerDid: LABELER
		},
		{ $type: 'app.bsky.actor.defs#contentLabelPref', label: 'porn', visibility: 'warn' }
	]);

const mutedWordOptions = (word: string) =>
	modOptions([
		{
			$type: 'app.bsky.actor.defs#mutedWordsPref',
			items: [{ value: word, targets: ['content', 'tag'], actorTarget: 'all' }]
		}
	]);

const makeProfile = (
	did: string,
	extra: Partial<AppBskyActorDefs.ProfileViewDetailed> = {}
): AppBskyActorDefs.ProfileViewDetailed =>
	({
		$type: 'app.bsky.actor.defs#profileViewDetailed',
		did,
		handle: `${did.slice(8, 13)}.example`,
		labels: [],
		...extra
	}) as AppBskyActorDefs.ProfileViewDetailed;

const makeLabel = (did: string, val: string, src = LABELER) => ({
	src: src as `did:${string}:${string}`,
	uri: did as `${string}:${string}`,
	val,
	cts: '2026-01-01T00:00:00.000Z'
});

const makeLoadedPost = (
	did: string,
	rkey: string,
	overrides: Partial<LoadedPost['post']> = {},
	inline: LoadedPost['inline'] = 'readers'
): LoadedPost =>
	({
		account: { did, handle: `${did.slice(8, 13)}.example`, pds: 'https://pds.example' },
		post: {
			did,
			rkey,
			publication: 'pub1',
			title: `Post ${rkey}`,
			description: 'A good read',
			publishedAt: '2026-06-01T10:00:00.000Z',
			url: `https://blog.example/${rkey}`,
			publicationName: 'Notes',
			elsewhere: true,
			readable: true,
			labels: [],
			...overrides
		},
		publication: { rkey: 'pub1', name: 'Notes', url: 'https://blog.example' },
		inline,
		value: {},
		publicationValue: {}
	}) as LoadedPost;

const makeEvent = (
	did: string,
	rkey: string,
	valueOverrides: Record<string, unknown> = {}
): EventResponse => ({
	uri: `at://${did}/community.lexicon.calendar.event/${rkey}`,
	cid: 'cid-event',
	did,
	rkey,
	value: {
		name: `Event ${rkey}`,
		description: 'Come hang out',
		createdAt: '2026-06-01T08:00:00.000Z',
		startsAt: '2099-06-02T18:00:00.000Z',
		endsAt: '2099-06-02T21:00:00.000Z',
		...valueOverrides
	}
});

const makeGallery = (
	did: string,
	rkey: string,
	overrides: Partial<GrainGallery> = {}
): GrainGallery => ({
	uri: `at://${did}/social.grain.gallery/${rkey}`,
	url: `https://grain.social/profile/${did}/gallery/${rkey}`,
	title: `Gallery ${rkey}`,
	description: 'Nice shots',
	createdAt: '2026-06-01T09:00:00.000Z',
	warning: false,
	photos: [
		{
			thumb: `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/cid1@jpeg`,
			fullsize: `https://cdn.bsky.app/img/feed_fullsize/plain/${did}/cid1@jpeg`,
			alt: 'Photo'
		}
	],
	...overrides
});

const makeLiveStream = (did: string, rkey: string, title = 'Live coding'): LivestreamView => ({
	uri: `at://${did}/place.stream.livestream/${rkey}`,
	cid: 'cid-live',
	author: { did, handle: `${did.slice(8, 13)}.example` },
	record: {
		$type: 'place.stream.livestream',
		title,
		createdAt: '2026-06-01T11:00:00.000Z'
	},
	indexedAt: '2026-06-01T11:00:00.000Z'
});

describe('hydrateAtmosphereBatch', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		clearShadows();
		dropQueries();
		mockSession.did = VIEWER;
		mockSession.moderationContext = 'login';
		mockSession.moderation = modOptions();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		clearShadows();
		dropQueries();
	});

	it('filters malformed URIs, non-DIDs, disabled collections, and deduplicates URIs before authorsOf', async () => {
		mockAuthorsOf.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE)]]));
		mockLoadPost.mockResolvedValueOnce(makeLoadedPost(ALICE, 'doc1'));

		const items = await hydrateAtmosphereBatch(
			[
				{ record: 'not-an-at-uri' },
				{ record: 'at://alice.bsky.social/site.standard.document/doc1' },
				{ record: `at://${ALICE}/app.bsky.feed.post/post1` },
				{ record: `at://${ALICE}/social.grain.gallery/gal1` }, // disabled in kinds below
				{ record: `at://${ALICE}/site.standard.document/doc1`, feedContext: 'first' },
				{ record: `at://${ALICE}/site.standard.document/doc1`, feedContext: 'dup' }
			],
			{ kinds: ['blog'], moderation: modOptions() }
		);

		expect(mockAuthorsOf).toHaveBeenCalledWith([ALICE]);
		expect(mockLoadPost).toHaveBeenCalledTimes(1);
		expect(mockLoadGallery).not.toHaveBeenCalled();
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ kind: 'blog', rkey: 'doc1', feedContext: 'first' });
	});

	it('stops before detail reads if the picker changes during the author lookup', async () => {
		const controller = new AbortController();
		mockAuthorsOf.mockImplementationOnce(async () => {
			controller.abort();
			return new Map([[ALICE, makeProfile(ALICE)]]);
		});
		const items = await hydrateAtmosphereBatch(
			[
				{ record: `at://${ALICE}/site.standard.document/doc1` },
				{ record: `at://${ALICE}/place.stream.livestream/live1` }
			],
			{ kinds: ['blog', 'livestream'], signal: controller.signal }
		);
		expect(items).toEqual([]);
		expect(mockAuthorsOf).toHaveBeenCalledOnce();
		expect(mockLoadPost).not.toHaveBeenCalled();
		expect(mockGetLiveStreamsCached).not.toHaveBeenCalled();
	});

	it('fails closed when authorsOf fails and makes zero third-party requests', async () => {
		mockAuthorsOf.mockRejectedValueOnce(new Error('AppView down'));

		const items = await hydrateAtmosphereBatch(
			[
				{ record: `at://${ALICE}/site.standard.document/doc1` },
				{ record: `at://${BOB}/community.lexicon.calendar.event/ev1` },
				{ record: `at://${CAROL}/social.grain.gallery/gal1` }
			],
			{ kinds: ['blog', 'event', 'grain', 'livestream'], moderation: modOptions() }
		);

		expect(items).toEqual([]);
		expect(mockLoadPost).not.toHaveBeenCalled();
		expect(mockGetEvent).not.toHaveBeenCalled();
		expect(mockLoadGallery).not.toHaveBeenCalled();
		expect(mockGetLiveStreamsCached).not.toHaveBeenCalled();
	});

	it('drops missing, blocked, muted, shadow-muted, unlisted, and signed-out !no-unauthenticated authors BEFORE any loader runs', async () => {
		const MISSING = 'did:plc:missingmissingmissingmis';
		const BLOCKING = 'did:plc:blockingblockingblocking';
		const BLOCKED_BY = 'did:plc:blockedbyblockedbyblocke';
		const MUTED = 'did:plc:mutedmutedmutedmutedmute';
		const SHADOW_MUTED = 'did:plc:shadowmutedshadowmutedsh';
		const HIDDEN = 'did:plc:hiddenhiddenhiddenhidden';
		const UNLISTED = 'did:plc:unlistedunlistedunlisted';
		const NO_UNAUTH = 'did:plc:nounauthnonaunauthnonaun';

		patchProfile(SHADOW_MUTED, { muted: true });

		mockAuthorsOf.mockResolvedValueOnce(
			new Map([
				[
					BLOCKING,
					makeProfile(BLOCKING, { viewer: { blocking: 'at://x/app.bsky.graph.block/1' } })
				],
				[BLOCKED_BY, makeProfile(BLOCKED_BY, { viewer: { blockedBy: true } })],
				[MUTED, makeProfile(MUTED, { viewer: { muted: true } })],
				[SHADOW_MUTED, makeProfile(SHADOW_MUTED)],
				[HIDDEN, makeProfile(HIDDEN, { labels: [makeLabel(HIDDEN, '!hide')] })],
				[UNLISTED, makeProfile(UNLISTED, { labels: [makeLabel(UNLISTED, '!unlisted')] })],
				[
					NO_UNAUTH,
					makeProfile(NO_UNAUTH, {
						labels: [makeLabel(NO_UNAUTH, '!no-unauthenticated', NO_UNAUTH)]
					})
				]
			])
		);

		const entries = [
			MISSING,
			BLOCKING,
			BLOCKED_BY,
			MUTED,
			SHADOW_MUTED,
			HIDDEN,
			UNLISTED,
			NO_UNAUTH
		].map((did, i) => ({ record: `at://${did}/site.standard.document/d${i}` }));

		const items = await hydrateAtmosphereBatch(entries, {
			kinds: ['blog'],
			moderation: modOptions([], null)
		});

		expect(items).toEqual([]);
		expect(mockLoadPost).not.toHaveBeenCalled();
	});

	const reviewUri = (key: string) => `at://${ALICE}/social.popfeed.feed.review/${key}`;
	const repoUri = `at://${ALICE}/sh.tangled.repo/3repo`;
	const repo = {
		name: 'hello',
		owner: { did: ALICE },
		did: BOB,
		description: 'friendly',
		source: { kind: 'tangled', did: CAROL, owner: { did: CAROL }, name: 'parent' }
	};
	const declaration = {
		uri: repoUri,
		value: { $type: 'sh.tangled.repo', name: repo.name, repoDid: BOB }
	};
	const account = { did: ALICE, pds: 'https://test.host.bsky.network' };
	const hydrate = (...records: string[]) =>
		hydrateAtmosphereBatch(
			records.map((record) => ({ record })),
			{ kinds: ['repo', 'review'] }
		);

	it('hydrates only returned films, shows and repos, in order, preserving spoilers and hiding fork parents', async () => {
		mockAuthorsOf.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE)]]));
		mockLoadAccount.mockResolvedValueOnce(account);
		mockGetRepo.mockResolvedValueOnce(repo);
		const read = vi.fn(async (url: string) => {
			const target = new URL(url);
			if (target.origin === account.pds) return Response.json(declaration);
			const uri = target.searchParams.get('uri')!;
			const key = uri.split('/').at(-1);
			const value = {
				creativeWorkType: key,
				identifiers: { tmdbId: '4' },
				title: 'The Title',
				text: 'Ending',
				containsSpoilers: true
			};
			return Response.json({ uri, did: ALICE, value });
		});
		vi.stubGlobal('fetch', read);
		const items = await hydrate(
			reviewUri('movie'),
			repoUri,
			reviewUri('movie'),
			repoUri,
			reviewUri('book'),
			reviewUri('tv_show'),
			`at://${ALICE}/sh.tangled.string/3code`
		);
		expect(items.map((item) => item.kind)).toEqual(['review', 'repo', 'review']);
		expect(items[0]).toMatchObject({
			review: { author: { did: ALICE, handle: 'alice.example' }, containsSpoilers: true }
		});
		expect(items[1]).toMatchObject({ repo: { name: 'hello' } });
		expect(items[1]).not.toHaveProperty('repo.source.name');
		expect(read).toHaveBeenCalledTimes(4);
		expect(mockGetRepo).toHaveBeenCalledExactlyOnceWith(ALICE, 'hello', {
			fetch: expect.any(Function),
			signal: expect.any(AbortSignal)
		});
	});

	it('rechecks cached and restored cards against current words, label settings and account overrides', async () => {
		const allowed = modOptions([
			{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true },
			{
				$type: 'app.bsky.actor.defs#contentLabelPref',
				label: 'porn',
				visibility: 'ignore',
				labelerDid: LABELER
			},
			{ $type: 'app.bsky.actor.defs#contentLabelPref', label: 'porn', visibility: 'ignore' }
		]);
		mockSession.moderation = allowed;
		mockAuthorsOf.mockResolvedValueOnce(
			new Map([[ALICE, makeProfile(ALICE, { labels: [makeLabel(ALICE, 'porn')] })]])
		);
		mockLoadAccount.mockResolvedValueOnce(account);
		mockGetRepo.mockResolvedValueOnce({ ...repo, language: 'Rust', topics: ['compiler'] });
		const uri = reviewUri('cached');
		const read = vi.fn(async (url: string) =>
			url.toString().startsWith(account.pds)
				? Response.json(declaration)
				: Response.json({
						uri,
						did: ALICE,
						value: {
							creativeWorkType: 'tv_show',
							identifiers: { tmdbId: '3' },
							title: 'Sunrise',
							text: 'Fascinating'
						}
					})
		);
		vi.stubGlobal('fetch', read);
		const items = await hydrate(uri, repoUri);
		expect(items.map((item) => item.kind)).toEqual(['review', 'repo']);
		for (const snapshot of [items, structuredClone(items)]) {
			for (const [index, words] of [
				['sunrise', 'fascinating'],
				['hello', 'friendly', 'rust', 'compiler']
			].entries()) {
				const item = snapshot[index];
				for (const word of words) {
					const muted = mutedWordOptions(word);
					expect(
						visibleAtmosphereItem(item, {
							...allowed,
							prefs: { ...allowed.prefs, keywordFilters: muted.prefs.keywordFilters }
						})
					).toBeNull();
				}
				expect(visibleAtmosphereItem(item, adultWarnOptions())).toBeNull();
				expect(visibleAtmosphereItem(item, modOptions())).toBeNull();
				expect(visibleAtmosphereItem(item, allowed)).toBe(item);
				patchProfile(ALICE, { muted: true });
				expect(visibleAtmosphereItem(item, allowed)).toBeNull();
				clearShadows();
			}
		}
		expect(read).toHaveBeenCalledTimes(2);
		expect(mockAuthorsOf).toHaveBeenCalledTimes(1);
	});

	it('never restores a repo approval across failed preferences, a new login or subscriptions', async () => {
		mockAuthorsOf.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE)]]));
		mockLoadAccount.mockResolvedValueOnce(account);
		mockGetRepo.mockResolvedValueOnce(repo);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(declaration))
		);
		const [item] = structuredClone(await hydrate(repoUri));
		expect(visibleAtmosphereItem(item, modOptions())).toBe(item);
		for (const context of [undefined, null, 'new login', 'new labelers']) {
			mockSession.moderationContext = context;
			expect(visibleAtmosphereItem(item, modOptions())).toBeNull();
		}
		mockSession.moderationContext = null;
		expect(await hydrate(repoUri)).toEqual([]);
		expect(mockAuthorsOf).toHaveBeenCalledTimes(1);
	});

	it('abandons a repo lookup when subscriptions change during author moderation', async () => {
		mockAuthorsOf.mockImplementationOnce(async () => {
			mockSession.moderationContext = 'new labelers';
			return new Map([[ALICE, makeProfile(ALICE)]]);
		});
		expect(await hydrate(repoUri)).toEqual([]);
		expect(mockLoadAccount).not.toHaveBeenCalled();
	});

	it('drops a late recommendation if its text was muted while awaiting the record', async () => {
		mockAuthorsOf.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE)]]));
		mockLoadAccount.mockResolvedValueOnce(account);
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(declaration))
		);
		mockGetRepo.mockImplementationOnce(async () => {
			mockSession.moderation = mutedWordOptions('friendly');
			return repo;
		});
		expect(await hydrate(repoUri)).toEqual([]);
		expect(mockGetRepo).toHaveBeenCalledTimes(1);
	});

	it('rechecks article tags, event and gallery labels, stream titles and going friends without refetching', async () => {
		mockAuthorsOf.mockResolvedValueOnce(
			new Map([
				[ALICE, makeProfile(ALICE)],
				[BOB, makeProfile(BOB, { viewer: { following: 'at://did:plc:a/app.bsky.graph.follow/f' } })]
			])
		);
		mockLoadPost.mockResolvedValueOnce({
			...makeLoadedPost(ALICE, 'article'),
			value: { tags: ['specialtag'] }
		});
		mockGetEvent.mockResolvedValueOnce({
			...makeEvent(ALICE, 'event', { labels: { values: [{ val: 'porn' }] } }),
			rsvps: { going: [{ did: BOB }] }
		});
		mockLoadGallery.mockResolvedValueOnce(makeGallery(ALICE, 'gallery', { labels: ['porn'] }));
		mockGetLiveStreamsCached.mockResolvedValueOnce([makeLiveStream(ALICE, 'live')]);
		const cachedItems = await hydrateAtmosphereBatch(
			[
				{ record: `at://${ALICE}/site.standard.document/article` },
				{ record: `at://${ALICE}/community.lexicon.calendar.event/event` },
				{ record: `at://${ALICE}/social.grain.gallery/gallery` },
				{ record: `at://${ALICE}/place.stream.livestream/live` }
			],
			{ kinds: ['blog', 'event', 'grain', 'livestream'], moderation: adultWarnOptions() }
		);
		expect(cachedItems.map((item) => item.kind)).toEqual(['blog', 'event', 'grain', 'livestream']);
		const [article, event, gallery, stream] = structuredClone(cachedItems);
		expect(visibleAtmosphereItem(article, mutedWordOptions('specialtag'))).toBeNull();
		const nonFriends = modOptions([
			{
				$type: 'app.bsky.actor.defs#mutedWordsPref',
				items: [{ value: 'coding', targets: ['content'], actorTarget: 'exclude-following' }]
			}
		]);
		expect(visibleAtmosphereItem(stream, nonFriends)).toBeNull();
		patchProfile(ALICE, { following: `at://${VIEWER}/app.bsky.graph.follow/f` });
		expect(visibleAtmosphereItem(stream, nonFriends)).toBe(stream);
		expect(visibleAtmosphereItem(stream, mutedWordOptions('coding'))).toBeNull();
		for (const item of [event, gallery]) {
			expect(visibleAtmosphereItem(item, modOptions())).toBeNull();
			const allowed = modOptions([
				{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true },
				{ $type: 'app.bsky.actor.defs#contentLabelPref', label: 'porn', visibility: 'ignore' }
			]);
			const clear = visibleAtmosphereItem(item, allowed)!;
			expect(clear.covered).toBe(false);
			expect(visibleAtmosphereItem(clear, adultWarnOptions())).toMatchObject({
				covered: true,
				warning: 'Adult content'
			});
		}
		expect(event).toMatchObject({ goingFriends: [{ did: BOB }] });
		patchProfile(BOB, { muted: true });
		expect(visibleAtmosphereItem(event, adultWarnOptions())).toMatchObject({ goingFriends: [] });
	});

	it('never contacts watch or Tangled for muted accounts, malformed keys or unknown collections', async () => {
		mockAuthorsOf.mockResolvedValueOnce(
			new Map([[ALICE, makeProfile(ALICE, { viewer: { muted: true } })]])
		);
		const read = vi.fn();
		vi.stubGlobal('fetch', read);
		expect(
			await hydrate(
				repoUri,
				reviewUri('hidden'),
				reviewUri('..'),
				`at://${ALICE}/org.tangled.repo.declaration/x`
			)
		).toEqual([]);
		expect(mockAuthorsOf).toHaveBeenCalledWith([ALICE, ALICE]);
		expect(read).not.toHaveBeenCalled();
		expect(mockLoadAccount).not.toHaveBeenCalled();
	});

	it('skips unsafe servers, wrong records, mismatched manifests and failed reads', async () => {
		mockAuthorsOf.mockResolvedValue(new Map([[ALICE, makeProfile(ALICE)]]));
		mockLoadAccount
			.mockResolvedValueOnce({ ...account, pds: 'https://test.host.bsky.network.evil.example' })
			.mockResolvedValue(account);
		const read = vi
			.fn()
			.mockResolvedValueOnce(Response.json({ ...declaration, uri: 'wrong' }))
			.mockResolvedValueOnce(Response.json(declaration))
			.mockRejectedValue(new Error('offline'));
		vi.stubGlobal('fetch', read);
		expect(await hydrate(repoUri)).toEqual([]);
		expect(read).not.toHaveBeenCalled();
		expect(await hydrate(repoUri)).toEqual([]);
		expect(mockGetRepo).not.toHaveBeenCalled();
		mockGetRepo.mockResolvedValueOnce({ ...repo, did: CAROL });
		expect(await hydrate(repoUri)).toEqual([]);
		expect(await hydrate(repoUri, reviewUri('offline'))).toEqual([]);
	});

	it('applies muted words to recommendations and drops results after switching accounts', async () => {
		mockAuthorsOf.mockResolvedValue(new Map([[ALICE, makeProfile(ALICE)]]));
		mockLoadAccount.mockResolvedValue(account);
		mockGetRepo.mockResolvedValue(repo);
		mockSession.moderation = mutedWordOptions('friendly');
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) =>
				url.toString().startsWith(account.pds)
					? Response.json(declaration)
					: Response.json({
							uri: reviewUri('muted'),
							did: ALICE,
							value: {
								creativeWorkType: 'movie',
								identifiers: { tmdbId: '3' },
								title: 'Title',
								text: 'friendly'
							}
						})
			)
		);
		expect(await hydrate(repoUri, reviewUri('muted'))).toEqual([]);
		mockSession.moderation = modOptions();
		mockGetRepo.mockImplementationOnce(async () => {
			mockSession.did = BOB;
			return repo;
		});
		expect(await hydrate(repoUri)).toEqual([]);
	});

	it('hydrates blogs while skipping bridged handles, unlisted post labels, and muted words', async () => {
		const BRIDGED = 'did:plc:bridgedbridgedbridgedbri';
		mockAuthorsOf.mockResolvedValueOnce(
			new Map([
				[BRIDGED, makeProfile(BRIDGED, { handle: 'news.web.brid.gy' })],
				[ALICE, makeProfile(ALICE)],
				[BOB, makeProfile(BOB)],
				[CAROL, makeProfile(CAROL, { labels: [makeLabel(CAROL, 'porn')] })]
			])
		);

		mockLoadPost.mockImplementation(async (did: string, rkey: string) => {
			if (did === ALICE && rkey === 'unlisted-post')
				return makeLoadedPost(did, rkey, { labels: ['nudity'] });
			if (did === BOB && rkey === 'muted-word')
				return makeLoadedPost(did, rkey, { title: 'Contains secretword inside' });
			if (did === CAROL && rkey === 'covered-post')
				return makeLoadedPost(did, rkey, { title: 'Clean title' }, 'here');
			return null;
		});

		const options = modOptions([
			{ $type: 'app.bsky.actor.defs#adultContentPref', enabled: true },
			{
				$type: 'app.bsky.actor.defs#contentLabelPref',
				label: 'porn',
				visibility: 'warn',
				labelerDid: LABELER
			},
			{ $type: 'app.bsky.actor.defs#contentLabelPref', label: 'porn', visibility: 'warn' },
			{
				$type: 'app.bsky.actor.defs#mutedWordsPref',
				items: [{ value: 'secretword', targets: ['content', 'tag'], actorTarget: 'all' }]
			}
		]);

		const items = await hydrateAtmosphereBatch(
			[
				{ record: `at://${BRIDGED}/site.standard.document/b1` },
				{ record: `at://${ALICE}/site.standard.document/unlisted-post` },
				{ record: `at://${BOB}/site.standard.document/muted-word` },
				{ record: `at://${CAROL}/site.standard.document/covered-post` }
			],
			{ kinds: ['blog'], moderation: options }
		);

		// Bridged handle skipped before calling loadPost.
		expect(mockLoadPost).not.toHaveBeenCalledWith(BRIDGED, expect.anything(), expect.anything());
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			kind: 'blog',
			rkey: 'covered-post',
			inline: 'here',
			warning: 'Adult content',
			covered: true
		});
	});

	it('hydrates upcoming/ongoing events, filters past/cancelled/postponed/muted, and warms embed cache', async () => {
		const NOW = Date.parse('2026-06-01T12:00:00.000Z');
		mockAuthorsOf.mockResolvedValueOnce(
			new Map([[ALICE, makeProfile(ALICE, { handle: 'alice.test' })]])
		);

		const upcoming = makeEvent(ALICE, 'upcoming', {
			startsAt: '2026-06-02T18:00:00.000Z',
			endsAt: '2026-06-02T20:00:00.000Z'
		});
		const ongoing = makeEvent(ALICE, 'ongoing', {
			startsAt: '2026-06-01T11:00:00.000Z',
			endsAt: '2026-06-01T13:00:00.000Z'
		});

		mockGetEvent.mockImplementation(async (_did: string, rkey: string) => {
			switch (rkey) {
				case 'upcoming':
					return upcoming;
				case 'ongoing':
					return ongoing;
				case 'started-no-end':
					return makeEvent(ALICE, 'started-no-end', {
						startsAt: '2026-06-01T10:00:00.000Z',
						endsAt: undefined
					});
				case 'long-gone-no-end':
					return makeEvent(ALICE, 'long-gone-no-end', {
						startsAt: '2026-06-01T05:00:00.000Z',
						endsAt: undefined
					});
				case 'past':
					return makeEvent(ALICE, 'past', {
						startsAt: '2026-05-01T10:00:00.000Z',
						endsAt: '2026-05-01T12:00:00.000Z'
					});
				case 'cancelled':
					return makeEvent(ALICE, 'cancelled', {
						status: 'community.lexicon.calendar.event#cancelled'
					});
				case 'postponed':
					return makeEvent(ALICE, 'postponed', {
						status: 'community.lexicon.calendar.event#postponed'
					});
				case 'muted':
					return makeEvent(ALICE, 'muted', { description: 'Has forbiddenword here' });
				case 'adult-hidden':
					return makeEvent(ALICE, 'adult-hidden', {
						labels: { values: [{ val: 'porn' }] }
					});
				default:
					throw new Error('not found');
			}
		});

		const items = await hydrateAtmosphereBatch(
			[
				'upcoming',
				'ongoing',
				'started-no-end',
				'long-gone-no-end',
				'past',
				'cancelled',
				'postponed',
				'muted',
				'adult-hidden'
			].map((rkey) => ({ record: `at://${ALICE}/community.lexicon.calendar.event/${rkey}` })),
			{
				kinds: ['event'],
				moderation: mutedWordOptions('forbiddenword'),
				now: () => NOW
			}
		);

		// Without an end, an event that started two hours ago is still on; seven hours ago is over.
		expect(items.map((item) => item.rkey)).toEqual(['upcoming', 'ongoing', 'started-no-end']);
		expect(cached(`embed:event:alice.test/upcoming`)).toEqual(upcoming);
		expect(cached(`embed:event:${ALICE}/upcoming`)).toEqual(upcoming);
		expect(cached(`embed:event:alice.test/ongoing`)).toEqual(ongoing);
	});

	it('resolves followed friends going to an event and excludes muted/blocked/unfollowed/organizer/viewer', async () => {
		const DAVE = 'did:plc:davedavedavedavedavedave';
		const ERIN = 'did:plc:erinerinerinerinerinerin';
		const FRANK = 'did:plc:frankfrankfrankfrankfran';
		mockAuthorsOf
			.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE, { handle: 'alice.test' })]]))
			.mockResolvedValueOnce(
				new Map([
					[
						BOB,
						makeProfile(BOB, {
							viewer: { following: 'at://did:plc:x/app.bsky.graph.follow/1' as const }
						})
					],
					[
						CAROL,
						makeProfile(CAROL, {
							viewer: { following: 'at://did:plc:x/app.bsky.graph.follow/2' as const, muted: true }
						})
					],
					[
						DAVE,
						makeProfile(DAVE, {
							viewer: {
								following: 'at://did:plc:x/app.bsky.graph.follow/3' as const,
								blocking: 'at://did:plc:x/app.bsky.graph.block/b' as const
							}
						})
					],
					[ERIN, makeProfile(ERIN)],
					[
						FRANK,
						makeProfile(FRANK, {
							viewer: { following: 'at://did:plc:x/app.bsky.graph.follow/4' as const }
						})
					]
				])
			);

		const rsvp = (did: string) => ({ uri: `at://${did}/community.lexicon.calendar.rsvp/r`, did });
		const withFriends = {
			...makeEvent(ALICE, 'friends'),
			rsvps: {
				going: [ALICE, VIEWER, BOB, CAROL, DAVE, ERIN, FRANK].map(rsvp)
			}
		};
		const hosting = { ...makeEvent(ALICE, 'hosting'), rsvps: { going: [rsvp(ALICE)] } };
		mockGetEvent.mockImplementation(async (_did: string, rkey: string) =>
			rkey === 'friends' ? withFriends : hosting
		);

		const items = await hydrateAtmosphereBatch(
			['friends', 'hosting'].map((rkey) => ({
				record: `at://${ALICE}/community.lexicon.calendar.event/${rkey}`
			})),
			{ kinds: ['event'], moderation: modOptions() }
		);

		expect(items).toHaveLength(2);
		const friends = items.find((item) => item.rkey === 'friends');
		const host = items.find((item) => item.rkey === 'hosting');
		expect(friends?.kind === 'event' && friends.goingFriends?.map((p) => p.did)).toEqual([
			BOB,
			FRANK
		]);
		expect(host?.kind === 'event' && host.goingFriends).toBeUndefined();
		// Only the non-organizer, non-viewer going DIDs were looked up.
		expect(mockAuthorsOf).toHaveBeenLastCalledWith([BOB, CAROL, DAVE, ERIN, FRANK]);
	});

	it('keeps the event when going-friend lookup fails', async () => {
		mockAuthorsOf
			.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE)]]))
			.mockRejectedValueOnce(new Error('boom'));
		mockGetEvent.mockResolvedValue({
			...makeEvent(ALICE, 'e1'),
			rsvps: { 'community.lexicon.calendar.rsvp#going': [{ uri: 'x', did: BOB }] }
		});
		const items = await hydrateAtmosphereBatch(
			[{ record: `at://${ALICE}/community.lexicon.calendar.event/e1` }],
			{ kinds: ['event'], moderation: modOptions() }
		);
		expect(items).toHaveLength(1);
		expect(items[0].kind === 'event' && items[0].goingFriends).toBeUndefined();
	});

	it('hydrates grain galleries and applies self-label moderation and muted words', async () => {
		mockAuthorsOf.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE)]]));

		mockLoadGallery.mockImplementation(async (did: string, rkey: string) => {
			if (rkey === 'clean') return makeGallery(did, rkey);
			if (rkey === 'empty') return makeGallery(did, rkey, { photos: [] });
			if (rkey === 'adult') return makeGallery(did, rkey, { warning: true, labels: ['porn'] });
			if (rkey === 'generic-warn') return makeGallery(did, rkey, { warning: true });
			if (rkey === 'muted') return makeGallery(did, rkey, { place: 'Spoilerville' });
			return null;
		});

		const entries = ['clean', 'empty', 'adult', 'generic-warn', 'muted'].map((rkey) => ({
			record: `at://${ALICE}/social.grain.gallery/${rkey}`
		}));

		// With adult content off, `adult` is dropped; `generic-warn` is covered; `muted` is dropped.
		const offItems = await hydrateAtmosphereBatch(entries, {
			kinds: ['grain'],
			moderation: mutedWordOptions('spoilerville')
		});
		expect(offItems.map((i) => ({ rkey: i.rkey, covered: i.covered, warning: i.warning }))).toEqual(
			[
				{ rkey: 'clean', covered: false, warning: undefined },
				{ rkey: 'generic-warn', covered: true, warning: 'Content warning' }
			]
		);

		// With adult content on + warn, `adult` is kept as covered with warning.
		mockAuthorsOf.mockResolvedValueOnce(new Map([[ALICE, makeProfile(ALICE)]]));
		const onItems = await hydrateAtmosphereBatch(
			[{ record: `at://${ALICE}/social.grain.gallery/adult` }],
			{ kinds: ['grain'], moderation: adultWarnOptions() }
		);
		expect(onItems).toHaveLength(1);
		expect(onItems[0]).toMatchObject({
			kind: 'grain',
			rkey: 'adult',
			warning: 'Adult content',
			covered: true
		});
	});

	it('keeps only live streams, fetches live list once, deduplicates streamers, and checks muted words', async () => {
		mockAuthorsOf.mockResolvedValueOnce(
			new Map([
				[ALICE, makeProfile(ALICE)],
				[BOB, makeProfile(BOB)],
				[CAROL, makeProfile(CAROL)]
			])
		);
		mockGetLiveStreamsCached.mockResolvedValueOnce([
			makeLiveStream(ALICE, 'current-live', 'Building ATProto'),
			makeLiveStream(CAROL, 'carol-live', 'Contains bannedterm stream')
		]);

		const items = await hydrateAtmosphereBatch(
			[
				{ record: `at://${ALICE}/place.stream.livestream/old-session-1`, feedContext: 'fc1' },
				{ record: `at://${ALICE}/place.stream.livestream/old-session-2`, feedContext: 'fc2' },
				{ record: `at://${BOB}/place.stream.livestream/offline-session` },
				{ record: `at://${CAROL}/place.stream.livestream/carol-session` }
			],
			{
				kinds: ['livestream'],
				moderation: mutedWordOptions('bannedterm')
			}
		);

		expect(mockGetLiveStreamsCached).toHaveBeenCalledTimes(1);
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({
			kind: 'livestream',
			uri: `at://${ALICE}/place.stream.livestream/current-live`,
			rkey: 'current-live',
			feedContext: 'fc1',
			covered: false
		});
	});

	it('times out slow individual hydrations without stalling the rest of the batch', async () => {
		mockAuthorsOf.mockResolvedValueOnce(
			new Map([
				[ALICE, makeProfile(ALICE)],
				[BOB, makeProfile(BOB)]
			])
		);

		mockLoadPost.mockImplementation((did: string, rkey: string) => {
			if (did === ALICE) return new Promise(() => {}); // hangs forever
			return Promise.resolve(makeLoadedPost(did, rkey));
		});

		const items = await hydrateAtmosphereBatch(
			[
				{ record: `at://${ALICE}/site.standard.document/slow` },
				{ record: `at://${BOB}/site.standard.document/fast` }
			],
			{ kinds: ['blog'], moderation: modOptions(), itemTimeout: 30 }
		);

		expect(items).toHaveLength(1);
		expect(items[0].rkey).toBe('fast');
	});
});
