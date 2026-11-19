import { resolveDid } from '#lib/api.js';
import { repoRecords, type RepoRecord } from '#lib/pages/data.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';

// Grain's own API cannot be read from a browser, so galleries are put together from the
// account's repository: a gallery, its photos, and the items that place one in the other.
export const GALLERY = 'social.grain.gallery';
const ITEM = 'social.grain.gallery.item';
const PHOTO = 'social.grain.photo';

type GalleryRecord = {
	title?: string;
	description?: string;
	createdAt?: string;
	address?: { name?: string; locality?: string; region?: string; country?: string };
	labels?: { values?: { val?: string }[] };
};
type ItemRecord = { gallery?: string; item?: string; position?: number };
type PhotoRecord = {
	alt?: string;
	photo?: { ref?: { $link?: string } };
	aspectRatio?: { width: number; height: number };
};

export type GrainPhoto = {
	thumb: string;
	fullsize: string;
	alt?: string;
	aspectRatio?: { width: number; height: number };
};
export type GrainGallery = {
	uri: string;
	/** Its page on grain.social. */
	url: string;
	title: string;
	description?: string;
	createdAt?: string;
	place?: string;
	/** Marked sensitive by its author. */
	warning: boolean;
	photos: GrainPhoto[];
};

/** Galleries with their photos in order, newest gallery first; empty ones are left out. */
export function joinGalleries(
	did: string,
	galleries: RepoRecord<GalleryRecord>[],
	items: RepoRecord<ItemRecord>[],
	photos: RepoRecord<PhotoRecord>[]
): GrainGallery[] {
	const image = (size: string, cid: string) =>
		`https://cdn.bsky.app/img/${size}/plain/${did}/${cid}@jpeg`;
	const byUri = new Map(photos.map((photo) => [photo.uri, photo.value]));
	const placed = new Map<string, { position: number; photo: GrainPhoto }[]>();
	for (const { value } of items) {
		const photo = value.item ? byUri.get(value.item) : undefined;
		const cid = photo?.photo?.ref?.$link;
		if (!value.gallery || !photo || !cid) continue;
		const list = placed.get(value.gallery) ?? [];
		list.push({
			position: value.position ?? 0,
			photo: {
				thumb: image('feed_thumbnail', cid),
				fullsize: image('feed_fullsize', cid),
				alt: photo.alt || undefined,
				aspectRatio: photo.aspectRatio
			}
		});
		placed.set(value.gallery, list);
	}
	return galleries
		.flatMap(({ uri, value }) => {
			const found = placed.get(uri);
			if (!found) return [];
			const { name, locality, region, country } = value.address ?? {};
			return [
				{
					uri,
					url: `https://grain.social/profile/${did}/gallery/${uri.split('/').pop()}`,
					title: value.title || 'Untitled',
					description: value.description || undefined,
					createdAt: value.createdAt,
					place:
						[...new Set([name, locality, region, country].filter(Boolean))].join(', ') || undefined,
					warning: !!value.labels?.values?.length,
					photos: found.sort((a, b) => a.position - b.position).map((entry) => entry.photo)
				}
			];
		})
		.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/** All of an account's galleries; the repository behind them is kept for the session. */
const loadGalleries = async (actor: string) => {
	const did = await resolveDid(actor.replace(/^@/, ''));
	const [galleries, items, photos] = await Promise.all([
		repoRecords<GalleryRecord>(did, GALLERY),
		repoRecords<ItemRecord>(did, ITEM, { max: 20_000 }),
		repoRecords<PhotoRecord>(did, PHOTO, { max: 20_000 })
	]);
	return joinGalleries(did, galleries, items, photos);
};

const PAGE = 30;

/** An account's galleries. They are read in one go and handed out a page at a time. */
export const galleryList = (did: string) =>
	pager(`grain:galleries:${did}`, () => {
		let all: Promise<GrainGallery[]> | undefined;
		return new Pager<GrainGallery>(
			async (cursor) => {
				all ??= loadGalleries(did);
				all.catch(() => (all = undefined));
				const from = Number(cursor ?? 0);
				const found = await all;
				return {
					items: found.slice(from, from + PAGE),
					cursor: from + PAGE < found.length ? String(from + PAGE) : undefined
				};
			},
			(gallery) => gallery.uri
		);
	});
