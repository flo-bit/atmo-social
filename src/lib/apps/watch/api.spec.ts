import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	BATCH,
	MAX_FOLLOWS,
	Merged,
	activity,
	batches,
	favourites,
	followedDids,
	friendReviews,
	mediaOf,
	reviewPage,
	watchedPage,
	watchlistPage,
	writtenReviews,
	xrpc,
	type IndexedReview,
	type Page
} from './api.js';

const did = (n: number | string) => `did:plc:${String(n).padStart(24, 'a')}`;
const alice = did('alice');

/** What the index was asked, by method, with its parameters. */
let asked: { method: string; params: URLSearchParams }[] = [];
let answer: (method: string, params: URLSearchParams) => unknown;

beforeEach(() => {
	asked = [];
	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: string) => {
			const url = new URL(input);
			expect(url.origin).toBe('https://atmo.watch');
			const method = url.pathname.replace('/xrpc/', '');
			asked.push({ method, params: url.searchParams });
			const body = answer(method, url.searchParams);
			return body instanceof Response ? body : Response.json(body);
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

const row = (tmdbId: number, more: Record<string, unknown> = {}) => ({
	creativeWorkType: 'movie',
	tmdbId,
	title: `Film ${tmdbId}`,
	releaseDate: '1999-05-01T00:00:00.000Z',
	...more
});

const review = (
	author: string,
	rkey: string,
	at: string,
	more: Record<string, unknown> = {}
): IndexedReview =>
	({
		uri: `at://${author}/social.popfeed.feed.review/${rkey}`,
		did: author,
		time_us: Date.parse(at) * 1000,
		value: {
			$type: 'social.popfeed.feed.review',
			creativeWorkType: 'movie',
			identifiers: { tmdbId: '13' },
			title: `Review ${rkey}`,
			text: `Text of ${rkey}`,
			rating: 8,
			createdAt: at,
			...more
		}
	}) as IndexedReview;

describe('films and shows only', () => {
	it('keeps films and shows and leaves out music, books, games, seasons and episodes', () => {
		expect(mediaOf(alice, row(1))?.title).toBe('Film 1');
		expect(mediaOf(alice, row(2, { creativeWorkType: 'tv_show' }))?.creativeWorkType).toBe(
			'tv_show'
		);
		for (const creativeWorkType of ['book', 'album', 'ep', 'video_game', 'tv_season', 'tv_episode'])
			expect(mediaOf(alice, row(3, { creativeWorkType }))).toBeUndefined();
	});

	it('leaves out a title without a TMDB id, or with neither a name nor a picture', () => {
		expect(mediaOf(alice, row(0))).toBeUndefined();
		expect(mediaOf(alice, row(-4))).toBeUndefined();
		expect(mediaOf(alice, row(5, { title: '  ' }))).toBeUndefined();
		// A picture is enough: the placeholder is not needed.
		expect(mediaOf(alice, row(6, { title: '', posterCid: 'bafkreiposter' }))?.poster).toEqual({
			source: 'remote',
			url: `https://cdn.bsky.app/img/feed_thumbnail/plain/${alice}/bafkreiposter@webp`
		});
	});

	it('takes the year from the release date', () => {
		expect(mediaOf(alice, row(7))?.year).toBe('1999');
	});
});

describe('an account on its profile', () => {
	it('reads what it watched, latest first, with its stars, and goes on with the cursor', async () => {
		answer = () => ({
			items: [row(1, { rating: 8 }), row(2, { creativeWorkType: 'book' }), row(3)],
			cursor: '60'
		});
		const page = await watchedPage(alice);
		expect(asked[0].method).toBe('watch.atmo.review.getProfileFilms');
		expect(Object.fromEntries(asked[0].params)).toEqual({
			actor: alice,
			sort: 'date',
			limit: '60'
		});
		expect(page.items.map((item) => [item.tmdbId, item.rating])).toEqual([
			[1, 8],
			[3, undefined]
		]);
		expect(page.cursor).toBe('60');

		answer = () => ({ items: [row(4)], cursor: '60' });
		// A cursor that comes back unchanged ends the list.
		expect((await watchedPage(alice, '60')).cursor).toBeUndefined();
		expect(asked[1].params.get('cursor')).toBe('60');
	});

	it('reads its watchlist', async () => {
		answer = () => ({ items: [row(1), row(2, { creativeWorkType: 'album' })] });
		const page = await watchlistPage(alice);
		expect(asked[0].method).toBe('watch.atmo.listItem.getProfileWatchlist');
		expect(asked[0].params.get('actor')).toBe(alice);
		expect(page).toEqual({ items: [expect.objectContaining({ tmdbId: 1 })], cursor: undefined });
	});

	it('reads its written reviews, newest first', async () => {
		answer = () => ({
			records: [review(alice, 'a', '2026-12-02T00:00:00Z')],
			cursor: 'next'
		});
		const page = await reviewPage(undefined, { actor: alice });
		expect(asked[0].method).toBe('watch.atmo.review.listWrittenRecords');
		expect(Object.fromEntries(asked[0].params)).toEqual({
			actor: alice,
			order: 'desc',
			limit: '30'
		});
		expect(page.items.map((item) => item.review.media.title)).toEqual(['Review a']);
		expect(page.cursor).toBe('next');
	});
});

describe('written reviews', () => {
	it('leaves out other kinds of work, reviews without text and reviews that label themselves', () => {
		const found = writtenReviews([
			review(alice, 'film', '2026-12-03T00:00:00Z'),
			review(alice, 'show', '2026-12-02T00:00:00Z', { creativeWorkType: 'tv_show' }),
			review(alice, 'book', '2026-12-01T00:00:00Z', {
				creativeWorkType: 'book',
				identifiers: { isbn13: '9781504645720' }
			}),
			review(alice, 'stars', '2026-11-30T00:00:00Z', { text: '   ' }),
			review(alice, 'labelled', '2026-11-29T00:00:00Z', {
				labels: { $type: 'com.atproto.label.defs#selfLabels', values: [{ val: 'porn' }] }
			})
		]);
		expect(found.map((item) => item.review.uri.split('/').at(-1))).toEqual(['film', 'show']);
		expect(found[0].at).toBe(Date.parse('2026-12-03T00:00:00Z'));
	});
});

describe('favourites', () => {
	const item = (rkey: string, tmdbId: number, more: Record<string, unknown> = {}) => ({
		uri: `at://${alice}/social.popfeed.feed.listItem/${rkey}`,
		did: alice,
		value: {
			creativeWorkType: 'movie',
			identifiers: { tmdbId: String(tmdbId) },
			title: `Fav ${tmdbId}`,
			addedAt: '2026-01-01T00:00:00Z',
			...more
		}
	});
	const list = (items: ReturnType<typeof item>[], order: string[], count = items.length) => ({
		uri: `at://${alice}/social.popfeed.feed.list/favs`,
		value: { listType: 'favorites', name: 'Favorites', itemOrder: order },
		items,
		itemsCount: count
	});

	it('are the first four of the favourites list, in its own order', async () => {
		const items = [1, 2, 3, 4, 5].map((n) => item(`i${n}`, n));
		answer = () => ({
			records: [
				list(
					items,
					['i5', 'i3', 'i1', 'i2', 'i4'].map((rkey) => item(rkey, 0).uri)
				)
			]
		});
		const found = await favourites(alice);
		expect(asked[0].method).toBe('watch.atmo.list.listRecords');
		expect(asked[0].params.get('listType')).toBe('favorites');
		expect(found.map((media) => media.tmdbId)).toEqual([5, 3, 1, 2]);
	});

	it('reads every item of a list the index cut short', async () => {
		const all = [1, 2, 3, 4, 5, 6].map((n) => item(`i${n}`, n));
		answer = (method) =>
			method === 'watch.atmo.list.listRecords'
				? { records: [list(all.slice(0, 2), [all[5].uri, all[4].uri], 6)] }
				: { records: all };
		const found = await favourites(alice);
		expect(asked[1].method).toBe('watch.atmo.listItem.listRecords');
		expect(asked[1].params.get('listUri')).toBe(`at://${alice}/social.popfeed.feed.list/favs`);
		expect(found.map((media) => media.tmdbId)).toEqual([6, 5, 1, 2]);
	});

	it('leaves out books on the list, and are none without a list', async () => {
		answer = () => ({
			records: [list([item('a', 1, { creativeWorkType: 'book' }), item('b', 2)], [])]
		});
		expect((await favourites(alice)).map((media) => media.tmdbId)).toEqual([2]);
		answer = () => ({ records: [] });
		expect(await favourites(alice)).toEqual([]);
	});
});

describe('batches of people', () => {
	it('splits a list into batches of 200', () => {
		const dids = Array.from({ length: 450 }, (_, n) => did(n));
		expect(BATCH).toBe(200);
		expect(batches(dids).map((batch) => batch.length)).toEqual([200, 200, 50]);
		expect(batches(dids).flat()).toEqual(dids);
		expect(batches([])).toEqual([]);
	});
});

describe("friends' activity", () => {
	it('asks in batches of at most 200 people and merges the answers newest first', async () => {
		const dids = Array.from({ length: 450 }, (_, n) => did(n));
		answer = (_method, params) => {
			const actors = params.get('actors')!.split(',');
			const first = actors[0];
			// Every batch has something; the second has the newest.
			const day = first === dids[200] ? '10' : first === dids[0] ? '08' : '09';
			return {
				items: [
					{
						...row(Number(day), { creativeWorkType: 'movie' }),
						uri: `at://${first}/social.popfeed.feed.review/${day}`,
						did: first,
						kind: 'review',
						watchedAt: `2026-12-${day}T12:00:00Z`,
						isRevisit: false,
						hasText: true
					},
					{
						...row(Number(day) + 100, { creativeWorkType: 'book' }),
						uri: `at://${first}/social.popfeed.feed.review/book${day}`,
						did: first,
						kind: 'review',
						watchedAt: `2026-12-${day}T13:00:00Z`,
						isRevisit: false,
						hasText: false
					}
				],
				profiles: []
			};
		};
		const found = await activity(dids, 12);
		expect(asked.map((call) => call.method)).toEqual(
			Array(3).fill('watch.atmo.review.listActivity')
		);
		const sent = asked.map((call) => call.params.get('actors')!.split(','));
		expect(sent.map((actors) => actors.length)).toEqual([200, 200, 50]);
		expect(sent.flat()).toEqual(dids);
		expect(asked.every((call) => call.params.get('limit') === '12')).toBe(true);
		// Books are left out; the rest is newest first.
		expect(found.map((entry) => entry.media.tmdbId)).toEqual([10, 9, 8]);
		expect(found[0]).toMatchObject({ did: dids[200], kind: 'review', hasText: true });
	});

	it('keeps only the newest, as many as asked for, once each', async () => {
		const dids = Array.from({ length: 201 }, (_, n) => did(n));
		answer = (_method, params) => ({
			items: params
				.get('actors')!
				.split(',')
				.slice(0, 3)
				.map((actor, n) => ({
					...row(n + 1),
					uri: 'at://same/one',
					did: actor,
					kind: 'watched',
					watchedAt: `2026-12-0${n + 1}T00:00:00Z`,
					isRevisit: false,
					hasText: false
				})),
			profiles: []
		});
		const found = await activity(dids, 2);
		expect(found).toHaveLength(1);
		expect(found[0].uri).toBe('at://same/one');
	});

	it('asks nothing for nobody', async () => {
		expect(await activity([], 12)).toEqual([]);
		expect(asked).toEqual([]);
	});
});

describe("friends' reviews", () => {
	it('asks each batch with its own cursor and hands out reviews newest first across them', async () => {
		const dids = Array.from({ length: 250 }, (_, n) => did(n));
		// The first batch reviewed on the even days, the second on the odd ones; two a page.
		const days = (first: string) => (first === dids[0] ? [20, 18, 16, 14] : [19, 17, 15, 13]);
		answer = (method, params) => {
			expect(method).toBe('watch.atmo.review.listWrittenByActors');
			const first = params.get('actors')!.split(',')[0];
			const from = Number(params.get('cursor') ?? 0);
			const records = days(first)
				.slice(from, from + 2)
				.map((day) => review(first, `d${day}`, `2026-11-${day}T00:00:00Z`));
			return { records, cursor: from + 2 < 4 ? String(from + 2) : undefined };
		};
		const merged = friendReviews(dids);
		const day = (items: { review: { uri: string } }[]) =>
			items.map((item) => Number(item.review.uri.split('/d').at(-1)));
		expect(day(await merged.next(5))).toEqual([20, 19, 18, 17, 16]);
		expect(merged.done).toBe(false);
		expect(day(await merged.next(5))).toEqual([15, 14, 13]);
		expect(merged.done).toBe(true);
		const firstAsks = asked.filter((call) => call.params.get('actors')!.startsWith(dids[0]));
		expect(firstAsks.map((call) => call.params.get('cursor'))).toEqual([null, '2']);
		expect(asked.every((call) => call.params.get('actors')!.split(',').length <= 200)).toBe(true);
		expect(asked.every((call) => call.params.get('order') === 'desc')).toBe(true);
	});

	it('asks a batch again when a page held nothing to show, before handing anything out', async () => {
		const pages: Record<string, Page<number>> = {
			a0: { items: [5], cursor: 'a1' },
			a1: { items: [1] },
			// Only books on its first page.
			b0: { items: [], cursor: 'b1' },
			b1: { items: [9, 2] }
		};
		const merged = new Merged(
			['a', 'b'].map((lane) => async (cursor?: string) => pages[`${lane}${cursor?.at(-1) ?? 0}`]),
			(item) => item
		);
		expect(await merged.next(10)).toEqual([9, 5, 2, 1]);
		expect(merged.done).toBe(true);
	});

	it('loses nothing when a request fails: the next try hands out the same reviews', async () => {
		let fail = false;
		const lane = (items: number[]) => async (cursor?: string) => {
			if (fail && cursor) throw new Error('down');
			return cursor ? { items: items.slice(2) } : { items: items.slice(0, 2), cursor: '2' };
		};
		const merged = new Merged([lane([8, 6, 4, 2]), lane([7, 5, 3, 1])], (item) => item);
		fail = true;
		await expect(merged.next(6)).rejects.toThrow('down');
		fail = false;
		expect(await merged.next(6)).toEqual([8, 7, 6, 5, 4, 3]);
	});
});

describe('follows', () => {
	it('are the followed accounts, once each, newest first, without the reader or broken DIDs', () => {
		const records = [did(3), did(1), did(3), alice, 'not-a-did', 42, did(2)].map((subject) => ({
			value: { subject }
		}));
		expect(followedDids(records, alice)).toEqual([did(3), did(1), did(2)]);
	});

	it('stop at as many as the index takes', () => {
		const records = Array.from({ length: MAX_FOLLOWS + 10 }, (_, n) => ({
			value: { subject: did(n) }
		}));
		expect(followedDids(records, alice)).toHaveLength(MAX_FOLLOWS);
	});
});

describe('the index', () => {
	it('passes its message on for a bad request, and says only that it is unavailable otherwise', async () => {
		answer = () =>
			Response.json({ error: 'InvalidRequest', message: 'At most 2500 actors' }, { status: 400 });
		await expect(xrpc('watch.atmo.review.listActivity')).rejects.toMatchObject({
			message: 'At most 2500 actors',
			status: 400
		});
		answer = () => new Response('<html>502</html>', { status: 502 });
		await expect(xrpc('watch.atmo.review.listActivity')).rejects.toMatchObject({
			message: 'atmo.watch is unavailable',
			status: 502
		});
		answer = () =>
			Response.json({ error: 'InternalError', message: 'SQLITE_BUSY' }, { status: 500 });
		await expect(xrpc('watch.atmo.review.listActivity')).rejects.toThrow(
			'atmo.watch is unavailable'
		);
	});

	it('sends lists of people comma-separated and leaves out what is not given', async () => {
		answer = () => ({ items: [] });
		await xrpc('watch.atmo.review.listActivity', {
			actors: [did(1), did(2)],
			limit: 3,
			cursor: undefined
		});
		expect(Object.fromEntries(asked[0].params)).toEqual({
			actors: `${did(1)},${did(2)}`,
			limit: '3'
		});
	});
});
