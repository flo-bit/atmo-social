import { resolveDid } from '#lib/api.js';
import { selfLabels } from '#lib/apps/blog/records.js';
import { pdsOf, repoRecords, type RepoRecord } from '#lib/pages/data.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import { parseAtUri } from '#lib/util/uri.js';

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
	/** Author-declared self-label values on the gallery record. */
	labels?: string[];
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
			const labels = selfLabels(value);
			return [
				{
					uri,
					url: `https://grain.social/profile/${did}/gallery/${uri.split('/').pop()}`,
					title: value.title || 'Untitled',
					description: value.description || undefined,
					createdAt: value.createdAt,
					place:
						[...new Set([name, locality, region, country].filter(Boolean))].join(', ') || undefined,
					warning: labels.length > 0,
					...(labels.length ? { labels } : {}),
					photos: found.sort((a, b) => a.position - b.position).map((entry) => entry.photo)
				}
			];
		})
		.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

const CONSTELLATION = 'https://constellation.microcosm.blue';
const MAX_BACKLINK_ITEMS = 25;
const DIRECT_PHOTO_THRESHOLD = 6;
const CONCURRENCY = 4;
const CACHE_LIMIT = 500;

async function inParallel<T, R>(
	items: T[],
	limit: number,
	work: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (next < items.length) {
				const index = next++;
				results[index] = await work(items[index]);
			}
		})
	);
	return results;
}

async function getRecord<T>(
	pds: string,
	did: string,
	collection: string,
	rkey: string,
	signal?: AbortSignal
): Promise<RepoRecord<T> | null> {
	const search = new URLSearchParams({ repo: did, collection, rkey });
	const res = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${search}`, { signal });
	if (res.status === 400 || res.status === 404) return null;
	if (!res.ok) throw new Error('Could not load gallery');
	const body = (await res.json()) as { uri?: unknown; value?: unknown };
	if (!body?.value || typeof body.value !== 'object') return null;
	return {
		uri: typeof body.uri === 'string' ? body.uri : `at://${did}/${collection}/${rkey}`,
		value: body.value as T
	};
}

async function listPage<T>(
	pds: string,
	did: string,
	collection: string,
	cursor: string | undefined,
	signal?: AbortSignal
): Promise<{ records: RepoRecord<T>[]; cursor?: string }> {
	const search = new URLSearchParams({ repo: did, collection, limit: '100' });
	if (cursor) search.set('cursor', cursor);
	const res = await fetch(`${pds}/xrpc/com.atproto.repo.listRecords?${search}`, { signal });
	if (res.status === 400 || res.status === 404) return { records: [] };
	if (!res.ok) throw new Error('Could not load gallery');
	const body = (await res.json()) as { records?: RepoRecord<T>[]; cursor?: string };
	const records = Array.isArray(body?.records) ? body.records : [];
	return { records, cursor: records.length ? body.cursor : undefined };
}

type Linking = { linking_records?: { did?: unknown; rkey?: unknown }[] };

async function backlinkItemRkeys(
	did: string,
	galleryUri: string,
	signal?: AbortSignal
): Promise<string[]> {
	const search = new URLSearchParams({
		target: galleryUri,
		collection: ITEM,
		path: '.gallery'
	});
	const res = await fetch(`${CONSTELLATION}/links?${search}`, { signal });
	if (res.status === 400 || res.status === 404) return [];
	if (!res.ok) throw new Error('Could not load gallery items');
	const body = (await res.json()) as Linking;
	const rkeys = new Set<string>();
	for (const entry of body?.linking_records ?? []) {
		if (entry?.did === did && typeof entry.rkey === 'string' && entry.rkey) {
			rkeys.add(entry.rkey);
			if (rkeys.size >= MAX_BACKLINK_ITEMS) break;
		}
	}
	return [...rkeys];
}

