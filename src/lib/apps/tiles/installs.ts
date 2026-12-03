import { parseTilePointer, type TilePointer } from '@atmo-dev/kit/tiles-data';
import { parseAtUri } from '#lib/util/uri.js';

/**
 * The record that says an account has installed a mini-app (https://dasl.ing/install.html):
 * one in the account's own repository, key `tid`, pointing at the tile's `ing.dasl.masl`
 * record. It is the tile that is installed, not a post that carries it. Deleting the record
 * uninstalls. mu reads and writes the same records, so the two apps share one library.
 */
export const TILE_INSTALL_COLLECTION = 'ing.dasl.install';

/** As many installs as are read: more than anyone's list of apps should hold. */
export const MAX_INSTALLS = 500;

export type TileInstall = {
	/** The record key of the install record, in the account's own repository. */
	rkey: string;
	/** The installed tile, its repository always a DID, and its record's CID when installed. */
	tile: { uri: string; cid?: string };
	createdAt: string;
};

/**
 * The install a record holds. Undefined for anything that does not point at a tile by DID:
 * a handle can change hands, so it never names an install.
 */
export function parseTileInstall(uri: string, value: unknown): TileInstall | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const { subject, createdAt } = value as { subject?: unknown; createdAt?: unknown };
	if (!subject || typeof subject !== 'object') return undefined;
	const { uri: tileUri, cid } = subject as { uri?: unknown; cid?: unknown };
	const tile = typeof tileUri === 'string' ? parseTilePointer(tileUri) : null;
	const rkey = parseAtUri(uri)?.rkey;
	if (!tile || !rkey) return undefined;
	return {
		rkey,
		tile: { uri: tile.uri, ...(typeof cid === 'string' ? { cid } : {}) },
		createdAt: typeof createdAt === 'string' ? createdAt : ''
	};
}

/**
 * The installed tiles, one entry each, the latest installed first. Two devices can each write
 * a record for the same tile; the list shows it once.
 */
export function installedTiles(installs: readonly TileInstall[]): TileInstall[] {
	const seen = new Set<string>();
	return [...installs]
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
		.filter((install) => !seen.has(install.tile.uri) && !!seen.add(install.tile.uri));
}

/** The record written for an install: exactly the lexicon's shape. */
export const installRecord = (tile: Pick<TilePointer, 'uri'>, cid: string, createdAt: string) => ({
	$type: TILE_INSTALL_COLLECTION,
	subject: { uri: tile.uri, cid },
	createdAt
});

export type Listed = { records: { uri: string; value: unknown }[]; cursor?: string };

/** Every install record of an account, a hundred at a time. */
export async function listInstalls(
	page: (cursor: string | undefined) => Promise<Listed>
): Promise<TileInstall[]> {
	const installs: TileInstall[] = [];
	let cursor: string | undefined;
	do {
		const listed = await page(cursor);
		for (const record of listed.records) {
			const install = parseTileInstall(record.uri, record.value);
			if (install) installs.push(install);
		}
		cursor = listed.records.length ? listed.cursor : undefined;
	} while (cursor && installs.length < MAX_INSTALLS);
	return installs;
}
