import { describe, expect, it } from 'vitest';
import { photoKey, readableUrl } from './source.js';

const did = 'did:plc:z72i7hdynmk6r22z27h6tvur';
const cid = 'bafkreiau3zyexluy3ri4q4az2fiiagzsmn5x4drfv2pttv7z4bzxd7nopu';

describe('3D photo sources', () => {
	it('gives a post photo one key in both sizes', () => {
		const thumb = photoKey(`https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}@jpeg`);
		expect(thumb).toBe(`${did}/${cid}`);
		expect(photoKey(`https://cdn.bsky.app/img/feed_fullsize/plain/${did}/${cid}@jpeg`)).toBe(thumb);
		expect(photoKey(`https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}`)).toBe(thumb);
	});

	it('leaves out avatars, banners, other hosts and nothing', () => {
		for (const url of [
			`https://cdn.bsky.app/img/avatar/plain/${did}/${cid}@jpeg`,
			`https://cdn.bsky.app/img/banner/plain/${did}/${cid}@jpeg`,
			`https://cdn.example.com/img/feed_thumbnail/plain/${did}/${cid}@jpeg`,
			`https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}@jpeg?x=1`,
			'',
			undefined
		])
			expect(photoKey(url), url).toBeUndefined();
	});

	it('reads the pixels through this origin', () => {
		const url = `https://cdn.bsky.app/img/feed_fullsize/plain/${did}/${cid}@jpeg`;
		expect(readableUrl(url)).toBe(`/api/image?url=${encodeURIComponent(url)}`);
	});
});
