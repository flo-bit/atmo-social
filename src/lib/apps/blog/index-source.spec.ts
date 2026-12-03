import { describe, expect, it, vi } from 'vitest';
import {
	Busy,
	arrivedWithin,
	countRecommends,
	createAtmoBlogIndex,
	createBlogIndex,
	order,
	parseIndexPage,
	retryAfter,
	type IndexPage,
	type IndexedPost
} from './index-source.js';

const doc = (did: string, rkey: string) => `at://${did}/site.standard.document/${rkey}`;
const recommend = (from: string, document: unknown) => ({ did: from, record: { document } });

describe('the sample of recommendations', () => {
	it('counts each account once and never the author', () => {
		const counted = countRecommends([
			recommend('did:plc:a', doc('did:plc:x', '3one')),
			recommend('did:plc:a', doc('did:plc:x', '3one')),
			recommend('did:plc:b', doc('did:plc:x', '3one')),
			recommend('did:plc:x', doc('did:plc:x', '3one')),
			recommend('did:plc:a', doc('did:plc:y', '3two')),
			recommend('did:plc:y', doc('did:plc:y', '3self')),
			recommend('did:plc:a', 'https://example.com/page'),
			recommend('did:plc:a', undefined),
			{}
		]);
		expect(counted).toEqual([
			{ did: 'did:plc:x', rkey: '3one', recommends: 2 },
			{ did: 'did:plc:y', rkey: '3two', recommends: 1 }
		]);
	});
});

const now = Date.parse('2026-12-03T00:00:00Z');
const item = (rkey: string, daysAgo: number, recommends?: number): IndexedPost => ({
	post: {
		did: 'did:plc:x',
		rkey,
		publication: '3pub',
		title: rkey,
		publishedAt: new Date(now - daysAgo * 86_400_000).toISOString(),
		url: `https://x.example/${rkey}`,
		publicationName: 'X',
		elsewhere: true,
		readable: true,
		labels: []
	},
	recommends
});
const keys = (items: IndexedPost[]) => items.map((entry) => entry.post.rkey);

describe('the order of a list', () => {
	it('puts the newest first in Recent', () => {
		expect(keys(order([item('old', 9), item('new', 1), item('mid', 4)], 'recent', now))).toEqual([
			'new',
			'mid',
			'old'
		]);
	});

	it('ranks Popular by recommendations fading with age, within the window', () => {
		const ranked = order(
			[
				item('few-new', 0.5, 2),
				item('many-old', 12, 6),
				item('many-new', 1, 9),
				item('gone', 40, 99)
			],
			'popular',
			now
		);
		expect(keys(ranked)).toEqual(['many-new', 'few-new', 'many-old']);
	});
});

describe('a page of atmo.blog’s index', () => {
	const did = 'did:plc:alice';
	const publication = {
		did,
		rkey: '3pub',
		value: { name: 'Notes', url: 'https://alice.leaflet.pub' }
	};
	const record = (rkey: string, extra: Record<string, unknown> = {}) => ({
		did,
		rkey,
		value: {
			site: `at://${did}/site.standard.publication/3pub`,
			path: `/${rkey}`,
			title: rkey,
			publishedAt: '2026-12-01T10:00:00.000Z',
			content: { $type: 'pub.leaflet.content' }
		},
		publication,
		...extra
	});

	it('becomes posts with their author’s handle and count', () => {
		const page = parseIndexPage({
			records: [record('3one', { recommendsCount: 4 }), record('3two')],
			profiles: [{ did, handle: 'alice.test' }],
			cursor: 'next'
		});
		expect(page.cursor).toBe('next');
		expect(page.items).toHaveLength(2);
		expect(page.items[0]).toMatchObject({
			handle: 'alice.test',
			recommends: 4,
			post: { rkey: '3one', url: 'https://alice.leaflet.pub/3one', publicationName: 'Notes' }
		});
		expect(page.items[1].recommends).toBeUndefined();
	});

	it('drops records without their own publication, and survives an empty answer', () => {
		const page = parseIndexPage({
			records: [
				record('3one', { publication: undefined }),
				record('3two', { publication: { ...publication, did: 'did:plc:bob' } }),
				record('3three', { publication: { ...publication, rkey: '3other' } }),
				{ did, rkey: 5 } as never
			]
		});
		expect(page).toEqual({ items: [], cursor: undefined });
		expect(parseIndexPage({})).toEqual({ items: [], cursor: undefined });
	});
});

