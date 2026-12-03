import { parseTilePointer, type TilePointer } from '@atmo-dev/kit/tiles-data';

/**
 * Mini-apps (DASL web tiles, https://dasl.ing/tiles.html) played inside posts.
 *
 * In a post a tile is not matched by its link: mu posts one as an ordinary link card with a
 * pointer to the tile's record beside it (`external.tile`), which the app view leaves out of
 * its own view of the card. It is read from the post record here. In an article it is a line
 * that is only the tile's at-URI, which is a link embed (`line.ts`).
 */

/**
 * The loading server tiles run on: it serves the sandbox, so whoever runs it is trusted with
 * that. DASL's public one unless a build names another.
 */
export const TILE_LOAD_DOMAIN: string = import.meta.env?.VITE_TILE_LOAD_DOMAIN || 'load.webtil.es';
/** How many mini-apps run at once; starting another stops the one longest out of view. */
export const TILE_MAX_RUNNING = 2;

/** Stops every running mini-app. Set by `host.ts`, which is only loaded with the first tile card. */
export const running = {
	stop: () => {},
	/** Whether a running mini-app has added entries to the history. */
	dirty: () => false,
	/** Stops them and takes those entries back. */
	unwind: async () => {}
};

let waiting: URL | undefined;
/**
 * Whether a navigation to `to` has to wait for a mini-app's history entries to be taken back.
 * If so, it is held and `go` follows it afterwards. One unwind at a time: a navigation asked
 * for while one runs replaces the one waiting, so only the last is followed.
 */
export function holdNavigation(to: URL, go: (url: URL) => unknown): boolean {
	if (!waiting && !running.dirty()) return false;
	const first = !waiting;
	waiting = to;
	if (first)
		void running.unwind().then(() => {
			const url = waiting!;
			waiting = undefined;
			go(url);
		});
	return true;
}

/** The tile a post record's link card points at, if it names its author by DID. */
export function tilePointer(record: unknown): TilePointer | null {
	const embed = (record as { embed?: any } | null | undefined)?.embed;
	const external =
		embed?.$type === 'app.bsky.embed.external'
			? embed.external
			: embed?.$type === 'app.bsky.embed.recordWithMedia' &&
				  embed.media?.$type === 'app.bsky.embed.external'
				? embed.media.external
				: undefined;
	return parseTilePointer(external?.tile);
}

export { tilePicture, tileVerdict, type TileVerdict } from './verdict.js';

/** The app that lists an account's own mini-apps on its profile. */
export { tiles } from './profile.js';
