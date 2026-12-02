import type { SizedImage } from '@atmo-dev/kit/articles-data';
import type { RichTextDocument } from '@atmo-dev/kit/richtext';
import { blobCid } from '@standard-reader/renderer-core';

// Images in posts: where they load from, at what size, and the space they take before they load.
// Taken from atmo.blog (`src/lib/sized.ts`), which measures on its server what `measureImages`
// measures here.

const PRESETS = { thumbnail: 'feed_thumbnail', full: 'feed_fullsize', icon: 'avatar_thumbnail' };

/**
 * Where an uploaded image loads from: Bluesky's image CDN, which serves any account's image
 * blobs resized and cached. `thumbnail` is at most 1000px on its long side, `icon` 128px
 * square, `full` the original size.
 */
export const imageUrl = (did: string, cid: string, size: keyof typeof PRESETS = 'full') =>
	`https://cdn.bsky.app/img/${PRESETS[size]}/plain/${did}/${cid}@webp`;

/** An image's size in pixels, or at least its proportions. */
export type Dimensions = { width: number; height: number };

/** The widest an article's text column is shown (`max-w-2xl` less its padding), in CSS pixels. */
export const COLUMN_WIDTH = 672;
/** `sizes` for an image across the text column. */
export const COLUMN_SIZES = `(min-width: 720px) ${COLUMN_WIDTH}px, calc(100vw - 40px)`;
/** `sizes` for the cover, which is as wide as the column. */
export const COVER_SIZES = COLUMN_SIZES;
/** `sizes` for one image of a two-column grid. */
export const HALF_COLUMN_SIZES = `(min-width: 720px) ${COLUMN_WIDTH / 2 - 4}px, calc(50vw - 24px)`;

/**
 * Bluesky's image CDN serves `feed_thumbnail` at most 1000px on its long side, and
 * `feed_fullsize` at the original size, however large.
 */
const THUMBNAIL = 1000;
/** Originals wider than this are only offered as the thumbnail: the full one would be heavy. */
const FULLSIZE = 2000;

const BSKY_CDN = /^https:\/\/cdn\.bsky\.app\/img\/[a-z_]+\/plain\/([^/]+)\/([^/@]+)@[a-z]+$/;

/** Both sides positive and finite; otherwise nothing is known. */
export function dimensions(value: unknown): Dimensions | undefined {
	const { width, height } = (value ?? {}) as { width?: unknown; height?: unknown };
	return typeof width === 'number' &&
		typeof height === 'number' &&
		Number.isFinite(width) &&
		Number.isFinite(height) &&
		width > 0 &&
		height > 0
		? { width, height }
		: undefined;
}

/**
 * The `width` and `height` attributes for an image of this size or these proportions. Some
 * records hold only a ratio (`4` by `3`), so small numbers are scaled up: the browser uses
 * them for the proportions either way, and real pixels for nothing else here.
 */
export function intrinsic(size: Dimensions | undefined): Dimensions | undefined {
	if (!size) return undefined;
	const scale = Math.max(size.width, size.height) < 100 ? 1000 / size.width : 1;
	const width = Math.round(size.width * scale);
	const height = Math.round(size.height * scale);
	return width > 0 && height > 0 ? { width, height } : undefined;
}

/** A size in real pixels, not only proportions (some records hold `4` by `3`). */
const pixels = (size: Dimensions | undefined) =>
	size && Math.max(size.width, size.height) >= 100 ? size : undefined;

/**
 * An uploaded image (a blob of `did`) at the sizes it is shown at: Bluesky's CDN, WebP (which
 * keeps transparency). The thumbnail (1000px on the long side) for most screens, and the
 * original for sharp ones when it is larger but not too large. Without its real size, only the
 * thumbnail: the candidates' widths could not be given.
 */
