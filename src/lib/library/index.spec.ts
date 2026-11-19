import { describe, expect, it } from 'vitest';
import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { IMAGES, REPLY, toDoc, type Doc } from './doc.js';
import { Index } from './index.js';
import { compile, entryOf } from './query.js';

const ME = 'did:plc:me';
const doc = (id: string, text: string, more: Partial<Doc> = {}): Doc => ({
	uri: `at://did:plc:a/app.bsky.feed.post/${id}`,
	did: 'did:plc:a',
	handle: 'alice.test',
	text,
	flags: 0,
	created: Date.parse('2026-06-01T00:00:00Z'),
	...more
});
const uri = (id: string) => `at://did:plc:a/app.bsky.feed.post/${id}`;
const matches = (query: string, value: Doc, following?: Set<string>) =>
	compile(query, ME, () => following)?.(entryOf(value)) ?? true;

describe('toDoc', () => {
	it('keeps what a post shows and what filters ask about', () => {
		const post = {
			uri: uri('1'),
			cid: 'cid',
			author: { did: 'did:plc:a', handle: 'Alice.Test', displayName: 'Alice' },
			indexedAt: '2026-06-02T00:00:00Z',
			record: {
				text: 'Look at #Bread by @bob.test https://www.example.com/x',
				createdAt: '2026-06-01T00:00:00Z',
				langs: ['en'],
				reply: { parent: {}, root: {} },
				facets: [
					{ features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'Bread' }] },
					{ features: [{ $type: 'app.bsky.richtext.facet#mention', did: 'did:plc:bob' }] },
					{
						features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://www.example.com/x' }]
					}
				]
			},
			embed: {
				$type: 'app.bsky.embed.recordWithMedia#view',
				media: { $type: 'app.bsky.embed.images#view', images: [{ alt: 'a sourdough loaf' }] },
				record: { record: { value: { text: 'the quoted words' } } }
			}
		} as unknown as AppBskyFeedDefs.PostView;
		expect(toDoc(post)).toEqual({
			uri: uri('1'),
			did: 'did:plc:a',
			handle: 'alice.test',
			name: 'Alice',
			text: 'Look at #Bread by @bob.test https://www.example.com/x',
			alt: 'a sourdough loaf',
			quote: 'the quoted words',
			langs: ['en'],
			tags: ['bread'],
			mentions: ['did:plc:bob'],
			domains: ['example.com'],
			flags: IMAGES | REPLY,
			created: Date.parse('2026-06-01T00:00:00Z')
		});
	});

	it('reads a link card', () => {
		const post = {
			uri: uri('2'),
			author: { did: 'did:plc:a', handle: 'alice.test' },
			indexedAt: '2026-06-02T00:00:00Z',
			record: { text: '' },
			embed: {
				$type: 'app.bsky.embed.external#view',
				external: { uri: 'https://blog.example.org/p', title: 'Title', description: 'About it' }
			}
		} as unknown as AppBskyFeedDefs.PostView;
		const read = toDoc(post);
		expect(read.card).toBe('Title\nAbout it');
		expect(read.domains).toEqual(['blog.example.org']);
		expect(read.created).toBe(Date.parse('2026-06-02T00:00:00Z'));
	});
});

describe('compile', () => {
	it('asks for everything when the query is empty', () => {
		expect(compile('  ', ME)).toBeNull();
	});

	it('finds words by their beginning, in any part of the post', () => {
		const value = doc('1', 'Baking Café bread', { alt: 'a crusty loaf', card: 'Recipes' });
		expect(matches('bak', value)).toBe(true);
		expect(matches('cafe LOAF recipes', value)).toBe(true);
		expect(matches('read', value)).toBe(false);
		expect(matches('alice', value)).toBe(true);
	});

	it('matches phrases exactly and leaves out excluded words', () => {
		const value = doc('1', 'a very good bread recipe');
		expect(matches('"good bread"', value)).toBe(true);
		expect(matches('"bread good"', value)).toBe(false);
		expect(matches('bread -recipe', value)).toBe(false);
		expect(matches('bread -cake', value)).toBe(true);
	});

	it('finds text in scripts written without spaces', () => {
		expect(matches('京都', doc('1', '今日は京都に行きました'))).toBe(true);
	});

	it('applies filters', () => {
		const value = doc('1', 'hello', {
			flags: IMAGES,
			langs: ['en-US'],
			tags: ['bread'],
			domains: ['blog.example.org'],
			mentions: ['did:plc:bob']
		});
		expect(matches('from:alice.test', value)).toBe(true);
		expect(matches('from:did:plc:a', value)).toBe(true);
		expect(matches('-from:alice.test', value)).toBe(false);
		expect(matches('from:me', value)).toBe(false);
		expect(matches('has:media', value)).toBe(true);
		expect(matches('has:video', value)).toBe(false);
		expect(matches('-has:video', value)).toBe(true);
		expect(matches('-has:media', value)).toBe(false);
		expect(matches('-is:reply', value)).toBe(true);
		expect(matches('lang:en', value)).toBe(true);
		expect(matches('lang:de', value)).toBe(false);
		expect(matches('#Bread', value)).toBe(true);
		expect(matches('-#bread', value)).toBe(false);
		expect(matches('domain:example.org', value)).toBe(true);
		expect(matches('domain:ample.org', value)).toBe(false);
		expect(matches('mentions:did:plc:bob', value)).toBe(true);
		expect(matches('since:2026-06-01', value)).toBe(true);
		expect(matches('since:2026-07-01', value)).toBe(false);
		expect(matches('until:2026-05-01', value)).toBe(false);
		expect(matches('from:following', value, new Set(['did:plc:a']))).toBe(true);
		expect(matches('from:following', value, new Set())).toBe(false);
	});
});

