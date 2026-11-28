import { describe, expect, it } from 'vitest';
import { describeLocalFeed, matchesLocalFeed, normaliseLocalFeed } from './local-feeds.js';

type Item = Parameters<typeof matchesLocalFeed>[1];
const post = (record: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
	({ post: { uri: 'at://x', record, ...extra } }) as unknown as Item;
const feed = (rules: Record<string, unknown>) =>
	normaliseLocalFeed({ name: 'Test', sources: [{ type: 'following' }], ...rules });

describe('normaliseLocalFeed', () => {
	it('accepts a complete feed and tidies it', () => {
		const result = normaliseLocalFeed({
			name: '  Art  ',
			sources: [
				{ type: 'search', q: ' painting ' },
				{ type: 'feed', uri: 'at://did:plc:a/b/c' }
			],
			include: ['oil', ' '],
			media: 'images',
			languages: ['EN'],
			replies: false
		});
		expect(result.name).toBe('Art');
		expect(result.sources[0]).toEqual({ type: 'search', q: 'painting', sort: 'latest' });
		expect(result.include).toEqual(['oil']);
		expect(result.languages).toEqual(['en']);
		expect(result.replies).toBe(false);
		expect(result.reposts).toBeUndefined();
	});

	it('rejects feeds without a name, without sources or with unknown ones', () => {
		expect(() => normaliseLocalFeed({ sources: [{ type: 'following' }] })).toThrow(/name/);
		expect(() => normaliseLocalFeed({ name: 'A', sources: [] })).toThrow(/sources/);
		expect(() => normaliseLocalFeed({ name: 'A', sources: [{ type: 'rss' }] })).toThrow();
		expect(() =>
			normaliseLocalFeed({ name: 'A', sources: [{ type: 'feed', uri: 'x' }] })
		).toThrow();
		expect(() => feed({ media: 'gifs' })).toThrow(/media/);
	});

	it('keeps the weights of sources, up to ten of them', () => {
		const sources = Array.from({ length: 10 }, (_, i) => ({
			type: 'search',
			q: `q${i}`,
			weight: i
		}));
		const result = normaliseLocalFeed({ name: 'Mix', sources, first: true });
		expect(result.sources[0]).toEqual({ type: 'search', q: 'q0', sort: 'latest' });
		expect(result.sources[3]).toEqual({ type: 'search', q: 'q3', sort: 'latest', weight: 3 });
		expect(result.first).toBe(true);
		expect(() =>
			normaliseLocalFeed({ name: 'Mix', sources: [...sources, { type: 'following' }] })
		).toThrow(/sources/);
	});
});

describe('matchesLocalFeed', () => {
	it('matches whole words in text, image descriptions and link cards', () => {
		const rules = feed({ include: ['art'] });
		expect(matchesLocalFeed(rules, post({ text: 'New art today' }))).toBe(true);
		expect(matchesLocalFeed(rules, post({ text: 'A party today' }))).toBe(false);
		expect(
			matchesLocalFeed(
				rules,
				post(
					{ text: '' },
					{ embed: { $type: 'app.bsky.embed.images#view', images: [{ alt: 'Art!' }] } }
				)
			)
		).toBe(true);
		expect(
			matchesLocalFeed(
				rules,
				post(
					{ text: '' },
					{ embed: { $type: 'app.bsky.embed.external#view', external: { title: 'Modern art' } } }
				)
			)
		).toBe(true);
	});

	it('drops excluded words, replies, reposts and unpopular posts', () => {
		expect(matchesLocalFeed(feed({ exclude: ['spoiler'] }), post({ text: 'A spoiler' }))).toBe(
			false
		);
		expect(matchesLocalFeed(feed({ replies: false }), post({ text: 'a', reply: {} }))).toBe(false);
		expect(
			matchesLocalFeed(feed({ reposts: false }), {
				...post({ text: 'a' }),
				reason: { $type: 'app.bsky.feed.defs#reasonRepost' }
			} as unknown as Item)
		).toBe(false);
		expect(matchesLocalFeed(feed({ minLikes: 10 }), post({ text: 'a' }, { likeCount: 3 }))).toBe(
			false
		);
		expect(matchesLocalFeed(feed({ minLikes: 10 }), post({ text: 'a' }, { likeCount: 30 }))).toBe(
			true
		);
	});

	it('filters by media and language', () => {
		const images = { embed: { $type: 'app.bsky.embed.images#view', images: [] } };
		const video = {
			embed: {
				$type: 'app.bsky.embed.recordWithMedia#view',
				media: { $type: 'app.bsky.embed.video#view' }
			}
		};
		expect(matchesLocalFeed(feed({ media: 'images' }), post({ text: 'a' }, images))).toBe(true);
		expect(matchesLocalFeed(feed({ media: 'images' }), post({ text: 'a' }, video))).toBe(false);
		expect(matchesLocalFeed(feed({ media: 'any' }), post({ text: 'a' }, video))).toBe(true);
		expect(matchesLocalFeed(feed({ media: 'any' }), post({ text: 'a' }))).toBe(false);
		expect(
			matchesLocalFeed(feed({ languages: ['de'] }), post({ text: 'a', langs: ['de-AT'] }))
		).toBe(true);
		expect(matchesLocalFeed(feed({ languages: ['de'] }), post({ text: 'a', langs: ['en'] }))).toBe(
			false
		);
	});
});

describe('describeLocalFeed', () => {
	it('says what the feed shows', () => {
		expect(
			describeLocalFeed(
				normaliseLocalFeed({
					name: 'Art',
					sources: [{ type: 'search', q: 'painting' }, { type: 'following' }],
					media: 'images',
					replies: false
				})
			)
		).toBe('“painting” + Following · images only · no replies');
		expect(
			describeLocalFeed(
				normaliseLocalFeed({ name: 'Mix', sources: [{ type: 'feed', uri: 'at://a/b/c' }] }),
				{ 'at://a/b/c': 'Discover' }
			)
		).toBe('Discover');
	});
});