describe('a list that does not wait for the slowest server', () => {
	const after = (ms: number, value: string) =>
		new Promise<string>((resolve) => setTimeout(() => resolve(value), ms));

	it('shows what is in after a moment, in order, and says that more is out', async () => {
		vi.useFakeTimers();
		try {
			const early = arrivedWithin([after(300, 'b'), after(5000, 'slow'), after(100, 'a')], 1000);
			await vi.advanceTimersByTimeAsync(1000);
			expect(await early).toEqual({ done: ['b', 'a'], pending: true });
		} finally {
			vi.useRealTimers();
		}
	});

	it('does not wait once everything is in', async () => {
		vi.useFakeTimers();
		try {
			const all = arrivedWithin([after(300, 'b'), after(100, 'a')], 60_000);
			await vi.advanceTimersByTimeAsync(300);
			expect(await all).toEqual({ done: ['b', 'a'], pending: false });
			expect(await arrivedWithin([], 60_000)).toEqual({ done: [], pending: false });
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('atmo.blog’s index as it answers', () => {
	const did = 'did:plc:alice';
	// A listing: records carry no `content` and no `textContent`.
	const listing = (rkeys: string[], cursor?: string) => ({
		records: rkeys.map((rkey) => ({
			uri: `at://${did}/site.standard.document/${rkey}`,
			cid: 'bafy',
			did,
			collection: 'site.standard.document',
			rkey,
			time_us: 1,
			value: {
				$type: 'site.standard.document',
				site: `at://${did}/site.standard.publication/3pub`,
				path: `/article/${rkey}`,
				title: rkey,
				publishedAt: '2026-12-01T10:00:00.000Z'
			},
			publication: {
				did,
				rkey: '3pub',
				value: { name: 'Alice', url: `https://atmo.blog/profile/${did}/publication/3pub` }
			}
		})),
		profiles: [{ did, handle: 'alice.test' }],
		...(cursor ? { cursor } : {})
	});
	const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
		new Response(JSON.stringify(body), { status, headers });

	it('lists posts without their content, to be read from the author’s server', () => {
		const page = parseIndexPage(listing(['3one']));
		expect(page.items[0].post).toMatchObject({
			rkey: '3one',
			readable: true,
			elsewhere: false,
			url: `https://atmo.blog/profile/${did}/publication/3pub/article/3one`
		});
	});

	it('goes on after a short or empty page, and stops only without a cursor', () => {
		expect(parseIndexPage(listing([], '40'))).toEqual({ items: [], cursor: '40' });
		expect(parseIndexPage(listing(['3one'], '41')).cursor).toBe('41');
		expect(parseIndexPage(listing(['3one'])).cursor).toBeUndefined();
	});

	it('reads Retry-After as seconds or a date, within reason', () => {
		const now = Date.parse('2026-12-03T00:00:00Z');
		expect(retryAfter('30', now)).toBe(30);
		expect(retryAfter('Thu, 03 Dec 2026 00:00:20 GMT', now)).toBe(20);
		expect(retryAfter(null, now)).toBe(60);
		expect(retryAfter('soon', now)).toBe(60);
		expect(retryAfter('0', now)).toBe(1);
		expect(retryAfter('99999', now)).toBe(600);
	});

	const harness = (answers: (() => Response)[]) => {
		const state = { now: 1_000_000, asked: [] as string[], slept: [] as number[] };
		const index = createAtmoBlogIndex({
			fetch: async (url) => {
				state.asked.push(url);
				return answers[Math.min(state.asked.length, answers.length) - 1]();
			},
			now: () => state.now,
			sleep: async (ms) => {
				state.slept.push(ms);
				state.now += ms;
			}
		});
		return { state, index };
	};

	it('asks for a page with the publication and the authors', async () => {
		const { state, index } = harness([() => answer(listing(['3one'], '30'))]);
		const page = await index('popular', '25');
		expect(page.items).toHaveLength(1);
		const url = new URL(state.asked[0]);
		expect(url.origin + url.pathname).toBe(
			'https://atmo.blog/xrpc/blog.atmo.index.document.listHot'
		);
		expect(Object.fromEntries(url.searchParams)).toEqual({
			limit: '30',
			hydratePublication: 'true',
			profiles: 'true',
			cursor: '25'
		});
		await index('recent');
		expect(new URL(state.asked[1]).pathname).toBe('/xrpc/blog.atmo.index.document.listDiscover');
	});

	it('sits out a short wait once, and asks again only after it', async () => {
		const { state, index } = harness([
			() => answer({}, 429, { 'retry-after': '2' }),
			() => answer(listing(['3one']))
		]);
		expect((await index('recent')).items).toHaveLength(1);
		expect(state.slept).toEqual([2000]);
		expect(state.asked).toHaveLength(2);
	});

	it('tells the reader of a long wait, and asks nothing until it is over', async () => {
		const { state, index } = harness([
			() => answer({}, 429, { 'retry-after': '45' }),
			() => answer(listing(['3one']))
		]);
		await expect(index('recent')).rejects.toBeInstanceOf(Busy);
		expect(state.slept).toEqual([]);
		// Asked again too early: no request leaves.
		state.now += 44_000;
		await expect(index('popular')).rejects.toBeInstanceOf(Busy);
		expect(state.asked).toHaveLength(1);
		state.now += 1_000;
		expect((await index('popular')).items).toHaveLength(1);
		expect(state.asked).toHaveLength(2);
	});

	it('does not sit out a second 429 in a row', async () => {
		const { state, index } = harness([() => answer({}, 429, { 'retry-after': '1' })]);
		await expect(index('recent')).rejects.toBeInstanceOf(Busy);
		expect(state.asked).toHaveLength(2);
	});

	it('fails on an error answer', async () => {
		const { index } = harness([() => answer({}, 500)]);
		await expect(index('recent')).rejects.toThrow('Index unavailable');
	});
});

describe('which source the Blog page reads', () => {
	const page = (name: string, cursor?: string): IndexPage => ({
		items: [item(name, 1)],
		...(cursor ? { cursor } : {})
	});
	const sources = (index: () => Promise<IndexPage>) => {
		const calls: string[] = [];
		let now = 0;
		const source = createBlogIndex(
			async (list, cursor) => {
				calls.push(`index:${list}:${cursor ?? ''}`);
				return index();
			},
			async (list, cursor) => {
				calls.push(`sample:${list}:${cursor ?? ''}`);
				return page('sampled', cursor ? undefined : 'ufos:late');
			},
			() => now
		);
		return { calls, source, wait: (ms: number) => (now += ms) };
	};

	it('is the index while it answers, also with an empty page that has more after it', async () => {
		const { calls, source } = sources(async () => ({ items: [], cursor: '30' }));
		expect(await source('recent')).toEqual({ items: [], cursor: '30' });
		expect(calls).toEqual(['index:recent:']);
	});

	it('never falls back when the index asks to wait', async () => {
		const { calls, source } = sources(async () => {
			throw new Busy(60_000);
		});
		await expect(source('recent')).rejects.toBeInstanceOf(Busy);
		await expect(source('popular')).rejects.toBeInstanceOf(Busy);
		expect(calls).toEqual(['index:recent:', 'index:popular:']);
	});

	it('falls back on a hard failure, for a while, then asks the index again', async () => {
		let fail = true;
		const { calls, source, wait } = sources(async () => {
			if (fail) throw new Error('Index unavailable');
			return page('indexed');
		});
		expect(keys((await source('recent')).items)).toEqual(['sampled']);
		// The sample's own second page goes to the sample.
		await source('recent', 'ufos:late');
		// Meanwhile the index is left alone.
		await source('popular');
		expect(calls).toEqual([
			'index:recent:',
			'sample:recent:',
			'sample:recent:ufos:late',
			'sample:popular:'
		]);
		fail = false;
		wait(5 * 60_000);
		expect(keys((await source('recent')).items)).toEqual(['indexed']);
	});

	it('does not answer a later page of the index from the sample', async () => {
		const { calls, source } = sources(async () => {
			throw new Error('Index unavailable');
		});
		await expect(source('recent', '30')).rejects.toThrow('Index unavailable');
		expect(calls).toEqual(['index:recent:30']);
	});
});
