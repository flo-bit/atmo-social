import { describe, expect, it } from 'vitest';
import { ago, compact } from './format.js';
import { localHref, parseAtUri, pastedHref, postHref, recordHref } from './uri.js';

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
		).toBe('/profile/did%3Aplc%3Aabc/post/3k');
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
	it('keeps only links to pages this app has', () => {
		const here = [
			'/profile/a.test',
			'/profile/a.test/',
			'/profile/a.test/post/3k',
			'/profile/a.test/post/3k/thread',
			'/profile/a.test/post/3k/liked-by',
			'/profile/a.test/post/3k/reposted-by',
			'/profile/a.test/post/3k/quotes',
			'/profile/a.test/feed/abc',
			'/profile/a.test/lists/abc',
			'/profile/a.test/followers',
			'/profile/a.test/follows',
			'/profile/a.test/known-followers',
			'/hashtag/protists',
			'/starter-pack/a.test/abc',
			'/search'
		];
		for (const path of here) expect(localHref(`https://bsky.app${path}`), path).toBe(path);
		expect(localHref('https://bsky.app/search?q=cats')).toBe('/search?q=cats');
		const elsewhere = [
			'/profile',
			'/profile/',
			'/hashtag',
			'/starter-pack',
			'/starter-pack/a.test',
			'/profile/a.test/lists',
			'/profile/a.test/feed',
			'/profile/a.test/post',
			'/profile/a.test/post/3k/nonsense',
			'/profile/a.test/blog/3k',
			'/settings',
			'/intent/compose',
			'/'
		];
		for (const path of elsewhere)
			expect(localHref(`https://bsky.app${path}`), path).toBeUndefined();
	});
	it('opens pasted DIDs, at:// URIs and links', () => {
		const did = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
		const enc = encodeURIComponent(did);
		expect(pastedHref(` ${did}\n`)).toBe(`/profile/${enc}`);
		expect(pastedHref('did:web:example.com')).toBe('/profile/did%3Aweb%3Aexample.com');
		expect(pastedHref(`at://${did}`)).toBe(`/profile/${enc}`);
		expect(pastedHref('at://alice.test/app.bsky.feed.post/3k')).toBe('/profile/alice.test/post/3k');
		expect(pastedHref(`at://${did}/app.bsky.graph.follow/3k`)).toBe(`/profile/${enc}`);
		expect(pastedHref(`at://${did}/community.lexicon.calendar.event/3k`)).toBe(
			`/profile/${enc}/event/3k`
		);
		expect(pastedHref(`at://${did}/site.standard.document/3k`)).toBe(`/profile/${enc}/blog/3k`);
		expect(pastedHref('https://bsky.app/profile/a.test/post/3k')).toBe('/profile/a.test/post/3k');
		expect(pastedHref('https://deer.social/profile/a.test')).toBe('/profile/a.test');
		expect(pastedHref(`https://pdsls.dev/at://${did}/app.bsky.feed.post/3k`)).toBe(
			`/profile/${enc}/post/3k`
		);
		expect(pastedHref('https://atmo.social/search?q=a', 'https://atmo.social')).toBe('/search?q=a');
		expect(pastedHref('hello world')).toBeUndefined();
		expect(pastedHref('did:plc:short')).toBeUndefined();
		expect(pastedHref('https://example.com/a')).toBeUndefined();
	});
});
