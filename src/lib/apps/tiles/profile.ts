import { Blocks } from '@sketchyicons/svelte';
import { TILE_COLLECTION, parseTilePointer, type TilePointer } from '@atmo-dev/kit/tiles-data';
import { pdsOf, type RepoRecord } from '#lib/pages/data.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import type { AtmoApp } from '../types.js';
import { tileLine } from './line.js';

/**
 * The mini-apps an account has published, on its profile; a mini-app named by a line of an
 * article (its at-URI alone on the line); and the reader's own library.
 */
export const tiles: AtmoApp = {
	id: 'tiles',
	// The reader's own: the mini-apps they installed (`library.ts`).
	page: '/apps',
	label: 'Mini-apps',
	icon: Blocks,
	description:
		'Small apps and games: trending, top and new ones, the ones you installed, and an account’s own on its profile.',
	linkEmbeds: [tileLine],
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
export type Manifest = {
	name?: unknown;
	short_name?: unknown;
	description?: unknown;
	icons?: unknown;
	screenshots?: unknown;
	resources?: Record<string, Resource>;
};
export type TileRecord = { $type?: string; tile?: Manifest };

const CID = /^b[a-z2-7]{50,120}$/;

export function line(value: unknown, max: number) {
	if (typeof value !== 'string') return undefined;
	const text = value.replace(/\s+/g, ' ').trim();
	return text ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : undefined;
}

/** The blob of a picture among a tile's own files, by its path in the manifest. Only a bitmap counts. */
export function bitmapCid(tile: Manifest, src: unknown) {
	const resources = tile.resources;
	if (!resources || typeof resources !== 'object') return undefined;
	if (typeof src !== 'string' || src.length > 512) return undefined;
	const path = src.startsWith('/') ? src : `/${src.replace(/^\.\//, '')}`;
	if (!Object.hasOwn(resources, path)) return undefined;
	const resource = resources[path];
	const cid = resource?.src?.ref?.$link;
	const type = [resource?.['content-type'], resource?.src?.mimeType].find(
		(value) => typeof value === 'string' && value.startsWith('image/')
	);
	return typeof cid === 'string' && CID.test(cid) && type && type !== 'image/svg+xml'
		? cid
		: undefined;
}

/**
 * The blob of a tile's picture: its first screenshot, else its first icon, as Kit's
 * `loadTileCard` chooses it.
 */
function pictureCid(tile: Manifest) {
	for (const list of [tile.screenshots, tile.icons])
		for (const item of Array.isArray(list) ? list : []) {
			const cid = bitmapCid(tile, (item as { src?: unknown } | null)?.src);
			if (cid) return cid;
		}
}

/**
 * Cards for an account's tile records, in the order they are given: the account's server
 * lists them newest first, by a key the server set, not by a date the record claims. A card
 * is made of the record alone: name, description, and a picture that is loaded from the image
 * CDN, not from the account's server. Records that are not tiles (another type, no manifest,
 * no start page) are left out, as Play would refuse them. Of several records with the same
 * start page under the same name (the same mini-app published again) only the first, the
 * newest, is kept.
 */
export function profileTiles(did: string, records: RepoRecord<TileRecord>[]): ProfileTile[] {
	const seen = new Set<string>();
	return records.flatMap(({ uri, value }) => {
		const tile = value?.tile;
		const pointer = parseTilePointer(uri);
		if (!pointer || pointer.did !== did || value?.$type !== TILE_COLLECTION) return [];
		if (!tile || typeof tile !== 'object' || !tile.resources?.['/']) return [];
		const title = line(tile.name, 120) ?? 'Mini-app';
		const start = tile.resources['/'].src?.ref?.$link;
		if (typeof start === 'string') {
			const same = `${start}\n${title}`;
			if (seen.has(same)) return [];
			seen.add(same);
		}
		const cid = pictureCid(tile);
		return [
			{
				pointer,
				title,
				description: line(tile.description, 300),
				image: cid && `https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}@jpeg`
			}
		];
	});
}

/** How long the account's server gets for each answer. */
const TIMEOUT = 8000;
/** Records read at most: five requests. An account with more shows its newest. */
const MOST = 500;
const UNREAD = 'These mini-apps could not be loaded';

/**
 * An account's tiles, read from its own server: only this one collection, a few small pages.
 * Gives up, with a plain message, when the server is slow, down or answers something else.
 */
export async function loadTiles(did: string, timeout = TIMEOUT): Promise<ProfileTile[]> {
	try {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const pds = await Promise.race([
			pdsOf(did),
			new Promise<never>((_, reject) => (timer = setTimeout(reject, timeout)))
		]).finally(() => clearTimeout(timer));
		const records: RepoRecord<TileRecord>[] = [];
		let cursor: string | undefined;
		while (records.length < MOST) {
			const search = new URLSearchParams({ repo: did, collection: TILE_COLLECTION, limit: '100' });
			if (cursor) search.set('cursor', cursor);
			const response = await fetch(`${pds}/xrpc/com.atproto.repo.listRecords?${search}`, {
				signal: AbortSignal.timeout(timeout)
			});
			if (!response.ok) throw new Error(UNREAD);
			const page = (await response.json()) as {
				records?: RepoRecord<TileRecord>[];
				cursor?: string;
			};
			if (!Array.isArray(page.records)) throw new Error(UNREAD);
			records.push(...page.records);
			cursor = page.cursor;
			if (!cursor || !page.records.length) break;
		}
		return profileTiles(did, records);
	} catch {
		throw new Error(UNREAD);
	}
}

const PAGE = 12;

/** An account's mini-apps. They are read in one go and handed out a page at a time. */
export const tileList = (did: string) =>
	pager(`tiles:profile:${did}`, () => {
		let all: Promise<ProfileTile[]> | undefined;
		return new Pager<ProfileTile>(
			async (cursor) => {
				// From the start (the first page, a refresh, a retry) they are read again.
				if (cursor === undefined) all = undefined;
				all ??= loadTiles(did);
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
