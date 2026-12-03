import {
	DisplayContext,
	getDisplayRestrictions,
	moderateProfile
} from '@atcute/bluesky-moderation';
import { ModerationCauseType, type ModerationOptions } from '@atcute/bluesky-moderation';
import { causeLabel } from '#lib/moderation.js';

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
