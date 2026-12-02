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
 * A tile is not matched by its link, so it is not an `AtmoApp` link embed: mu posts one as an
 * ordinary link card with a pointer to the tile's record beside it (`external.tile`), which
 * the app view leaves out of its own view of the card. It is read from the post record here.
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
	/** Why not, in the app's words. */
	reason?: string;
	/** A warning to click through before it can be started. */
	warning?: string;
};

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
	if (!profile) return { playable: false };
	try {
		const decision = moderateProfile(profile as any, options);
		const stop = decision.causes.find((cause) => STOPS.includes(cause.type));
		if (stop) return { playable: false, reason: causeLabel(stop) };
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
		if (hidden) return { playable: false, reason: causeLabel(hidden) };
		if (post.warning && post.noOverride) return { playable: false, reason: post.warning };
		const blur = covers.find((ui) => ui.blurs.length)?.blurs[0];
		return { playable: true, warning: post.warning ?? (blur ? causeLabel(blur) : undefined) };
	} catch {
		return { playable: false };
	}
}