export function blobImage(
	did: string,
	cid: string,
	size: Dimensions | undefined,
	options: Pick<SizedImage, 'sizes' | 'loading' | 'fetchpriority'> = {}
): SizedImage {
	const thumbnail = imageUrl(did, cid, 'thumbnail');
	const real = pixels(size);
	const thumbnailWidth = real
		? Math.round(real.width * Math.min(1, THUMBNAIL / Math.max(real.width, real.height)))
		: 0;
	const full = real && real.width > thumbnailWidth && real.width <= FULLSIZE;
	return {
		src: thumbnail,
		...(full
			? {
					srcset: `${thumbnail} ${thumbnailWidth}w, ${imageUrl(did, cid, 'full')} ${Math.round(real.width)}w`,
					sizes: options.sizes ?? COLUMN_SIZES
				}
			: {}),
		...intrinsic(size),
		...(options.loading ? { loading: options.loading } : {}),
		...(options.fetchpriority ? { fetchpriority: options.fetchpriority } : {})
	};
}

/**
 * The renderer's address for an image of a post made elsewhere, rewritten to the sizes it is
 * shown at when it is an uploaded image on Bluesky's CDN (which the renderer asks for at full
 * size, as PNG). Images on other sites are left where they are.
 */
export function externalImage(
	src: string,
	size: Dimensions | undefined,
	options: Pick<SizedImage, 'sizes' | 'loading' | 'fetchpriority'> = {}
): SizedImage {
	const match = BSKY_CDN.exec(src);
	if (match) {
		try {
			const did = decodeURIComponent(match[1]);
			const cid = decodeURIComponent(match[2]);
			if (/^did:[a-z]+:[A-Za-z0-9._:%-]+$/.test(did) && /^[a-z2-7]{20,200}$/.test(cid))
				return blobImage(did, cid, size, options);
		} catch {
			// Not an address the renderer made: left as it is.
		}
	}
	return {
		src,
		...intrinsic(size),
		...(options.loading ? { loading: options.loading } : {}),
		...(options.fetchpriority ? { fetchpriority: options.fetchpriority } : {})
	};
}

/** The CID of a blob ref however it was decoded, or nothing. */
export const cidOf = (blob: unknown) => blobCid(blob as Parameters<typeof blobCid>[0]) ?? undefined;

/** What an image's size is kept under: its CID when it is on Bluesky's CDN, else its address. */
export function imageKey(src: string): string {
	const match = BSKY_CDN.exec(src);
	if (!match) return src;
	try {
		return decodeURIComponent(match[2]);
	} catch {
		return src;
	}
}

/**
 * The address of a post's first image when it comes before much else (within the first few
 * blocks), so that it can load first; otherwise nothing.
 */
export function firstImage(content: RichTextDocument | undefined, within = 3): string | undefined {
	for (const block of content?.children.slice(0, within) ?? []) {
		if (block.type === 'image') return block.url;
		if (block.type === 'paragraph') {
			const image = (block.children as { type: string; url?: string }[]).find(
				(child) => child.type === 'image'
			);
			if (image?.url) return image.url;
		}
	}
	return undefined;
}

/** At most this many images are measured for a post, the first ones in it. */
export const MEASURE_LIMIT = 24;

/**
 * The proportions of uploaded images whose record gives none, so that their space is kept:
 * each starts loading (the thumbnail the page shows anyway) and is asked for its size as soon
 * as its header has arrived. Those not known within `budget` are left out. Browser only.
 * The thumbnail is at most 1000px, so only it is offered for these images, not the original.
 */
export async function measureImages(
	did: string,
	cids: readonly string[],
	budget = 1500
): Promise<Record<string, Dimensions>> {
	const sizes: Record<string, Dimensions> = {};
	if (typeof Image === 'undefined') return sizes;
	const deadline = Date.now() + budget;
	await Promise.all(
		[...new Set(cids)].slice(0, MEASURE_LIMIT).map(
			(cid) =>
				new Promise<void>((resolve) => {
					const image = new Image();
					// The size is known long before the image is.
					const timer = setInterval(() => {
						if (image.naturalWidth || Date.now() > deadline) done();
					}, 25);
					const done = () => {
						clearInterval(timer);
						const size = dimensions({ width: image.naturalWidth, height: image.naturalHeight });
						if (size) sizes[cid] = size;
						resolve();
					};
					image.onload = image.onerror = done;
					image.src = imageUrl(did, cid, 'thumbnail');
				})
		)
	);
	return sizes;
}
