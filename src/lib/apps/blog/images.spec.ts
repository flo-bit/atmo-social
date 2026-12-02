import { describe, expect, it } from 'vitest';
import { parseArticleText } from '@atmo-dev/kit/articles-data';
import {
	COLUMN_SIZES,
	blobImage,
	dimensions,
	externalImage,
	firstImage,
	imageKey,
	intrinsic
} from './images.js';

const did = 'did:plc:abc';
const cid = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
const cdn = (preset: string, format: string) =>
	`https://cdn.bsky.app/img/${preset}/plain/${did}/${cid}@${format}`;

describe('image sizes', () => {
	it('knows a size only when both sides are positive numbers', () => {
		expect(dimensions({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
		expect(dimensions({ width: 800 })).toBeUndefined();
		expect(dimensions({ width: 0, height: 600 })).toBeUndefined();
		expect(dimensions({ width: '800', height: 600 })).toBeUndefined();
		expect(dimensions({ width: Infinity, height: 1 })).toBeUndefined();
		expect(dimensions(null)).toBeUndefined();
	});

	it('scales a bare ratio up to whole pixels, and leaves real sizes alone', () => {
		expect(intrinsic({ width: 4, height: 3 })).toEqual({ width: 1000, height: 750 });
		expect(intrinsic({ width: 16, height: 9 })).toEqual({ width: 1000, height: 563 });
		expect(intrinsic({ width: 1600, height: 900 })).toEqual({ width: 1600, height: 900 });
		expect(intrinsic({ width: 800.4, height: 600 })).toEqual({ width: 800, height: 600 });
		expect(intrinsic(undefined)).toBeUndefined();
	});
});

describe('uploaded images', () => {
	const thumbnail = cdn('feed_thumbnail', 'webp');
	const full = cdn('feed_fullsize', 'webp');

	it('load as WebP thumbnails, with the original for sharp screens, and their size', () => {
		expect(blobImage(did, cid, { width: 1600, height: 900 })).toEqual({
			src: thumbnail,
			srcset: `${thumbnail} 1000w, ${full} 1600w`,
			sizes: COLUMN_SIZES,
			width: 1600,
			height: 900
		});
	});

	it('describe the thumbnail of a tall image by its real width', () => {
		// 1000px on the long side: 500px wide.
		expect(blobImage(did, cid, { width: 1000, height: 2000 }).srcset).toBe(
			`${thumbnail} 500w, ${full} 1000w`
		);
	});

	it('are only the thumbnail when the original is no larger, too large, or of unknown size', () => {
		expect(blobImage(did, cid, { width: 640, height: 480 })).toEqual({
			src: thumbnail,
			width: 640,
			height: 480
		});
		// The original would be heavy.
		expect(blobImage(did, cid, { width: 3000, height: 1000 })).toEqual({
			src: thumbnail,
			width: 3000,
			height: 1000
		});
		// Only proportions: the space is kept, but candidates' widths are not known.
		expect(blobImage(did, cid, { width: 4, height: 3 })).toEqual({
			src: thumbnail,
			width: 1000,
			height: 750
		});
		expect(blobImage(did, cid, undefined, { loading: 'eager', fetchpriority: 'high' })).toEqual({
			src: thumbnail,
			loading: 'eager',
			fetchpriority: 'high'
		});
	});
});

describe('images of posts made elsewhere', () => {
	it('rewrites the renderer’s full-size PNG on the CDN', () => {
		const src = `https://cdn.bsky.app/img/feed_fullsize/plain/${encodeURIComponent(did)}/${cid}@png`;
		expect(imageKey(src)).toBe(cid);
		expect(externalImage(src, { width: 2000, height: 1290 }, { sizes: '50vw' })).toEqual({
			src: cdn('feed_thumbnail', 'webp'),
			srcset: `${cdn('feed_thumbnail', 'webp')} 1000w, ${cdn('feed_fullsize', 'webp')} 2000w`,
			sizes: '50vw',
			width: 2000,
			height: 1290
		});
	});

	it('leaves images on other sites where they are, with their size', () => {
		const src = 'https://example.com/a.jpg';
		expect(imageKey(src)).toBe(src);
		expect(externalImage(src, { width: 800, height: 600 })).toEqual({
			src,
			width: 800,
			height: 600
		});
		expect(externalImage(src, undefined)).toEqual({ src });
	});

	it('leaves CDN addresses alone that the renderer did not make', () => {
		for (const src of [
			`https://cdn.bsky.app/img/feed_fullsize/plain/not-a-did/${cid}@png`,
			`https://cdn.bsky.app/img/feed_fullsize/plain/${did}/NOT_A_CID@png`,
			`https://cdn.bsky.app/img/feed_fullsize/plain/%E0%A4%A/${cid}@png`
		])
			expect(externalImage(src, undefined).src).toBe(src);
	});
});

describe('the first image of a post written here', () => {
	const image = `cid:${cid}`;
	it('is the lead when it comes within the first blocks', () => {
		expect(firstImage(parseArticleText(`![A](${image})\n\nText`))).toBe(image);
		expect(firstImage(parseArticleText(`One\n\nTwo\n\n![A](${image})`))).toBe(image);
	});
	it('is not when it comes later, or there is none', () => {
		expect(firstImage(parseArticleText(`One\n\nTwo\n\nThree\n\n![A](${image})`))).toBeUndefined();
		expect(firstImage(parseArticleText('Text'))).toBeUndefined();
		expect(firstImage(undefined)).toBeUndefined();
	});
});