async function fetchGallery(
	did: string,
	rkey: string,
	signal?: AbortSignal
): Promise<GrainGallery | null> {
	const pds = await pdsOf(did);
	if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
	const galleryRecord = await getRecord<GalleryRecord>(pds, did, GALLERY, rkey, signal);
	if (!galleryRecord) return null;
	const galleryUri = `at://${did}/${GALLERY}/${rkey}`;

	const page1 = await listPage<ItemRecord>(pds, did, ITEM, undefined, signal);
	let itemRecords = page1.records.filter((record) => record.value?.gallery === galleryUri);

	if (itemRecords.length === 0 && page1.cursor) {
		const rkeys = await backlinkItemRkeys(did, galleryUri, signal);
		if (!rkeys.length) return null;
		const fetched = await inParallel(rkeys, CONCURRENCY, (itemRkey) =>
			getRecord<ItemRecord>(pds, did, ITEM, itemRkey, signal)
		);
		itemRecords = fetched.filter(
			(record): record is RepoRecord<ItemRecord> =>
				record !== null && record.value?.gallery === galleryUri
		);
	} else if (
		itemRecords.length > 0 &&
		page1.cursor &&
		page1.records[page1.records.length - 1]?.value?.gallery === galleryUri
	) {
		const page2 = await listPage<ItemRecord>(pds, did, ITEM, page1.cursor, signal);
		const seen = new Set(itemRecords.map((record) => record.uri));
		for (const record of page2.records) {
			if (record.value?.gallery === galleryUri && !seen.has(record.uri)) {
				seen.add(record.uri);
				itemRecords.push(record);
			}
		}
	}

	if (!itemRecords.length) return null;

	const sortedItems = [...itemRecords].sort(
		(a, b) => (a.value.position ?? 0) - (b.value.position ?? 0)
	);
	const photoRefs: { uri: string; rkey: string }[] = [];
	const seenPhotos = new Set<string>();
	for (const record of sortedItems) {
		const target = record.value.item;
		if (typeof target !== 'string') continue;
		const parsed = parseAtUri(target);
		if (!parsed || parsed.repo !== did || parsed.collection !== PHOTO || !parsed.rkey) continue;
		const normalized = `at://${did}/${PHOTO}/${parsed.rkey}`;
		if (seenPhotos.has(normalized)) continue;
		seenPhotos.add(normalized);
		photoRefs.push({ uri: normalized, rkey: parsed.rkey });
	}
	if (!photoRefs.length) return null;

	let photoRecords: RepoRecord<PhotoRecord>[];
	if (photoRefs.length <= DIRECT_PHOTO_THRESHOLD) {
		const fetched = await inParallel(photoRefs, CONCURRENCY, (ref) =>
			getRecord<PhotoRecord>(pds, did, PHOTO, ref.rkey, signal)
		);
		photoRecords = fetched.filter((record): record is RepoRecord<PhotoRecord> => record !== null);
	} else {
		const photoPage = await listPage<PhotoRecord>(pds, did, PHOTO, undefined, signal);
		const byUri = new Map(photoPage.records.map((record) => [record.uri, record]));
		photoRecords = [];
		const missing: { uri: string; rkey: string }[] = [];
		for (const ref of photoRefs) {
			const hit = byUri.get(ref.uri);
			if (hit) photoRecords.push(hit);
			else missing.push(ref);
		}
		if (missing.length) {
			const fetched = await inParallel(missing.slice(0, MAX_BACKLINK_ITEMS), CONCURRENCY, (ref) =>
				getRecord<PhotoRecord>(pds, did, PHOTO, ref.rkey, signal)
			);
			for (const record of fetched) if (record) photoRecords.push(record);
		}
	}

	return (
		joinGalleries(
			did,
			[{ uri: galleryUri, value: galleryRecord.value }],
			sortedItems,
			photoRecords
		)[0] ?? null
	);
}

const galleryCache = new Map<string, Promise<GrainGallery | null>>();

/** Load one gallery with bounded PDS reads, memoized for the session by `${did}/${rkey}`. */
export async function loadGallery(
	actor: string,
	rkey: string,
	signal?: AbortSignal
): Promise<GrainGallery | null> {
	const did = await resolveDid(actor.replace(/^@/, ''));
	if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
	const key = `${did}/${rkey}`;
	let hit = galleryCache.get(key);
	if (!hit) {
		if (galleryCache.size >= CACHE_LIMIT) galleryCache.clear();
		hit = fetchGallery(did, rkey, signal);
		hit.catch(() => galleryCache.get(key) === hit && galleryCache.delete(key));
		galleryCache.set(key, hit);
	}
	return hit;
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
