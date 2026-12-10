import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	BATCH,
	MAX_FOLLOWS,
	Merged,
	ROUNDS,
	activity,
	batches,
	favourites,
	followedDids,
	friendReviews,
	mediaOf,
	reviewLists,
	watchedPage,
	watchlistPage,
	writtenReviews,
	xrpc,
	type IndexedReview,
	type LanePage,
	type Timed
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
const rkeys = (items: Timed[]) => items.map((item) => item.review.uri.split('/').at(-1));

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

	it('reads only strings from a row, so a malformed one cannot throw', () => {
		expect(mediaOf(alice, row(8, { releaseDate: 19990501 }))).toMatchObject({ year: null });
		expect(mediaOf(alice, row(9, { title: 42 }))).toBeUndefined();
		expect(
			mediaOf(alice, row(10, { title: 42, posterUrl: 'https://image.tmdb.org/t/p/w500/x.jpg' }))
		).toMatchObject({ title: '', poster: { url: 'https://image.tmdb.org/t/p/w500/x.jpg' } });
		expect(mediaOf(alice, row(11, { tmdbId: '11' }))).toBeUndefined();
		expect(mediaOf(alice, row(12, { posterCid: { $link: 'x' }, posterUrl: 7 }))).toMatchObject({
			poster: null
		});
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

	it('leaves out a malformed row, not the page, and repeats once', async () => {
		answer = () => ({
			items: [row(1), row(2, { title: 42 }), 'nonsense', null, row(3, { rating: 'ten' }), row(1)]
		});
		const page = await watchedPage(alice);
		expect(page.items.map((item) => [item.tmdbId, item.rating])).toEqual([
			[1, undefined],
			[3, undefined]
		]);
	});

	it('reads its watchlist', async () => {
		answer = () => ({ items: [row(1), row(2, { creativeWorkType: 'album' })] });
		const page = await watchlistPage(alice);
		expect(asked[0].method).toBe('watch.atmo.listItem.getProfileWatchlist');
		expect(asked[0].params.get('actor')).toBe(alice);
		expect(page).toEqual({ items: [expect.objectContaining({ tmdbId: 1 })], cursor: undefined });
	});

	it('reads its written reviews of films and of shows, merged newest first, its own only', async () => {
		answer = (_method, params) => {
			const kind = params.get('creativeWorkType');
			return {
				records:
					kind === 'movie'
						? [
								review(alice, 'film1', '2026-12-03T00:00:00Z'),
								// Not asked for: someone else's.
								review(did('bob'), 'bobs', '2026-12-02T12:00:00Z'),
								review(alice, 'film2', '2026-12-01T00:00:00Z')
							]
						: [review(alice, 'show1', '2026-12-02T00:00:00Z', { creativeWorkType: 'tv_show' })]
			};
		};
		const merged = reviewLists(alice);
		expect(rkeys(await merged.next(10))).toEqual(['film1', 'show1', 'film2']);
		expect(merged.done).toBe(true);
		expect(asked.map((call) => Object.fromEntries(call.params))).toEqual([
			{ actor: alice, creativeWorkType: 'movie', limit: '30', order: 'desc' },
			{ actor: alice, creativeWorkType: 'tv_show', limit: '30', order: 'desc' }
		]);
	});

	it('reads everyone’s recent reviews the same way, without an actor', async () => {
		answer = () => ({ records: [] });
		await reviewLists().next(5);
		expect(asked.map((call) => call.params.get('creativeWorkType'))).toEqual(['movie', 'tv_show']);
		expect(asked.every((call) => !call.params.has('actor'))).toBe(true);
	});
});

