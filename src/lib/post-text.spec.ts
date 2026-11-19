import { describe, expect, it } from 'vitest';
import { withoutEmbedLink } from './post-text.js';

const bytes = (value: string) => new TextEncoder().encode(value).length;
const linked = (before: string, shown: string, uri: string, after = '') => ({
	text: before + shown + after,
	facets: [
		{
			index: { byteStart: bytes(before), byteEnd: bytes(before + shown) },
			features: [{ $type: 'app.bsky.richtext.facet#link', uri }]
		}
	]
});
const card = (uri: string) => ({ $type: 'app.bsky.embed.external#view', external: { uri } });
const quote = {
	$type: 'app.bsky.embed.record#view',
	record: {
		uri: 'at://did:plc:alice/app.bsky.feed.post/3abc',
		author: { did: 'did:plc:alice', handle: 'alice.test' }
	}
};
const text = (post: { text: string; facets: unknown }, embed: unknown) =>
	withoutEmbedLink(post.text, post.facets, embed);

describe('withoutEmbedLink', () => {
	it('drops a closing link that the card shows', () => {
		const post = linked('Wörth a read 🙂\n\n', 'example.com/a...', 'https://www.example.com/a/');
		expect(text(post, card('https://example.com/a'))).toEqual({
			text: 'Wörth a read 🙂',
			facets: []
		});
	});

	it('keeps a link to somewhere else, or one that is not last', () => {
		const other = linked('Read ', 'example.com/b', 'https://example.com/b');
		expect(text(other, card('https://example.com/a'))).toEqual(other);
		const middle = linked('Read ', 'example.com/a', 'https://example.com/a', ' today');
		expect(text(middle, card('https://example.com/a'))).toEqual(middle);
	});

	it('drops a link to the quoted post on any app, by handle or DID', () => {
		for (const uri of [
			'https://bsky.app/profile/alice.test/post/3abc',
			'https://blacksky.community/profile/did:plc:alice/post/3abc',
			'https://witchsky.app/profile/Alice.test/post/3abc/'
		])
			expect(text(linked('Look ', 'link', uri), quote).text).toBe('Look');
		const media = { $type: 'app.bsky.embed.recordWithMedia#view', record: quote, media: {} };
		expect(
			text(linked('', 'link', 'https://bsky.app/profile/alice.test/post/3abc'), media).text
		).toBe('');
	});

	it('keeps a link to another post', () => {
		const post = linked('Look ', 'link', 'https://bsky.app/profile/alice.test/post/other');
		expect(text(post, quote)).toEqual(post);
	});

	it('drops an address that was not marked as a link', () => {
		expect(
			withoutEmbedLink('Look https://example.com/a', undefined, card('https://example.com/a')).text
		).toBe('Look');
	});
});