describe('Index', () => {
	const filled = () => {
		const index = new Index();
		index.apply({
			docs: [doc('a', 'apple pie'), doc('c', 'cherry pie')],
			refs: [
				{ source: 'likes', uri: uri('a'), at: 100 },
				{ source: 'likes', uri: uri('b'), at: 300 },
				{ source: 'likes', uri: uri('c'), at: 200 },
				{ source: 'reposts', uri: uri('a'), at: 50 }
			]
		});
		return index;
	};
	const ids = (uris: string[]) => uris.map((each) => each.split('/').at(-1));

	it('lists a collection newest first, fetched or not, page by page', () => {
		const index = filled();
		const first = index.page('likes', null, undefined, 2);
		expect(ids(first.uris)).toEqual(['b', 'c']);
		expect(first.done).toBe(false);
		const second = index.page('likes', null, first.cursor, 2);
		expect(ids(second.uris)).toEqual(['a']);
		expect(second.done).toBe(true);
		expect(ids(index.page('reposts', null, undefined, 5).uris)).toEqual(['a']);
	});

	it('searches only what has been fetched, and continues past additions', () => {
		const index = filled();
		const test = compile('pie');
		const first = index.page('likes', test, undefined, 1);
		expect(ids(first.uris)).toEqual(['c']);
		index.apply({ docs: [doc('b', 'blueberry pie')] });
		expect(ids(index.page('likes', test, first.cursor, 5).uris)).toEqual(['a']);
		expect(ids(index.page('likes', test, undefined, 5).uris)).toEqual(['b', 'c', 'a']);
	});

	it('waits at a post still to be fetched, and goes on once it is there', () => {
		const index = filled();
		const test = compile('pie');
		const held = index.page('likes', test, undefined, 5, true);
		expect(held).toEqual({ uris: [], cursor: undefined, done: false });
		index.apply({ docs: [doc('b', 'no match')] });
		const next = index.page('likes', test, held.cursor, 5, true);
		expect(ids(next.uris)).toEqual(['c', 'a']);
		expect(next.done).toBe(true);
	});

	it('knows what is still to fetch, and leaves posts that are gone', () => {
		const index = filled();
		expect(ids(index.missing(1000))).toEqual(['b']);
		expect(index.counts().likes).toEqual({ total: 3, indexed: 2 });
		index.apply({ gone: [[uri('b'), 1000]] });
		expect(index.missing(2000)).toEqual([]);
		expect(index.counts().likes).toEqual({ total: 2, indexed: 2 });
		expect(ids(index.page('likes', null, undefined, 5).uris)).toEqual(['c', 'a']);
		// Asked for again after a month.
		expect(ids(index.missing(1000 + 31 * 24 * 3600_000))).toEqual(['b']);
	});

	it('follows a newer copy of the account, keeping what changed here since', () => {
		const index = filled();
		const hour = 3600_000;
		const taken = 10 * hour;
		// Liked here after the copy was taken, and unliked here too.
		index.apply({
			refs: [
				{ source: 'likes', uri: uri('new'), at: taken + 1 },
				{ source: 'likes', uri: uri('c'), at: 200, off: taken + 2 }
			]
		});
		expect(ids(index.page('likes', null, undefined, 9).uris)).toEqual(['new', 'b', 'a']);
		const listed = [
			{ uri: uri('c'), at: 200 },
			{ uri: uri('b'), at: 300 },
			{ uri: uri('d'), at: 400 }
		];
		const change = index.diff('likes', listed, taken);
		expect(change.refs).toEqual([{ source: 'likes', uri: uri('d'), at: 400 }]);
		expect(change.dropRefs).toEqual([['likes', uri('a')]]);
		index.apply(change);
		expect(ids(index.page('likes', null, undefined, 9).uris)).toEqual(['new', 'd', 'b']);
		// Once the copy has caught up, it is believed again.
		const later = index.diff('likes', listed, taken + hour);
		expect(later.refs).toEqual([{ source: 'likes', uri: uri('c'), at: 200 }]);
		expect(later.dropRefs).toEqual([['likes', uri('new')]]);
	});

	it('drops what a complete listing no longer contains', () => {
		const index = filled();
		const change = index.unlisted('likes', new Set([uri('b')]), 3600_000);
		expect(change.dropRefs).toEqual([
			['likes', uri('c')],
			['likes', uri('a')]
		]);
	});
});
