import { describe, expect, it } from 'vitest';
import { avatarSrc, avatarThumb, thumbSearch } from './avatar.js';

const full = 'https://cdn.bsky.app/img/avatar/plain/did:plc:abc/bafkrei123';
const thumb = 'https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:abc/bafkrei123';

describe('Bluesky avatars', () => {
	it.each(['', '@jpeg', '@webp', '@png'])('keeps alpha at both sizes for %s', (suffix) => {
		const format = suffix === '@png' ? '@png' : '@webp';
		expect(avatarSrc(full + suffix)).toBe(full + format);
		expect(avatarSrc(thumb + suffix)).toBe(thumb + format);
		expect(avatarThumb(full + suffix)).toBe(thumb + format);
		expect(avatarThumb(thumb + suffix)).toBe(thumb + format);
	});
	it('leaves other pictures alone', () => {
		for (const src of [
			undefined,
			'',
			'blob:https://atmo.social/1234',
			'data:image/png;base64,AAAA',
			full.replace('cdn.bsky.app', 'cdn.example.com'),
			full.replace('/plain/', '/signed/'),
			full + '@jpeg?signature=abc',
			thumb + '#fragment',
			full + '/extra',
			full + '@jpeg@jpeg',
			full + '@gif',
			'https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/x@jpeg',
			'https://cdn.bsky.app/img/banner/plain/did:plc:abc/x@jpeg'
		]) {
			expect(avatarThumb(src)).toBe(src);
			expect(avatarSrc(src)).toBe(src);
		}
	});
	it('wraps an account search', async () => {
		const search = thumbSearch(async () => [
			{ did: 'did:plc:abc', handle: 'a.test', avatar: full }
		]);
		expect((await search('a', new AbortController().signal))[0].avatar).toBe(thumb + '@webp');
	});
});
