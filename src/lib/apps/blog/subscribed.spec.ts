import { describe, expect, it, vi } from 'vitest';
import { parsePrefs } from '#lib/state/prefs.js';
import type { BlogPost } from './records.js';
import { subscribedPosts, subscribedRefs } from './subscribed.js';

const options = { viewerDid: 'did:plc:me' as const, prefs: parsePrefs([]).moderation };
const uri = (name: string, rkey = '3pub') =>
	`at://did:plc:${name}/site.standard.publication/${rkey}`;
const author = (name: string, extra: Record<string, unknown> = {}) => ({
	did: `did:plc:${name}`,
	handle: `${name}.test`,
	displayName: name,
	labels: [],
	viewer: {},
	...extra
});
const post = (name: string, rkey: string, publishedAt: string): BlogPost => ({
	did: `did:plc:${name}`,
	rkey,
	publication: '3pub',
	title: `${name} ${rkey}`,
	publishedAt,
	url: `https://${name}.example/${rkey}`,
	publicationName: name,
	elsewhere: true,
	readable: true,
	labels: []
});
const known = (...list: ReturnType<typeof author>[]) =>
	vi.fn(async () => new Map(list.map((entry) => [entry.did, entry])));

describe('subscribedRefs', () => {
	it('reads publications named by DID, up to a limit', () => {
		expect(
			subscribedRefs([uri('a'), 'at://a.test/site.standard.publication/x', 'nonsense'])
		).toEqual([{ did: 'did:plc:a', rkey: '3pub' }]);
		expect(subscribedRefs([uri('a'), uri('b'), uri('c')], 2)).toHaveLength(2);
	});
});

describe('subscribedPosts', () => {
	it('lists the newest posts of each publication, newest first', async () => {
		const posts = vi.fn(async (did: string) =>
			did === 'did:plc:a'
				? [post('a', '1', '2026-11-01T00:00:00Z'), post('a', '2', '2026-11-20T00:00:00Z')]
				: [post('b', '1', '2026-11-10T00:00:00Z')]
		);
		const rows = await subscribedPosts([uri('a'), uri('b')], options, {
			authors: known(author('a'), author('b')),
			posts
		});
		expect(rows.map((row) => row.post.title)).toEqual(['a 2', 'b 1', 'a 1']);
		expect(rows[0]).toMatchObject({ handle: 'a.test', author: 'a', covered: false });
	});

	it('never asks the server of an author who is blocked, muted, hidden or not answered for', async () => {
		const posts = vi.fn(async (did: string) => [post(did.slice(8), '1', '2026-11-01T00:00:00Z')]);
		const rows = await subscribedPosts(
			[uri('fine'), uri('blocked'), uri('muted'), uri('hidden'), uri('gone')],
			options,
			{
				authors: known(
					author('fine'),
					author('blocked', { viewer: { blocking: 'at://did:plc:me/app.bsky.graph.block/b' } }),
					author('muted', { viewer: { muted: true } }),
					author('hidden', {
						labels: [
							{
								src: 'did:plc:ar7c4by46qjdydhdevvrndac',
								uri: 'did:plc:hidden',
								val: '!hide',
								cts: '2026-01-01T00:00:00Z'
							}
						]
					})
				),
				posts
			}
		);
		expect(posts.mock.calls.map(([did]) => did)).toEqual(['did:plc:fine']);
		expect(rows.map((row) => row.post.did)).toEqual(['did:plc:fine']);
	});

	it('lists nothing unchecked when authors cannot be looked up', async () => {
		const posts = vi.fn(async () => []);
		await expect(
			subscribedPosts([uri('a')], options, {
				authors: async () => {
					throw new Error('Down');
				},
				posts
			})
		).rejects.toThrow('Down');
		expect(posts).not.toHaveBeenCalled();
	});

	it('skips a publication that cannot be read, and fails only when none can', async () => {
		const posts = vi.fn(async (did: string) => {
			if (did === 'did:plc:a') throw new Error('Down');
			return [post('b', '1', '2026-11-10T00:00:00Z')];
		});
		const authors = known(author('a'), author('b'));
		expect(await subscribedPosts([uri('a'), uri('b')], options, { authors, posts })).toHaveLength(
			1
		);
		await expect(subscribedPosts([uri('a')], options, { authors, posts })).rejects.toThrow();
	});

	it('asks nothing without subscriptions', async () => {
		const authors = known();
		expect(await subscribedPosts([], options, { authors, posts: vi.fn() })).toEqual([]);
		expect(authors).not.toHaveBeenCalled();
	});
});
