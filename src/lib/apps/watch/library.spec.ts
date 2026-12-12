import { beforeEach, expect, it, vi } from 'vitest';
import { Client } from '@atcute/client';
import {
	LIST_COLLECTION as LIST,
	LIST_ITEM_COLLECTION as ITEM,
	REVIEW_COLLECTION as REVIEW
} from '@atmo-dev/kit/watch-data';
import { accountChanged } from '#lib/state/account-change.js';
import { libraryFor, view, WatchConflict } from './library.js';
import { actionable, reviewForCard, valid, type Title } from './records.js';

const api = vi.hoisted(() => ({
	get: vi.fn(),
	post: vi.fn(),
	requestAccount: vi.fn(),
	waitForAuth: async () => {}
}));
vi.mock('#lib/api.js', () => api);
const did = 'did:plc:reader';
const cid = (n = 0) => `bafyrei${'a'.repeat(51)}${String.fromCharCode(97 + n)}`;
const date = '2026-03-20T12:00:00.000Z';
const media: Title = {
	creativeWorkType: 'tv_show',
	tmdbId: 123,
	title: 'Original',
	actionKey: 'tv_show:123',
	poster: null
};
const fields = {
	creativeWorkType: 'tv_show',
	identifiers: { tmdbId: '123' },
	title: 'Original',
	genres: ['Mystery']
};
const rating = { $type: REVIEW, ...fields, createdAt: date, rating: 7 };
function row(value: Record<string, unknown>, key = '3ldmti2ii3k2s') {
	return { uri: `at://${did}/${value.$type}/${key}`, cid: cid(12), value };
}
let records: ReturnType<typeof row>[];
let revision: number;
type Write = { $type: string; collection: string; rkey: string; value: Record<string, unknown> };
function commit(
	_: string,
	{ repo, writes, swapCommit }: { repo: string; writes: Write[]; swapCommit: string }
) {
	expect(repo).toBe(did);
	expect(swapCommit).toBe(cid(revision));
	revision++;
	return {
		commit: { cid: cid(revision) },
		results: writes.map(({ $type, collection, rkey, value }) => {
			const uri = `at://${did}/${collection}/${rkey}`;
			records = records.filter((r) => r.uri !== uri);
			if (value) records.push({ uri, cid: cid(13), value });
			return { $type: `${$type}Result`, uri, cid: cid(13) };
		})
	};
}
beforeEach(() => {
	accountChanged();
	vi.resetAllMocks();
	records = [];
	revision = 0;
	api.requestAccount.mockReturnValue(did);
	api.get.mockImplementation(async (nsid, { collection }) =>
		nsid.endsWith('getLatestCommit')
			? { cid: cid(revision) }
			: { records: records.filter((r) => r.value.$type === collection) }
	);
	api.post.mockImplementation(commit);
});

