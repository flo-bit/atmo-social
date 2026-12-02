import { Blocks } from '@sketchyicons/svelte';
import { TILE_COLLECTION, parseTilePointer, type TilePointer } from '@atmo-dev/kit/tiles-data';
import { resolveDid } from '#lib/api.js';
import { pdsOf, type RepoRecord } from '#lib/pages/data.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import type { AtmoApp } from '../types.js';

/** The mini-apps an account has published, on its profile. */
export const tiles: AtmoApp = {
	id: 'tiles',
	label: 'Mini-apps',
	icon: Blocks,
	description: 'Mini-apps on profiles.',
	profile: {
		collections: [TILE_COLLECTION],
		sections: [{ id: 'tiles', label: 'Mini-apps' }],
		load: () => import('./TilesProfile.svelte')
	}
};

export type ProfileTile = {
	pointer: TilePointer;
	title: string;
	description?: string;
	/** A screenshot or icon from the tile's files, through the image CDN. */
	image?: string;
};

type Resource = {
	src?: { ref?: { $link?: string }; mimeType?: string };
	'content-type'?: string;
};
type Manifest = {
	name?: unknown;
	description?: unknown;
	icons?: unknown;
	screenshots?: unknown;
	resources?: Record<string, Resource>;
};
type TileRecord = { tile?: Manifest; createdAt?: string };

const CID = /^b[a-z2-7]{50,120}$/;

function line(value: unknown, max: number) {
	if (typeof value !== 'string') return undefined;
	const text = value.replace(/\s+/g, ' ').trim();
	return text ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : undefined;
}

/**
 * The blob of a tile's picture: its first screenshot, else its first icon, as Kit's
 * `loadTileCard` chooses it. Only a bitmap among the tile's own files counts.
 */
function pictureCid(tile: Manifest) {
	const resources = tile.resources;
	if (!resources || typeof resources !== 'object') return undefined;
	for (const list of [tile.screenshots, tile.icons])
		for (const item of Array.isArray(list) ? list : []) {
			const src = (item as { src?: unknown } | null)?.src;
			if (typeof src !== 'string' || src.length > 512) continue;
			const path = src.startsWith('/') ? src : `/${src.replace(/^\.\//, '')}`;
			if (!Object.hasOwn(resources, path)) continue;
			const resource = resources[path];
			const cid = resource?.src?.ref?.$link;
			const type = [resource?.['content-type'], resource?.src?.mimeType].find(
				(value) => typeof value === 'string' && value.startsWith('image/')
			);
			if (typeof cid === 'string' && CID.test(cid) && type && type !== 'image/svg+xml') return cid;
		}
}

/**
 * Cards for an account's tile records, newest first. A card is made of the record alone:
 * name, description, and a picture that is loaded from the image CDN, not from the
 * account's server. Records that are not tiles (no manifest, no start page) are left out.
 */
export function profileTiles(did: string, records: RepoRecord<TileRecord>[]): ProfileTile[] {
	return records
		.flatMap(({ uri, value }) => {
			const tile = value?.tile;
			const pointer = parseTilePointer(uri);
			if (!pointer || pointer.did !== did) return [];
			if (!tile || typeof tile !== 'object' || !tile.resources?.['/']) return [];
			const cid = pictureCid(tile);
			return [
				{
					made: typeof value.createdAt === 'string' ? value.createdAt : '',
					card: {
						pointer,
						title: line(tile.name, 120) ?? 'Mini-app',
						description: line(tile.description, 300),
						image: cid && `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}@jpeg`
					}
				}
			];
		})
		.sort((a, b) => b.made.localeCompare(a.made))
		.map((entry) => entry.card);
}

/** Read from the account's own server: only this one collection, a few small pages. */
async function loadTiles(actor: string) {
	const did = await resolveDid(actor.replace(/^@/, ''));
	const pds = await pdsOf(did);
	const records: RepoRecord<TileRecord>[] = [];
	let cursor: string | undefined;
	for (let request = 0; request < 5; request++) {
		const search = new URLSearchParams({ repo: did, collection: TILE_COLLECTION, limit: '100' });
		if (cursor) search.set('cursor', cursor);
		const response = await fetch(`${pds}/xrpc/com.atproto.repo.listRecords?${search}`);
		if (!response.ok) throw new Error('These mini-apps could not be read');
		const page = (await response.json()) as { records?: RepoRecord<TileRecord>[]; cursor?: string };
		records.push(...(page.records ?? []));
		cursor = page.cursor;
		if (!cursor || !page.records?.length) break;
	}
	return profileTiles(did, records);
}

const PAGE = 12;

/** An account's mini-apps. They are read in one go and handed out a page at a time. */
export const tileList = (did: string) =>
	pager(`tiles:profile:${did}`, () => {
		let all: Promise<ProfileTile[]> | undefined;
		return new Pager<ProfileTile>(
			async (cursor) => {
				all ??= loadTiles(did);
				all.catch(() => (all = undefined));
				const from = Number(cursor ?? 0);
				const found = await all;
				return {
					items: found.slice(from, from + PAGE),
					cursor: from + PAGE < found.length ? String(from + PAGE) : undefined
				};
			},
			(tile) => tile.pointer.uri
		);
	});
