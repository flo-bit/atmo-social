import {
	DisplayContext,
	getDisplayRestrictions,
	moderateProfile
} from '@atcute/bluesky-moderation';
import { ModerationCauseType, type ModerationOptions } from '@atcute/bluesky-moderation';
import { parseTilePointer, type TilePointer } from '@atmo-dev/kit/tiles-data';
import { causeLabel } from '#lib/moderation.js';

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

export type TileVerdict = {
	/** Whether the mini-app may be started at all. */
	playable: boolean;
	/**
	 * Why not, in the app's words. Always given when a known author's mini-app is held back:
	 * without one, the author is not known (not yet, or the lookup failed).
	 */
	reason?: string;
	/** A warning to click through before it can be started. */
	warning?: string;
};

/**
 * The picture a tile card may show. None until the author's moderation is known, and none
 * for good when it cannot be found out: the account may be one whose pictures are covered.
 * None either while the mini-app is held back under a warning, since the card then has no
 * Show to uncover it with.
 */
export function tilePicture<T>(verdict: TileVerdict, thumb: T): T | undefined {
	if (!verdict.playable && !verdict.reason) return undefined;
	return verdict.playable || !verdict.warning ? thumb : undefined;
}

const STOPS: number[] = [
	ModerationCauseType.Blocking,
	ModerationCauseType.BlockedBy,
	ModerationCauseType.MutedPermanent,
	ModerationCauseType.MutedTemporary
];

/**
 * Whether a mini-app may run, going by its author, who is often not the post's author: the
 * viewer's blocks and mutes stop it, and so do labels on the account that hide its content;
 * labels that warn are shown first. `profile` is the author as the app view returns them;
 * without one (still loading, taken down, deactivated) nothing runs.
 */
export function tileVerdict(
	profile: unknown,
	options: ModerationOptions,
	/** The post's own media warning, which the card keeps. */
	post: { warning?: string; noOverride?: boolean } = {}
): TileVerdict {
	// A post whose media is covered keeps its picture covered on the card whenever the
	// mini-app is held back: `warning` is what covers it, and `playable: false` leaves no way
	// past it, so a warning that could be clicked through stays shut too.
	const cover = post.warning;
	const locked = post.warning && post.noOverride ? post.warning : undefined;
	if (!profile) return { playable: false, warning: cover };
	try {
		const decision = moderateProfile(profile as any, options);
		const stop = decision.causes.find((cause) => STOPS.includes(cause.type));
		if (stop) return { playable: false, reason: causeLabel(stop), warning: cover };
		// What the account's labels do to its content in lists (hidden), opened (covered) and
		// as media (covered), and to its own pictures: an account labelled as adult has only
		// those covered, and its mini-app is at least as much its own as its picture is.
		const [list, ...covers] = [
			DisplayContext.ContentList,
			DisplayContext.ContentView,
			DisplayContext.ContentMedia,
			DisplayContext.ProfileMedia
		].map((context) => getDisplayRestrictions(decision, context));
		const hidden = list.filters[0] ?? covers.find((ui) => ui.noOverride)?.blurs[0];
		if (hidden)
			return { playable: false, reason: causeLabel(hidden), warning: cover ?? causeLabel(hidden) };
		if (locked) return { playable: false, reason: locked, warning: locked };
		const blur = covers.find((ui) => ui.blurs.length)?.blurs[0];
		return { playable: true, warning: post.warning ?? (blur ? causeLabel(blur) : undefined) };
	} catch {
		return { playable: false, warning: cover };
	}
}

/** The app that lists an account's own mini-apps on its profile. */
export { tiles } from './profile.js';
