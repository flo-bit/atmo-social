import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';

const session = vi.hoisted(() => ({
	did: 'did:plc:readerreaderreaderreader' as string | null,
	moderation: undefined as unknown
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
const authors = vi.hoisted(() => ({ loadAuthor: vi.fn(), current: (profile: unknown) => profile }));
vi.mock('../blog/author.js', () => authors);
vi.mock('#lib/api.js', async (original) => ({
	...(await original<typeof import('#lib/api.js')>()),
	resolveDid: async (actor: string) =>
		actor.startsWith('did:') ? actor : did(actor.replace(/\.test$/, ''))
}));

const { MISSING_FOR, loadReview } = await import('./embed.js');

const did = (name: string) => `did:plc:${name.padEnd(24, 'x')}`;
const profile = (name: string, extra: Record<string, unknown> = {}) => ({
	did: did(name),
	handle: `${name}.test`,
	displayName: name,
	labels: [],
	viewer: {},
	...extra
});
const record = (name: string, rkey: string, more: Record<string, unknown> = {}) => ({
	uri: `at://${did(name)}/social.popfeed.feed.review/${rkey}`,
	did: did(name),
	value: {
		$type: 'social.popfeed.feed.review',
		creativeWorkType: 'movie',
		identifiers: { tmdbId: '13' },
		title: 'Forrest Gump',
		text: 'Run.',
		rating: 9,
		createdAt: '2026-12-01T00:00:00Z',
		...more
	},
	likesCount: 2
});

let hosts: string[] = [];
let index: Record<string, unknown> = {};
beforeEach(() => {
	session.moderation = { viewerDid: session.did, prefs: parsePrefs([]).moderation };
	hosts = [];
	index = {};
	authors.loadAuthor.mockReset();
	authors.loadAuthor.mockImplementation(async (actor: string) =>
		actor === did('gone') ? null : profile(actor.slice(8).replace(/x+$/, ''))
	);
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string) => {
			const url = new URL(input);
			hosts.push(url.hostname);
			const found = index[url.searchParams.get('uri') ?? ''];
			return found
				? Response.json(found)
				: Response.json({ error: 'Record not found' }, { status: 404 });
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

describe('a review linked in a post', () => {
	it('comes from atmo.watch’s index, named as the app view names its author', async () => {
		const found = record('ann', 'r1');
		index[found.uri] = found;
		const review = await loadReview({ actor: 'ann.test', rkey: 'r1' });
		expect(review).toMatchObject({
			uri: found.uri,
			media: { title: 'Forrest Gump', tmdbId: 13 },
			rating: 9,
			likeCount: 2,
			author: { did: did('ann'), handle: 'ann.test', displayName: 'ann' }
		});
		expect(hosts).toEqual(['atmo.watch']);
		// It gives up after a while, and the link stays a link.
		expect(vi.mocked(fetch).mock.calls[0][1]).toEqual({ signal: expect.any(AbortSignal) });
	});

	it('is not asked for when its author is blocked, muted or gone: the link stays a link', async () => {
		authors.loadAuthor.mockImplementation(async (actor: string) =>
			actor === did('blocked')
				? profile('blocked', { viewer: { blocking: 'at://x/app.bsky.graph.block/1' } })
				: actor === did('muted')
					? profile('muted', { viewer: { muted: true } })
					: null
		);
		for (const name of ['blocked', 'muted', 'gone'])
			expect(await loadReview({ actor: did(name), rkey: 'r1' })).toBeNull();
		expect(hosts).toEqual([]);
	});

	it('is nothing to show when the index has none, or it is a book, or names no title', async () => {
		expect(await loadReview({ actor: did('bob'), rkey: 'missing' })).toBeNull();
		const book = record('bob', 'book', {
			creativeWorkType: 'book',
			identifiers: { isbn13: '9781504645720' }
		});
		const untitled = record('bob', 'untitled', { title: '' });
		const labelled = record('bob', 'labelled', { labels: { values: [{ val: 'porn' }] } });
		for (const found of [book, untitled, labelled]) index[found.uri] = found;
		for (const rkey of ['book', 'untitled', 'labelled'])
			expect(await loadReview({ actor: did('bob'), rkey })).toBeNull();
		// Only the index was asked, never the author's own server.
		expect(new Set(hosts)).toEqual(new Set(['atmo.watch']));
	});

	it('throws when the index cannot be read, so the link stays a link and is tried again later', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('', { status: 503 }))
		);
		await expect(loadReview({ actor: did('cat'), rkey: 'r1' })).rejects.toThrow(
			'atmo.watch is unavailable'
		);
		const found = record('cat', 'r1');
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json(found))
		);
		expect(await loadReview({ actor: did('cat'), rkey: 'r1' })).toMatchObject({ uri: found.uri });
	});

	it('is asked for again a minute after the index did not have it, as it may be indexed meanwhile', async () => {
		vi.useFakeTimers();
		try {
			const ref = { actor: did('dan'), rkey: 'new' };
			expect(await loadReview(ref)).toBeNull();
			const found = record('dan', 'new');
			index[found.uri] = found;
			expect(await loadReview(ref)).toBeNull();
			await vi.advanceTimersByTimeAsync(MISSING_FOR);
			expect(await loadReview(ref)).toMatchObject({ uri: found.uri });
		} finally {
			vi.useRealTimers();
		}
	});
});
