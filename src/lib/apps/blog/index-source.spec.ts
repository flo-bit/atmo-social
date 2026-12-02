import { describe, expect, it } from 'vitest';
import { countRecommends, order, parseIndexPage, type IndexedPost } from './index-source.js';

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
