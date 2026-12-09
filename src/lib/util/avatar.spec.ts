import { describe, expect, it } from 'vitest';
import { avatarThumb, thumbSearch } from './avatar.js';

const full = 'https://cdn.bsky.app/img/avatar/plain/did:plc:abc/bafkrei123@jpeg';
const thumb = 'https://cdn.bsky.app/img/avatar_thumbnail/plain/did:plc:abc/bafkrei123@jpeg';

describe('avatarThumb', () => {
	it('uses the thumbnail of Bluesky CDN avatars', () => {
		expect(avatarThumb(full)).toBe(thumb);
		expect(avatarThumb(thumb)).toBe(thumb);
	});
	it('leaves other pictures alone', () => {
		for (const src of [
			undefined,
			'',
			'blob:https://atmo.social/1234',
			'data:image/png;base64,AAAA',
			'https://cdn.example.com/img/avatar/plain/x@jpeg',
			'https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/x@jpeg',
			'https://cdn.bsky.app/img/banner/plain/did:plc:abc/x@jpeg'
		])
			expect(avatarThumb(src)).toBe(src);
	});
	it('wraps an account search', async () => {
		const search = thumbSearch(async () => [
			{ did: 'did:plc:abc', handle: 'a.test', avatar: full }
		]);
		expect((await search('a', new AbortController().signal))[0].avatar).toBe(thumb);
	});
});
