import {
	LEAFLET_CONTENT,
	LEAFLET_DOCUMENT_FORMAT,
	OFFPRINT_CONTENT,
	PCKT_CONTENT,
	STRUCTURED_BLOCK_FORMATS
} from '@standard-reader/renderer-core';
import { describe, expect, it } from 'vitest';
import {
	READABLE_FORMATS,
	blogPost,
	hotScore,
	isBridged,
	labelGate,
	opensHere,
	parseInline,
	publicationOf,
	readableElsewhere,
	selfLabels,
	showsText,
	unlisted
} from './records.js';

const did = 'did:plc:alice';
const site = (rkey: string) => `at://${did}/site.standard.publication/${rkey}`;
const leaflet = publicationOf(did, '3pub', { name: 'Notes', url: 'https://alice.leaflet.pub' })!;
const own = publicationOf(did, '3own', {
	name: 'Alice’s blog',
	url: `https://atmo.blog/profile/${did}/publication/3own`
})!;
const document = (extra: Record<string, unknown> = {}) => ({
	$type: 'site.standard.document',
	site: site('3pub'),
	path: '/3doc',
	title: 'A post',
	publishedAt: '2026-12-01T10:00:00.000Z',
	content: { $type: 'pub.leaflet.content', pages: [] },
	...extra
});

describe('posts', () => {
	it('reads a post made elsewhere, with its address on its own site', () => {
		expect(blogPost(did, '3doc', document(), leaflet)).toMatchObject({
			did,
			rkey: '3doc',
			title: 'A post',
			url: 'https://alice.leaflet.pub/3doc',
			publicationName: 'Notes',
			elsewhere: true,
			readable: true,
			labels: []
		});
	});

	it('reads a post written on atmo.blog', () => {
		const post = blogPost(
			did,
			'3doc',
			document({
				site: site('3own'),
				// Older records name no path: it is the one atmo.blog always had.
				path: undefined,
				content: { $type: 'blog.atmo.content.markdown', text: 'Hi' }
			}),
			own
		);
		// Its address is its publication's plus the document's path, as atmo.blog has it now.
		expect(post).toMatchObject({
			url: `https://atmo.blog/profile/${did}/publication/3own/article/3doc`,
			elsewhere: false,
			readable: true
		});
		// A path the record names is used.
		const moved = blogPost(
			did,
			'3doc',
			document({
				site: site('3own'),
				path: '/article/3doc',
				content: { $type: 'blog.atmo.content.markdown', text: 'Hi' }
			}),
			own
		);
		expect(moved?.url).toBe(`https://atmo.blog/profile/${did}/publication/3own/article/3doc`);
		// Not Markdown: atmo.blog has no page for it either.
		expect(blogPost(did, '3doc', document({ site: site('3own') }), own)).toBeNull();
	});

	it('takes a record from a listing, which carries no content, as readable until read', () => {
		const { content: _content, ...listed } = document();
		void _content;
		expect(blogPost(did, '3doc', listed, leaflet)?.readable).toBe(false);
		expect(blogPost(did, '3doc', listed, leaflet, undefined, { listing: true })).toMatchObject({
			readable: true,
			url: 'https://alice.leaflet.pub/3doc'
		});
		const { content: _own, ...mine } = document({ site: site('3own'), path: '/article/3doc' });
		void _own;
		expect(blogPost(did, '3doc', mine, own, undefined, { listing: true })).toMatchObject({
			readable: true,
			elsewhere: false,
			url: `https://atmo.blog/profile/${did}/publication/3own/article/3doc`
		});
		// With its content, a listing changes nothing.
		expect(
			blogPost(
				did,
				'3doc',
				document({ content: { $type: 'org.wordpress.html' } }),
				leaflet,
				undefined,
				{
					listing: true
				}
			)?.readable
		).toBe(false);
	});

	it('lists a post in a format it cannot show, to be read on its site', () => {
		const post = blogPost(
			did,
			'3doc',
			document({ content: { $type: 'org.wordpress.html' } }),
			leaflet
		);
		expect(post?.readable).toBe(false);
		expect(blogPost(did, '3doc', document({ content: undefined }), leaflet)?.readable).toBe(false);
	});

	it('is not a post outside its author’s publication', () => {
		// A mirrored web page: `site` is a plain address.
		expect(blogPost(did, '3doc', document({ site: 'https://news.example' }), leaflet)).toBeNull();
		// Another account's publication, and another of the author's.
		expect(
			blogPost(
				did,
				'3doc',
				document({ site: 'at://did:plc:bob/site.standard.publication/3pub' }),
				leaflet
			)
		).toBeNull();
		expect(blogPost(did, '3doc', document({ site: site('3other') }), leaflet)).toBeNull();
		expect(blogPost(did, '3doc', document({ title: '' }), leaflet)).toBeNull();
		expect(blogPost(did, '3doc', null, leaflet)).toBeNull();
	});

	it('leaves out Blento’s page records, which are not blogs', () => {
		expect(
			publicationOf(did, 'blento.self', { name: 'Page', url: 'https://blento.app/alice' })
		).toBeNull();
		expect(publicationOf(did, '3pub', { name: 'Notes', url: 'javascript:alert(1)' })).toBeNull();
	});

	it('carries what the author declared about the post and its publication', () => {
		const labels = (...values: string[]) => ({
			$type: 'com.atproto.label.defs#selfLabels',
			values: values.map((val) => ({ val }))
		});
		const post = blogPost(did, '3doc', document({ labels: labels('Porn') }), leaflet, {
			labels: labels('!warn', 'porn')
		});
		expect(post?.labels.sort()).toEqual(['!warn', 'porn']);
		expect(selfLabels({ labels: { $type: 'something.else', values: [{ val: 'porn' }] } })).toEqual(
			[]
		);
		expect(selfLabels({ labels: { values: 'porn' } })).toEqual([]);
	});

	it('names exactly the formats the renderer reads', () => {
		expect([...READABLE_FORMATS].sort()).toEqual(
			[
				...new Set([
					LEAFLET_CONTENT,
					LEAFLET_DOCUMENT_FORMAT,
					PCKT_CONTENT,
					OFFPRINT_CONTENT,
					...STRUCTURED_BLOCK_FORMATS
				])
			].sort()
		);
		for (const $type of [
			'pub.leaflet.content',
			'blog.pckt.content',
			'app.offprint.content',
			'at.markpub.markdown',
			'site.standard.content.markdown'
		])
			expect(readableElsewhere({ content: { $type } })).toBe(true);
		expect(readableElsewhere({ content: { $type: 'org.wordpress.html' } })).toBe(false);
		expect(readableElsewhere({ content: 'text' })).toBe(false);
		expect(readableElsewhere(null)).toBe(false);
	});
});

