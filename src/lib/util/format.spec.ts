import { describe, expect, it } from 'vitest';
import { ago, compact } from './format.js';
import { localHref, parseAtUri, postHref, recordHref } from './uri.js';

describe('format', () => {
	it('formats relative time', () => {
		const now = Date.parse('2026-06-01T12:00:00Z');
		expect(ago('2026-06-01T11:59:30Z', now)).toBe('now');
		expect(ago('2026-06-01T11:15:00Z', now)).toBe('45m');
		expect(ago('2026-06-01T02:00:00Z', now)).toBe('10h');
		expect(ago('2026-05-29T12:00:00Z', now)).toBe('3d');
		expect(ago('not a date', now)).toBe('');
	});
	it('compacts counts', () => {
		expect(compact(950)).toBe('950');
		expect(compact(12345)).toBe('12.3K');
	});
});

describe('uri', () => {
	it('parses and routes record URIs', () => {
		expect(parseAtUri('at://did:plc:abc/app.bsky.feed.post/3k')).toEqual({
			repo: 'did:plc:abc',
			collection: 'app.bsky.feed.post',
			rkey: '3k'
		});
		expect(parseAtUri('https://example.com')).toBeNull();
		expect(
			postHref({
				uri: 'at://did:plc:abc/app.bsky.feed.post/3k',
				author: { did: 'did:plc:abc', handle: 'a.test' }
			})
		).toBe('/profile/a.test/post/3k');
		expect(
			postHref({
				uri: 'at://did:plc:abc/app.bsky.feed.post/3k',
				author: { did: 'did:plc:abc', handle: 'handle.invalid' }
			})
		).toBe('/profile/did%3Aplc%3Aabc/post/3k');
		expect(recordHref('at://did:plc:abc/app.bsky.graph.list/x')).toBe(
			'/profile/did%3Aplc%3Aabc/lists/x'
		);
	});
	it('keeps bsky.app links in the app', () => {
		expect(localHref('https://bsky.app/profile/a.test/post/3k')).toBe('/profile/a.test/post/3k');
		expect(localHref('https://bsky.app/about')).toBeUndefined();
		for (const app of ['blacksky.community', 'witchsky.app', 'mu.social'])
			expect(localHref(`https://${app}/profile/did:plc:a/post/3k`)).toBe(
				'/profile/did:plc:a/post/3k'
			);
		expect(localHref('https://example.com/profile/a')).toBeUndefined();
	});
});