it('never promotes reviewer genres, a foreign poster blob, bad date or arbitrary host to write metadata', () => {
	const value = {
		...rating,
		releaseDate: '2000-01-01',
		posterUrl: 'https://example.com/a.jpg',
		poster: { cid: 'fake' }
	};
	const card = reviewForCard({ uri: 'example', did, value });
	expect(card?.media).not.toHaveProperty('genres');
	expect(card?.media).not.toHaveProperty('posterUrl');
	expect(card?.media).not.toHaveProperty('releaseDate');
	expect(valid(REVIEW, value)).toBe(false);
	expect(
		valid(ITEM, {
			...fields,
			$type: ITEM,
			addedAt: date,
			listUri: `at://${did}/${LIST}/test`,
			identifiers: { $type: `${REVIEW}#identifiers`, tmdbId: '123' }
		})
	).toBe(false);
});
it('shares complete reads and commits typed watchlist and item together, then removes only membership', async () => {
	const lib = libraryFor(did);
	records = [row(rating)];
	const [a, b] = await Promise.all([lib.load(), lib.load()]);
	expect(a).toBe(b);
	expect(api.get).toHaveBeenCalledTimes(5);
	const next = await lib.change(a, media, { selected: true });
	expect(view(next, did, media).selected).toBe(true);
	expect(records[1].value.listType).toBe('tv_show_watchlist');
	expect(records[2].value).toMatchObject({
		listUri: records[1].uri,
		title: media.title,
		genres: fields.genres
	});
	expect(await lib.load()).toBe(next);
	expect(api.get).toHaveBeenCalledTimes(6);
	await expect(lib.change(b, media, { selected: true })).rejects.toThrow();
	await lib.change(next, media, { selected: false });
	expect(records.map((r) => r.value.$type)).toEqual([REVIEW, LIST]);
});
it('creates a rating with its marker, clears to a log, then promotes that log without duplicate watches', async () => {
	const lib = libraryFor(did);
	const source = row({
		...fields,
		$type: ITEM,
		listUri: `at://${did}/${LIST}/3ldmti2ii3k2s`,
		addedAt: date
	});
	records = [source];
	const changedTypes = () => records.filter((r) => r !== source).map((r) => r.value.$type);
	const next = await lib.change(await lib.load(), media, { rating: 9 });
	expect(changedTypes()).toEqual([REVIEW, LIST, ITEM]);
	expect(records[3].value.addedAt).toBe(records[3].value.completedAt);
	const cleared = await lib.change(next, media, { rating: 0 });
	expect(view(cleared, did, media).rating).toBe(0);
	expect(changedTypes()).toEqual([LIST, ITEM]);
	expect(records[2].value.addedAt).not.toBe(records[2].value.completedAt);
	await lib.change(cleared, media, { rating: 10 });
	expect(changedTypes()).toEqual([LIST, REVIEW]);
	expect(records).toContain(source);
});
it('keeps the original full record on edit and retags identifiers in both conversions', async () => {
	const identifiers = {
		...fields.identifiers,
		$type: `${REVIEW}#identifiers`,
		extra: 'keep',
		imdbId: 'tt123'
	};
	const original = {
		...rating,
		identifiers,
		releaseDate: date,
		posterUrl: 'https://image.tmdb.org/t/p/w500/a.jpg'
	};
	records = [row(original)];
	const lib = libraryFor(did);
	const cleared = await lib.change(await lib.load(), media, { rating: 0 });
	expect(records[1].value).toMatchObject({
		...fields,
		identifiers: { ...identifiers, $type: `${ITEM}#identifiers` },
		releaseDate: date,
		posterUrl: original.posterUrl
	});
	await lib.change(cleared, media, { rating: 6 });
	expect(records[1].value).toMatchObject({ ...original, rating: 6 });
	const written = {
		...original,
		text: '  my review  ',
		extension: { keep: true },
		tags: ['mine'],
		isRevisit: true
	};
	records = [row(written)];
	revision++;
	await lib.change(await lib.load(), media, { rating: 0 });
	expect(records[0].value).toMatchObject({ ...written, rating: 0 });
});
it('does not convert tagged ratings or delete notes, even among duplicates', async () => {
	const list = row({ $type: LIST, name: 'Watchlist', listType: 'watchlist', createdAt: date });
	const item = { ...fields, $type: ITEM, addedAt: date, listUri: list.uri };
	records = [
		row({ ...rating, tags: ['mine'] }),
		list,
		row(item),
		row({ ...item, description: 'keep' }, '3ldmti2ii3k2t')
	];
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	await expect(lib.change(snapshot, media, { rating: 0 })).rejects.toThrow(WatchConflict);
	await expect(lib.change(snapshot, media, { selected: false })).rejects.toThrow(WatchConflict);
	expect(api.post).not.toHaveBeenCalled();
});
function friendReview(extra: Record<string, unknown> = {}) {
	const author = 'did:plc:friend';
	const value = {
		...rating,
		text: 'Their review',
		tags: ['private meaning'],
		containsSpoilers: true,
		isRevisit: true,
		customKey: 'never',
		releaseDate: '2000-01-01T00:00:00.000Z',
		posterUrl: 'https://image.tmdb.org/t/p/w500/title.jpg',
		...extra
	};
	return reviewForCard({ uri: `at://${author}/${REVIEW}/3ldmti2ii3k2s`, did: author, value })!
		.media;
}
it('requires explicit current confirmation and copies only visible work fields on first watchlisting', async () => {
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	const card = friendReview();
	const state = view(snapshot, did, card);
	expect(state.artwork).toBe('https://image.tmdb.org/t/p/w500/title.jpg');
	expect(state.year).toBe('2000');
	await expect(lib.change(snapshot, card, { selected: true })).rejects.toThrow(WatchConflict);
	await expect(
		lib.change(snapshot, friendReview({ genres: ['Other'] }), {
			selected: true,
			confirmation: state.confirmation
		})
	).rejects.toThrow(WatchConflict);
	expect(api.post).not.toHaveBeenCalled();
	await lib.change(snapshot, card, { selected: true, confirmation: state.confirmation });
	expect(records[1].value).toEqual({
		$type: ITEM,
		...fields,
		listUri: records[0].uri,
		listType: 'tv_show_watchlist',
		addedAt: expect.any(String),
		releaseDate: '2000-01-01T00:00:00.000Z',
		posterUrl: state.artwork
	});
});
it('writes my own review, omits unavailable genres and hidden artwork, and never replaces written text', async () => {
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	const card = { ...friendReview({ genres: undefined }), poster: null };
	const state = view(snapshot, did, card);
	expect(state.artwork).toBeUndefined();
	const next = await lib.change(snapshot, card, {
		rating: 3,
		text: ' My words ',
		spoilers: true,
		confirmation: state.confirmation
	});
	const review = records[0].value;
	expect(review).toMatchObject({
		text: 'My words',
		containsSpoilers: true,
		rating: 3,
		isRevisit: false,
		tags: [],
		title: fields.title
	});
	expect(review.createdAt).not.toBe(date);
	for (const field of ['genres', 'posterUrl', 'poster', 'customKey'])
		expect(review).not.toHaveProperty(field);
	await expect(lib.change(next, card, { rating: 5, text: 'Replacement' })).rejects.toThrow(
		WatchConflict
	);
	expect(api.post).toHaveBeenCalledTimes(1);
});
it('rejects unsafe first-time metadata and never requests arbitrary images', async () => {
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	for (const bad of [
		{ genres: [''] },
		{ title: 'Broken\u202etitle' },
		{ releaseDate: '2026-02-31T12:00:00.000Z' }
	])
		expect(() => view(snapshot, did, friendReview(bad))).toThrow(WatchConflict);
	const card = friendReview({ posterUrl: 'https://elsewhere.test/other.jpg' });
	expect(view(snapshot, did, card).artwork).toBeUndefined();
	expect(api.post).not.toHaveBeenCalled();
});
it('never dispatches the batch if a poster upload completes under a new login', async () => {
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	const card = friendReview({
		poster: { $type: 'blob', ref: { $link: cid() }, mimeType: 'image/jpeg', size: 10 }
	});
	const state = view(snapshot, did, card);
	expect(state.blobImage).toBe(true);
	const pending = Promise.withResolvers<unknown>();
	api.post.mockReturnValueOnce(pending.promise);
	const writing = lib.change(snapshot, card, {
		rating: 3,
		confirmation: state.confirmation,
		poster: new Blob(['poster'], { type: 'image/jpeg' })
	});
	expect(api.post.mock.calls[0][0]).toBe('com.atproto.repo.uploadBlob');
	accountChanged();
	libraryFor(did);
	pending.resolve({
		blob: { $type: 'blob', mimeType: 'image/jpeg', size: 6, ref: { $link: cid(1) } }
	});
	await expect(writing).rejects.toThrow();
	expect(api.post).toHaveBeenCalledTimes(1);
});
it('rejects missing metadata before creating even a list', async () => {
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	await expect(lib.change(snapshot, media, { selected: true })).rejects.toThrow(WatchConflict);
	expect(api.post).not.toHaveBeenCalled();
});
it('displays loose review identities but never lets them target an owned rating', async () => {
	records = [row(rating)];
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	for (const identifiers of [
		{ tmdbId: '0123' },
		{ tmdbId: '1234567890' },
		{ tmdbId: 123 },
		{ tmdbId: '123', seasonNumber: 3 },
		{ tmdbId: '123', episodeNumber: 1 },
		{ tmdbId: '123', tmdbTvSeriesId: '456' }
	]) {
		const card = reviewForCard({ uri: 'example', did, value: { ...rating, identifiers } });
		expect(card).toBeTruthy();
		expect(actionable(card!.media)).toBe(false);
		expect(() => view(snapshot, did, card!.media)).toThrow();
		await expect(lib.change(snapshot, card!.media, { rating: 0 })).rejects.toThrow();
	}
	await expect(lib.change(snapshot, { ...media, tmdbId: 456 }, { rating: 0 })).rejects.toThrow();
	await expect(
		lib.change(snapshot, { ...media, title: 'Unrelated' }, { rating: 0 })
	).rejects.toThrow('Original');
	records = [row({ ...rating, title: 'Different title' })];
	revision++;
	await expect(lib.change(await lib.load(), media, { rating: 0 })).rejects.toThrow(
		'Different title'
	);
	expect(api.post).not.toHaveBeenCalled();
});
it('never borrows genres, dates or artwork from another person, even with a canonical ID', async () => {
	const lib = libraryFor(did);
	const value = {
		...rating,
		genres: ['Injected'],
		releaseDate: date,
		posterUrl: 'https://image.tmdb.org/t/p/w500/a.jpg'
	};
	const card = reviewForCard({ uri: 'example', did, value })!;
	expect(actionable(card.media)).toBe(true);
	await expect(lib.change(await lib.load(), card.media, { rating: 8 })).rejects.toThrow(
		WatchConflict
	);
	expect(api.post).not.toHaveBeenCalled();
	records = [row(rating)];
	revision++;
	await lib.change(await lib.load(), card.media, { selected: true });
	const item = records.at(-1)!.value;
	expect(item.genres).toEqual(fields.genres);
	expect(item.posterUrl).toBeUndefined();
	expect(item.releaseDate).toBeUndefined();
});
it('does not make speculative ID-only writes from an unnamed record or a mismatched release year', async () => {
	const lib = libraryFor(did);
	for (const record of [
		{ ...rating, title: undefined },
		{ ...rating, releaseDate: date }
	]) {
		records = [row(record)];
		revision++;
		const snapshot = await lib.load();
		await expect(lib.change(snapshot, { ...media, year: '1999' }, { rating: 0 })).rejects.toThrow(
			WatchConflict
		);
	}
	expect(api.post).not.toHaveBeenCalled();
});
it('refuses custom or ambiguous lists, duplicate copies and nested extensions before deletion', async () => {
	const lib = libraryFor(did);
	const list = row({
		$type: LIST,
		name: 'Watchlist',
		listType: 'tv_show_watchlist',
		createdAt: date
	});
	const custom = row(
		{ $type: LIST, name: 'Summer watchlist with friends', ordered: true, createdAt: date },
		'3ldmti2ii3k2t'
	);
	const item = { ...fields, $type: ITEM, addedAt: date, listUri: list.uri };
	const copy = row({ ...item, listUri: custom.uri }, '3ldmti2ii3k2t');
	for (const rows of [
		[custom, copy],
		[list, custom, row(item), copy],
		[list, row(item), row(item, '3ldmti2ii3k2t')],
		[list, row({ ...item, identifiers: { ...fields.identifiers, customKey: 'keep' } })]
	]) {
		records = rows;
		revision++;
		await expect(lib.change(await lib.load(), media, { selected: false })).rejects.toThrow(
			WatchConflict
		);
	}
	expect(api.post).not.toHaveBeenCalled();
});
it('rejects impossible dates and malformed progress without stripping real book progress', () => {
	const item = {
		...fields,
		$type: ITEM,
		addedAt: date,
		listUri: `at://${did}/${LIST}/3ldmti2ii3k2s`
	};
	expect(valid(REVIEW, { ...rating, createdAt: '2026-02-31T12:00:00Z' })).toBe(false);
	expect(valid(ITEM, { ...item, bookProgress: 42 })).toBe(false);
	expect(
		valid(ITEM, { ...item, bookProgress: { status: 'paused', updatedAt: date, currentPage: 28 } })
	).toBe(true);
});
it('cancels the whole scan on the shared deadline without publishing partial reads', async () => {
	vi.useFakeTimers();
	try {
		const signals: AbortSignal[] = [];
		api.get.mockImplementation(async (nsid, _, { signal }) => {
			if (nsid.endsWith('getLatestCommit')) return { cid: cid() };
			signals.push(signal);
			return new Promise((_, reject) =>
				signal.addEventListener('abort', () => reject(signal.reason))
			);
		});
		const pending = expect(libraryFor(did).load()).rejects.toThrow('too long');
		await vi.advanceTimersByTimeAsync(30000);
		await pending;
		expect(signals).toHaveLength(3);
		expect(signals.every((signal) => signal.aborted)).toBe(true);
		expect(api.post).not.toHaveBeenCalled();
	} finally {
		vi.useRealTimers();
	}
});
const movieItem = {
	$type: ITEM,
	creativeWorkType: 'movie',
	identifiers: { $type: `${ITEM}#identifiers`, tmdbId: '456' },
	listUri: `at://${did}/${LIST}/3ldmti2ii3k2s`,
	addedAt: date,
	poster: {
		$type: 'blob',
		mimeType: 'image/jpeg',
		size: 38571,
		ref: { $link: `bafkrei${'a'.repeat(52)}` }
	},
	mainCreditRole: 'cinematographer'
};
it('decodes typed identifiers and blob links with ATcute; an unknown credit role alone fails validation', async () => {
	const client = new Client({ handler: async () => Response.json({ records: [row(movieItem)] }) });
	const result = await client.get('com.atproto.repo.listRecords', {
		params: { repo: did, collection: ITEM }
	});
	if (!result.ok) throw new Error('Unexpected response');
	const { value } = result.data.records[0];
	expect(value).toEqual(movieItem);
	expect(valid(ITEM, value)).toBe(false);
	expect(valid(ITEM, { ...value, mainCreditRole: 'director' })).toBe(true);
});
it('isolates an incompatible item by movie across rating, watchlisting and cached commit updates', async () => {
	const original = row(movieItem);
	records = [
		original,
		row({ ...rating, creativeWorkType: 'movie', rating: 11, identifiers: { tmdbId: '789' } })
	];
	const lib = libraryFor(did);
	const card = friendReview({ creativeWorkType: 'movie', identifiers: { tmdbId: '11462' } });
	const snapshot = await lib.load();
	const { confirmation } = view(snapshot, did, card);
	const rated = await lib.change(snapshot, card, { rating: 8, confirmation });
	const saved = await lib.change(rated, card, { selected: true });
	expect(view(saved, did, card)).toMatchObject({ rating: 8, selected: true });
	expect(records[0]).toBe(original);
	for (const tmdbId of ['456', '789']) {
		const blocked = friendReview({ creativeWorkType: 'movie', identifiers: { tmdbId } });
		expect(() => view(saved, did, blocked)).toThrow(WatchConflict);
		await expect(lib.change(saved, blocked, { rating: 4 })).rejects.toThrow(WatchConflict);
		await expect(lib.change(saved, blocked, { selected: true })).rejects.toThrow(WatchConflict);
	}
	expect(api.post).toHaveBeenCalledTimes(2);
});
it('keeps IMDb-only movie items and reviews outside Watch plans without blocking them', async () => {
	const identifiers = { imdbId: 'tt123' };
	const originals = [
		row({
			...movieItem,
			identifiers,
			mainCreditRole: 'director',
			title: 'Other film',
			createdAt: 'December 1, 2020'
		}),
		row({
			...rating,
			creativeWorkType: 'movie',
			identifiers,
			text: 'Keep me',
			addedAt: 'December 1, 2020'
		})
	];
	expect(valid(ITEM, originals[0].value)).toBe(true);
	expect(valid(REVIEW, originals[1].value)).toBe(true);
	const before = structuredClone(originals);
	records = [...originals];
	const lib = libraryFor(did);
	const card = friendReview({ creativeWorkType: 'movie' });
	const snapshot = await lib.load();
	const state = view(snapshot, did, card);
	expect(state).toMatchObject({ rating: 0, selected: false, written: false });
	const rated = await lib.change(snapshot, card, { rating: 8, confirmation: state.confirmation });
	const saved = await lib.change(rated, card, { selected: true });
	expect(view(saved, did, card)).toMatchObject({ rating: 8, selected: true });
	expect(records.slice(0, 2)).toEqual(before);
	expect(api.post).toHaveBeenCalledTimes(2);
});
it('only schema dates determine validity and bad calendar dates block only the matching movie', async () => {
	const item = { ...movieItem, mainCreditRole: 'director', createdAt: 'December 1, 2020' };
	expect(valid(ITEM, item)).toBe(true);
	expect(valid(ITEM, { ...item, addedAt: 'December 1, 2020' })).toBe(false);
	records = [row({ ...item, addedAt: '2026-02-31T12:00:00Z' })];
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	const unrelated = friendReview({ creativeWorkType: 'movie' });
	const card = friendReview({ creativeWorkType: 'movie', identifiers: { tmdbId: '456' } });
	const { confirmation } = view(snapshot, did, unrelated);
	const next = await lib.change(snapshot, unrelated, { selected: true, confirmation });
	expect(() => view(next, did, card)).toThrow(WatchConflict);
	await expect(lib.change(next, card, { rating: 8 })).rejects.toThrow(WatchConflict);
	await expect(lib.change(next, card, { selected: true })).rejects.toThrow(WatchConflict);
	expect(api.post).toHaveBeenCalledTimes(1);
});
it('never treats an ambiguous identity or unreadable destination as absence', async () => {
	const lib = libraryFor(did);
	for (const value of [
		{ ...rating, rating: 11 },
		{ ...rating, identifiers: {} },
		{ ...rating, identifiers: { imdbId: 'unknown' } },
		{ ...rating, identifiers: { imdbId: 'tt123', tmdbId: '0123' } },
		{ ...rating, identifiers: { imdbId: 'tt123', tmdbId: '' } },
		{ ...rating, identifiers: { imdbId: 'tt123', tmdbTvSeriesId: '123' } },
		{ ...rating, identifiers: { tmdbId: '0123' } },
		{ ...rating, identifiers: { tmdbId: 123 } },
		{ ...rating, creativeWorkType: 'unknown' },
		{ $type: LIST, name: 'Watchlist', listType: 'watchlist', createdAt: 'bad' }
	]) {
		records = [row(value)];
		revision++;
		const snapshot = await lib.load();
		expect(() => view(snapshot, did, media)).toThrow(WatchConflict);
		await expect(lib.change(snapshot, media, { rating: 8 })).rejects.toThrow(WatchConflict);
		await expect(lib.change(snapshot, media, { selected: true })).rejects.toThrow(WatchConflict);
	}
	expect(api.post).not.toHaveBeenCalled();
});
it('rejects a partial, malformed envelope or changing snapshot', async () => {
	const lib = libraryFor(did);
	api.get
		.mockResolvedValueOnce({ cid: cid() })
		.mockResolvedValueOnce({ records: [], cursor: 'next' })
		.mockResolvedValueOnce({ records: [] })
		.mockResolvedValueOnce({ records: [] })
		.mockRejectedValueOnce(new Error('offline'));
	await expect(lib.load()).rejects.toThrow('offline');
	records = [{ ...row(rating), cid: '' }];
	await expect(lib.load()).rejects.toThrow();
	records = [];
	api.get.mockResolvedValueOnce({ cid: cid(1) });
	await expect(lib.load()).rejects.toThrow();
	expect(api.post).not.toHaveBeenCalled();
});
it('serializes pending writes and fences an account switch back to the same DID', async () => {
	records = [row({ ...rating, rating: 0 })];
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	const pending = Promise.withResolvers<unknown>();
	api.post.mockReturnValueOnce(pending.promise);
	const writing = lib.change(snapshot, media, { rating: 9 });
	await expect(lib.change(snapshot, media, { rating: 10 })).rejects.toThrow();
	accountChanged();
	const next = libraryFor(did);
	pending.resolve({});
	await expect(writing).rejects.toThrow();
	await expect(lib.change(snapshot, media, { rating: 2 })).rejects.toThrow();
	expect(api.post).toHaveBeenCalledTimes(1);
	expect(view(await next.load(), did, media).rating).toBe(0);
});
it('never replays a clear after a lost response and requires a fresh read on a rejected CAS', async () => {
	records = [
		row(rating),
		row({ ...rating, rating: 2, createdAt: '2025-01-01T00:00:00.000Z' }, '3ldmti2ii3k2t')
	];
	const lib = libraryFor(did);
	const snapshot = await lib.load();
	api.post.mockImplementationOnce((nsid, input) => {
		commit(nsid, input);
		return { results: [] };
	});
	await expect(lib.change(snapshot, media, { rating: 0 })).rejects.toThrow();
	await expect(lib.change(snapshot, media, { rating: 0 })).rejects.toThrow();
	const refreshed = await lib.load();
	expect(view(refreshed, did, media).rating).toBe(2);
	expect(api.post).toHaveBeenCalledTimes(1);
	api.post.mockRejectedValueOnce(new Error('InvalidSwap'));
	await expect(lib.change(refreshed, media, { rating: 5 })).rejects.toThrow('InvalidSwap');
	expect(view(await lib.load(), did, media).rating).toBe(2);
});
