import { TILE_COLLECTION, type TilePointer } from '@atmo-dev/kit/tiles-data';
import { pdsOf } from '#lib/pages/data.js';
import { bitmapCid, line, type Manifest, type TileRecord } from './profile.js';

/** What a mini-app's own record says about it: its author's words, and where its pictures are. */
export type TileInfo = {
	/** The CID of the record as it was read. */
	cid: string;
	name: string;
	/** The short name, for under an icon. */
	short?: string;
	description?: string;
	/** Blobs among the tile's own files, shown through the image CDN. */
	icon?: string;
	screenshot?: string;
};

const CID = /^b[a-z2-7]{50,120}$/;

/** The largest side a `sizes` value declares; `any` beats them all. */
function declared(sizes: unknown) {
	if (typeof sizes !== 'string') return 0;
	let best = 0;
	for (const size of sizes.toLowerCase().split(/\s+/)) {
		if (size === 'any') return Infinity;
		const match = /^(\d+)x(\d+)$/.exec(size);
		if (match) best = Math.max(best, Number(match[1]), Number(match[2]));
	}
	return best;
}

type Listed = { src?: unknown; sizes?: unknown; purpose?: unknown };
const listed = (value: unknown): Listed[] =>
	Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [];

/**
 * A tile's icon, as mu chooses it: the biggest bitmap its manifest declares, a monochrome
 * mask only when there is nothing else (it is meant to be tinted, not shown).
 */
function iconCid(tile: Manifest) {
	const icons = listed(tile.icons).sort(
		(a, b) =>
			Number(a.purpose === 'monochrome') - Number(b.purpose === 'monochrome') ||
			declared(b.sizes) - declared(a.sizes)
	);
	for (const icon of icons) {
		const cid = bitmapCid(tile, icon.src);
		if (cid) return cid;
	}
}

/**
 * Reads a record as a mini-app. Null for what Play would refuse: another type, no manifest,
 * no start page.
 */
export function tileInfo(record: { cid?: unknown; value?: TileRecord }): TileInfo | null {
	const tile = record.value?.tile;
	if (record.value?.$type !== TILE_COLLECTION || !tile || typeof tile !== 'object') return null;
	if (!tile.resources?.['/'] || typeof record.cid !== 'string' || !CID.test(record.cid))
		return null;
	const screenshot = listed(tile.screenshots)
		.map((item) => bitmapCid(tile, item.src))
		.find(Boolean);
	return {
		cid: record.cid,
		name: line(tile.name, 60) ?? line(tile.short_name, 60) ?? 'Mini-app',
		short: line(tile.short_name, 30),
		description: line(tile.description, 600),
		icon: iconCid(tile),
		screenshot
	};
}

/** Pictures come from the image CDN, as Kit's `loadTileCard` has them, never the author's server. */
export const tileIconUrl = (did: string, cid: string) =>
	`https://cdn.bsky.app/img/avatar_thumbnail/plain/${did}/${cid}@png`;
export const tileScreenshotUrl = (did: string, cid: string) =>
	`https://cdn.bsky.app/img/feed_thumbnail/plain/${did}/${cid}@jpeg`;

const TIMEOUT = 8000;

const servers = new Map<string, Promise<string>>();
/** Where an author keeps their records, asked of the DID directory once a session. */
function serverOf(did: string) {
	let hit = servers.get(did);
	if (!hit) {
		const asked = (hit = pdsOf(did));
		servers.set(did, asked);
		asked.catch(() => servers.get(did) === asked && servers.delete(did));
	}
	return hit;
}

/**
 * A mini-app's record, read from its author's server (found through the DID directory).
 * Null: there is no such mini-app. Throws when that could not be found out.
 */
export async function readTile(pointer: TilePointer, timeout = TIMEOUT): Promise<TileInfo | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const pds = await Promise.race([
		serverOf(pointer.did),
		new Promise<never>((_, reject) => (timer = setTimeout(reject, timeout)))
	]).finally(() => clearTimeout(timer));
	const search = new URLSearchParams({
		repo: pointer.did,
		collection: TILE_COLLECTION,
		rkey: pointer.rkey
	});
	const response = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${search}`, {
		signal: AbortSignal.timeout(timeout)
	});
	if (response.status === 400 || response.status === 404) return null;
	if (!response.ok) throw new Error('Could not load this mini-app');
	return tileInfo((await response.json()) as { cid?: unknown; value?: TileRecord });
}

const kept = new Map<string, Promise<TileInfo | null>>();
/** The same, kept for the session; a failure is not kept, and can be tried again. */
export function tileRecord(pointer: TilePointer, fresh = false) {
	let hit = fresh ? undefined : kept.get(pointer.uri);
	if (!hit) {
		if (kept.size > 600) kept.clear();
		const reading = (hit = readTile(pointer));
		kept.set(pointer.uri, reading);
		reading.catch(() => kept.get(pointer.uri) === reading && kept.delete(pointer.uri));
	}
	return hit;
}

/** The page a mini-app runs on by itself. */
export const tileHref = (pointer: TilePointer, handle?: string) =>
	`/profile/${encodeURIComponent(handle && handle !== 'handle.invalid' ? handle : pointer.did)}/app/${encodeURIComponent(pointer.rkey)}`;