describe('written reviews', () => {
	it('leave out other kinds of work, reviews without text or title, and reviews that label themselves', () => {
		const found = writtenReviews([
			review(alice, 'film', '2026-12-03T00:00:00Z'),
			review(alice, 'show', '2026-12-02T00:00:00Z', { creativeWorkType: 'tv_show' }),
			review(alice, 'book', '2026-12-01T00:00:00Z', {
				creativeWorkType: 'book',
				identifiers: { isbn13: '9781504645720' }
			}),
			review(alice, 'stars', '2026-11-30T00:00:00Z', { text: '   ' }),
			// Popfeed's own records may name only the TMDB id: nothing to show for the title.
			review(alice, 'untitled', '2026-11-29T00:00:00Z', { title: undefined }),
			review(alice, 'labelled', '2026-11-29T00:00:00Z', {
				labels: { $type: 'com.atproto.label.defs#selfLabels', values: [{ val: 'porn' }] }
			})
		]);
		expect(rkeys(found)).toEqual(['film', 'show']);
		expect(found[0].at).toBe(Date.parse('2026-12-03T00:00:00Z'));
	});

	it('leave out malformed records and records that are not a review in their author’s repository', () => {
		const good = review(alice, 'good', '2026-12-03T00:00:00Z');
		const found = writtenReviews([
			good,
			{ ...good, uri: `at://${did('bob')}/social.popfeed.feed.review/good` },
			{ ...good, uri: `at://${alice}/app.bsky.feed.post/good` },
			{ ...good, value: 'nonsense' },
			{ ...good, value: null },
			{ ...good, value: { ...good.value, title: 42, text: ['a'] } },
			42,
			null
		]);
		expect(rkeys(found)).toEqual(['good']);
	});
});

