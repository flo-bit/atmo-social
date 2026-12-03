import { describe, expect, it, vi } from 'vitest';
import { PUBLICATION_READS, publicationPage } from './api.js';
import { publicationHref } from './links.js';
import { blogPost, type BlogPost } from './records.js';

const did = 'did:plc:writer';
const publication = { rkey: '3pub', name: 'Notes', url: 'https://notes.example' };
const document = (rkey: string, site = '3pub') => ({
	uri: `at://${did}/site.standard.document/${rkey}`,
	value: {
		$type: 'site.standard.document',
		site: `at://${did}/site.standard.publication/${site}`,
		path: `/${rkey}`,
		title: `Post ${rkey}`,
		publishedAt: '2026-11-18T12:00:00.000Z',
		content: { $type: 'pub.leaflet.content', pages: [] }
	}
});
const toPost = (entry: { uri: string; value: unknown }): BlogPost | null =>
	blogPost(did, entry.uri.split('/').pop()!, entry.value, publication);

describe('publicationHref', () => {
	it('is the publication’s page in this app', () => {
		expect(publicationHref('flo-bit.dev', '3pub')).toBe('/profile/flo-bit.dev/publication/3pub');
		expect(publicationHref('did:plc:abc', '3pub')).toBe(
			'/profile/did%3Aplc%3Aabc/publication/3pub'
		);
	});
});

describe('publicationPage', () => {
	it('gives this publication’s posts of a page, and where to go on', async () => {
		const read = vi.fn(async () => ({
			records: [document('a'), document('x', '3other'), document('b')],
			cursor: 'next'
		}));
		const page = await publicationPage(read, toPost);
		expect(page.items.map((post) => post.rkey)).toEqual(['a', 'b']);
		expect(page.cursor).toBe('next');
		expect(read).toHaveBeenCalledTimes(1);
		expect(read).toHaveBeenCalledWith(undefined);
	});

	it('reads on past pages of other publications’ documents, from the cursor given', async () => {
		const pages: Record<string, { records: ReturnType<typeof document>[]; cursor?: string }> = {
			start: { records: [document('x', '3other')], cursor: 'two' },
			two: { records: [document('y', '3other')], cursor: 'three' },
			three: { records: [document('c')], cursor: 'four' }
		};
		const read = vi.fn(async (cursor?: string) => pages[cursor ?? '']);
		const page = await publicationPage(read, toPost, 'start');
		expect(page.items.map((post) => post.rkey)).toEqual(['c']);
		expect(page.cursor).toBe('four');
		expect(read.mock.calls.map(([cursor]) => cursor)).toEqual(['start', 'two', 'three']);
	});

	it('never reads a whole collection in one step: a long stretch without a post ends the list', async () => {
		const read = vi.fn(async () => ({ records: [document('x', '3other')], cursor: 'more' }));
		const page = await publicationPage(read, toPost);
		expect(read).toHaveBeenCalledTimes(PUBLICATION_READS);
		expect(page).toEqual({ items: [], cursor: undefined });
	});

	it('ends with the collection', async () => {
		const read = vi.fn(async () => ({ records: [document('a')] }));
		expect(await publicationPage(read, toPost)).toEqual({
			items: [expect.objectContaining({ rkey: 'a' })],
			cursor: undefined
		});
	});
});