describe('labels', () => {
	it('warns, hides or lets through', () => {
		expect(labelGate([])).toEqual({ action: 'allow', reasons: [] });
		expect(labelGate(['unknown'])).toEqual({ action: 'allow', reasons: [] });
		expect(labelGate(['porn', 'gore', 'graphic-media'])).toEqual({
			action: 'warn',
			reasons: ['Adult content', 'Graphic media']
		});
		expect(labelGate(['porn', '!hide']).action).toBe('hide');
	});
});

describe('what lists for everyone leave out', () => {
	it('leaves out what atmo.blog leaves out of its lists, beyond what only warns', () => {
		for (const label of ['porn', 'sexual', 'nudity', 'graphic-media', 'gore', '!warn', '!hide'])
			expect(unlisted([label])).toBe(true);
		expect(unlisted([])).toBe(false);
		expect(unlisted(['spoiler', 'something-else'])).toBe(false);
	});

	it('knows a bridged account by its server or its handle', () => {
		expect(isBridged('someone.example', 'https://atproto.brid.gy')).toBe(true);
		expect(isBridged('someone.example', 'https://atproto.brid.gy/')).toBe(true);
		expect(isBridged('example.com.web.brid.gy', 'https://pds.example')).toBe(true);
		expect(isBridged('BRID.GY', undefined)).toBe(true);
		expect(isBridged('alice.test', 'https://pds.example')).toBe(false);
		expect(isBridged('notbrid.gy', 'https://pds.example')).toBe(false);
		expect(isBridged(undefined, undefined)).toBe(false);
	});
});

describe('where a post opens', () => {
	it('treats a missing or unknown setting of the author as leaving it to readers', () => {
		expect(parseInline(undefined)).toBe('readers');
		expect(parseInline('everywhere')).toBe('readers');
		expect(parseInline('here')).toBe('here');
		expect(parseInline('all')).toBe('all');
	});

	const made = { readable: true, elsewhere: true };
	const written = { readable: true, elsewhere: false };

	it('follows the reader’s choice for posts the reader can show', () => {
		expect(opensHere(made, 'here')).toBe(true);
		expect(opensHere(made, 'site')).toBe(false);
		expect(opensHere({ ...made, readable: false }, 'here')).toBe(false);
	});

	it('never shows the text of an author who opted out', () => {
		expect(showsText(made, 'here')).toBe(false);
		expect(showsText(made, 'readers')).toBe(true);
		expect(showsText(made, 'all')).toBe(true);
		expect(showsText({ ...made, readable: false }, 'all')).toBe(false);
		expect(opensHere(made, 'here', 'here')).toBe(false);
		expect(opensHere(made, 'here', 'all')).toBe(true);
		// The setting is about posts made elsewhere: atmo.blog shows its own regardless.
		expect(showsText(written, 'here')).toBe(true);
		expect(opensHere(written, 'here', 'here')).toBe(true);
	});
});

describe('ranking', () => {
	it('fades with age as atmo.blog’s does', () => {
		expect(hotScore(3, 0)).toBeGreaterThan(hotScore(3, 2));
		expect(hotScore(8, 7)).toBeCloseTo(hotScore(1, 0.25), 0);
		// A date in the future counts as now.
		expect(hotScore(1, -5)).toBe(hotScore(1, 0));
	});
});