describe('favourites', () => {
	const owner = did('owner');
	const intruder = did('intruder');
	const listUri = `at://${owner}/social.popfeed.feed.list/favs`;
	const item = (who: string, rkey: string, tmdbId: number, more: Record<string, unknown> = {}) => ({
		uri: `at://${who}/social.popfeed.feed.listItem/${rkey}`,
		did: who,
		value: {
			listUri,
			creativeWorkType: 'movie',
			identifiers: { tmdbId: String(tmdbId) },
			title: `Fav ${tmdbId}`,
			addedAt: '2026-01-01T00:00:00Z',
			...more
		}
	});
	const list = (items: unknown[], order: string[], count = items.length) => ({
		uri: listUri,
		value: { listType: 'favorites', name: 'Favorites', itemOrder: order },
		items,
		itemsCount: count
	});

	it('are the first four of the favourites list, in its own order', async () => {
		const items = [1, 2, 3, 4, 5].map((n) => item(owner, `i${n}`, n));
		answer = () => ({
			records: [
				list(
					items,
					['i5', 'i3', 'i1', 'i2', 'i4'].map((rkey) => item(owner, rkey, 0).uri)
				)
			]
		});
		const found = await favourites(owner);
		expect(asked[0].method).toBe('watch.atmo.list.listRecords');
		expect(asked[0].params.get('listType')).toBe('favorites');
		expect(found.map((media) => media.tmdbId)).toEqual([5, 3, 1, 2]);
	});

	it('read every item of a list the index cut short, the owner’s only', async () => {
		const all = [1, 2, 3, 4, 5, 6].map((n) => item(owner, `i${n}`, n));
		answer = (method) =>
			method === 'watch.atmo.list.listRecords'
				? { records: [list(all.slice(0, 2), [all[5].uri, all[4].uri], 6)] }
				: { records: all };
		const found = await favourites(owner);
		expect(asked[1].method).toBe('watch.atmo.listItem.listRecords');
		expect(Object.fromEntries(asked[1].params)).toEqual({
			listUri,
			actor: owner,
			limit: '200'
		});
		expect(found.map((media) => media.tmdbId)).toEqual([6, 5, 1, 2]);
	});

	it('leave out another account’s item that names the list, even one placed first', async () => {
		const own = [item(owner, 'a', 1), item(owner, 'b', 2)];
		const injected = item(intruder, 'x', 666, {
			title: 'Injected',
			position: -1,
			poster: { $type: 'blob', ref: { $link: 'bafkreiinjected' }, mimeType: 'image/jpeg', size: 1 }
		});
		// Its address names the owner, but the record says it is the intruder's.
		const disguised = { ...injected, did: owner };
		answer = () => ({ records: [list([injected, disguised, ...own], [], 4)] });
		const found = await favourites(owner);
		expect(found.map((media) => media.title)).toEqual(['Fav 1', 'Fav 2']);
		expect(JSON.stringify(found)).not.toContain(intruder);
	});

	it('are not crowded out by many newer items from other accounts', async () => {
		const own = [1, 2, 3, 4].map((n) => item(owner, `o${n}`, n));
		const flood = Array.from({ length: 200 }, (_, n) => item(intruder, `f${n}`, 1000 + n));
		answer = (method, params) =>
			method === 'watch.atmo.list.listRecords'
				? {
						records: [
							list(
								flood.slice(0, 50),
								own.map((i) => i.uri),
								204
							)
						]
					}
				: // The index filters by account when asked: the owner's items only.
					{ records: params.get('actor') === owner ? own : flood };
		const found = await favourites(owner);
		expect(found.map((media) => media.tmdbId)).toEqual([1, 2, 3, 4]);
	});

	it('take a title on the list twice once', async () => {
		const own = [item(owner, 'a', 7), item(owner, 'b', 7), item(owner, 'c', 8)];
		answer = () => ({ records: [list(own, [])] });
		const found = await favourites(owner);
		expect(found.map((media) => media.tmdbId)).toEqual([7, 8]);
	});

	it('leave out books and items of another list, and are none without a list', async () => {
		answer = () => ({
			records: [
				list(
					[
						item(owner, 'a', 1, { creativeWorkType: 'book' }),
						item(owner, 'b', 2),
						item(owner, 'c', 3, { listUri: `at://${owner}/social.popfeed.feed.list/other` })
					],
					[]
				)
			]
		});
		expect((await favourites(owner)).map((media) => media.tmdbId)).toEqual([2]);
		answer = () => ({ records: [] });
		expect(await favourites(owner)).toEqual([]);
		// A favourites list in someone else's repository is not this account's.
		answer = () => ({
			records: [
				{
					...list([item(owner, 'b', 2)], []),
					uri: `at://${intruder}/social.popfeed.feed.list/favs`
				}
			]
		});
		expect(await favourites(owner)).toEqual([]);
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

const activityRow = (who: string, id: string, day: string, more: Record<string, unknown> = {}) => ({
	...row(Number(day)),
	uri: `at://${who}/social.popfeed.feed.review/${id}`,
	did: who,
	kind: 'review',
	watchedAt: `2026-12-${day}T12:00:00Z`,
	isRevisit: false,
	hasText: true,
	...more
});

describe("friends' activity", () => {
	it('asks in batches of at most 200 people and merges the answers newest first', async () => {
		const dids = Array.from({ length: 450 }, (_, n) => did(n));
		answer = (_method, params) => {
			const first = params.get('actors')!.split(',')[0];
			// Every batch has something; the second has the newest.
			const day = first === dids[200] ? '10' : first === dids[0] ? '08' : '09';
			return {
				items: [
					activityRow(first, day, day),
					activityRow(first, `book${day}`, day, { creativeWorkType: 'book', hasText: false })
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

	it('leaves out a malformed row, not the batch, and rows about anyone not asked about', async () => {
		const dids = Array.from({ length: 450 }, (_, n) => did(n));
		answer = (_method, params) => {
			const actors = params.get('actors')!.split(',');
			return {
				items: actors.includes(did(420))
					? [
							activityRow(did(420), 'bad', '01', { title: 42 }),
							activityRow(did(420), 'date', '02', { watchedAt: 5 }),
							activityRow(did(421), 'ok', '03')
						]
					: [
							activityRow(actors[0], `a${actors[0].at(-1)}`, '04'),
							// About someone outside the batch, or a record in someone else's repository.
							activityRow(did('stranger'), 'x', '05'),
							activityRow(actors[1], 'y', '06', {
								uri: `at://${did('other')}/social.popfeed.feed.review/y`
							})
						],
				profiles: []
			};
		};
		const found = await activity(dids, 24);
		expect(found.map((entry) => entry.did)).toEqual([dids[0], dids[200], did(421)]);
	});

	it('keeps only the newest, as many as asked for', async () => {
		const dids = Array.from({ length: 201 }, (_, n) => did(n));
		answer = (_method, params) => ({
			items: params
				.get('actors')!
				.split(',')
				.slice(0, 3)
				.map((actor, n) => activityRow(actor, 'same', `0${n + 1}`))
		});
		const found = await activity(dids, 2);
		expect(found.map((entry) => entry.watchedAt)).toEqual([
			'2026-12-03T12:00:00Z',
			'2026-12-02T12:00:00Z'
		]);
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
		const day = (items: Timed[]) => items.map((item) => Number(item.review.uri.split('/d').at(-1)));
		expect(day(await merged.next(5))).toEqual([20, 19, 18, 17, 16]);
		expect(merged.done).toBe(false);
		expect(day(await merged.next(5))).toEqual([15, 14, 13]);
		expect(merged.done).toBe(true);
		const firstAsks = asked.filter((call) => call.params.get('actors')!.startsWith(dids[0]));
		expect(firstAsks.map((call) => call.params.get('cursor'))).toEqual([null, '2']);
		expect(asked.every((call) => call.params.get('actors')!.split(',').length <= 200)).toBe(true);
		expect(asked.every((call) => call.params.get('order') === 'desc')).toBe(true);
	});

	it('leave out reviews by anyone not asked about', async () => {
		answer = (_method, params) => ({
			records: [
				review(params.get('actors')!.split(',')[0], 'mine', '2026-12-02T00:00:00Z'),
				review(did('stranger'), 'theirs', '2026-12-03T00:00:00Z')
			]
		});
		expect(rkeys(await friendReviews([did(1)]).next(5))).toEqual(['mine']);
	});

	it('hands out what a list that came back empty cannot beat, without asking it again', async () => {
		let calls = 0;
		const merged = new Merged<number>(
			[
				async () => ({ items: [9, 8, 7], cursor: 'more' }),
				// Only books on its page: nothing kept, but the index went back to 5.
				async () => (calls++, { items: [], mark: 5, cursor: 'more' })
			],
			(item) => item
		);
		expect(await merged.next(3)).toEqual([9, 8, 7]);
		expect(calls).toBe(1);
	});

	it('asks a list that came back empty again when it may still hold something newer', async () => {
		const pages: Record<string, LanePage<number>> = {
			a0: { items: [5], cursor: 'a1' },
			a1: { items: [1] },
			// Only books on its first page, going back to 6: something at 5 or newer may follow.
			b0: { items: [], cursor: 'b1', mark: 6 },
			b1: { items: [4, 2] }
		};
		const merged = new Merged(
			['a', 'b'].map((lane) => async (cursor?: string) => pages[`${lane}${cursor?.at(-1) ?? 0}`]),
			(item) => item
		);
		expect(await merged.next(10)).toEqual([5, 4, 2, 1]);
		expect(merged.done).toBe(true);
	});

	it('asks its lists at most a few times a call, and goes on with the next call', async () => {
		let calls = 0;
		// An index that answers every page with nothing and a new cursor.
		const merged = new Merged<number>(
			[
				async (cursor?: string) => (calls++, { items: [], cursor: String(Number(cursor ?? 0) + 1) })
			],
			(item) => item
		);
		expect(await merged.next(20)).toEqual([]);
		expect(calls).toBe(ROUNDS);
		expect(merged.done).toBe(false);
		await merged.next(20);
		expect(calls).toBe(2 * ROUNDS);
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

	it('lets reads under way settle before failing, so a quick retry hands out nothing twice', async () => {
		let failA = true;
		const merged = new Merged<number>(
			[
				async () => {
					if (failA) {
						failA = false;
						throw new Error('down');
					}
					return { items: [10, 8] };
				},
				async () => {
					await new Promise((resolve) => setTimeout(resolve, 30));
					return { items: [9, 7] };
				}
			],
			(item) => item
		);
		await expect(merged.next(10)).rejects.toThrow('down');
		expect(await merged.next(10)).toEqual([10, 9, 8, 7]);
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
	it('says only that it is unavailable when an answer is not one, whatever it says', async () => {
		for (const response of [
			() =>
				Response.json({ error: 'InvalidRequest', message: 'At most 2500 actors' }, { status: 400 }),
			() => new Response('<html>502</html>', { status: 502 }),
			() => Response.json({ error: 'InternalError', message: 'SQLITE_BUSY' }, { status: 500 }),
			() => Response.json({ error: 'Oops' }),
			() => new Response('not json')
		]) {
			answer = response;
			await expect(xrpc('watch.atmo.review.listActivity')).rejects.toMatchObject({
				name: 'IndexError',
				message: 'atmo.watch is unavailable'
			});
		}
		// An answer of the wrong shape is no answer either.
		answer = () => ({ items: 'nothing' });
		await expect(watchedPage(alice)).rejects.toMatchObject({ name: 'IndexError' });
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
