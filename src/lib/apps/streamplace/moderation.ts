import {
	DisplayContext,
	getDisplayRestrictions,
	ModerationCauseType,
	moderateProfile,
	type ModerationOptions
} from '@atcute/bluesky-moderation';
import { causeLabel } from '#lib/moderation.js';

/**
 * What the app's moderation does to a streamer's things, going by their account: the viewer's
 * blocks and mutes, and labels on the account. Streams and videos are the account's own
 * media, so its labels apply to them as they apply to its pictures.
 */
export type StreamVerdict = {
	/** Left out of lists; on a page opened for it, shown only as this notice. */
	hidden?: string;
	/** Muted: left out of lists, behind a click on a page opened for it. */
	muted?: string;
	/** Pictures covered, and the stream behind a click. */
	cover?: string;
};

const BLOCKS: number[] = [ModerationCauseType.Blocking, ModerationCauseType.BlockedBy];
const MUTES: number[] = [ModerationCauseType.MutedPermanent, ModerationCauseType.MutedTemporary];

/** `profile` as the app view returns it. Without one nothing is known against the account. */
export function streamVerdict(profile: unknown, options: ModerationOptions): StreamVerdict {
	if (!profile) return {};
	try {
		const decision = moderateProfile(profile as any, options);
		const block = decision.causes.find((cause) => BLOCKS.includes(cause.type));
		if (block) return { hidden: causeLabel(block) };
		const [list, ...covers] = [
			DisplayContext.ContentList,
			DisplayContext.ContentView,
			DisplayContext.ContentMedia,
			DisplayContext.ProfileMedia
		].map((context) => getDisplayRestrictions(decision, context));
		const hidden = list.filters.find((cause) => !MUTES.includes(cause.type));
		const locked = covers.find((ui) => ui.noOverride)?.blurs[0];
		if (hidden ?? locked) return { hidden: causeLabel(hidden ?? locked) };
		const mute = decision.causes.find((cause) => MUTES.includes(cause.type));
		const blur = covers.find((ui) => ui.blurs.length)?.blurs[0];
		return {
			muted: mute ? causeLabel(mute) : undefined,
			cover: blur ? causeLabel(blur) : undefined
		};
	} catch {
		return {};
	}
}

/**
 * The verdict for a list that keeps every item, as an account's own profile does: what would
 * be left out is covered instead, never shown.
 */
export function kept(verdict: StreamVerdict): StreamVerdict {
	return listed(verdict)
		? verdict
		: { ...verdict, cover: verdict.cover ?? verdict.hidden ?? verdict.muted };
}

/** Whether a list shows the account's stream or video at all. */
export const listed = (verdict: StreamVerdict) => !verdict.hidden && !verdict.muted;

/**
 * How a link to a stream shows in a post:
 * - `link`: the ordinary link card, for an account the viewer should not be shown;
 * - `row`: title and streamer only, with no picture and nothing to play, when the post's own
 *   media is covered (its warning has no Show for a link card) or the account's is;
 * - `card`: the picture and a play button.
 */
export function streamCard(verdict: StreamVerdict, covered: boolean): 'link' | 'row' | 'card' {
	if (verdict.hidden || verdict.muted) return 'link';
	if (covered || verdict.cover) return 'row';
	return 'card';
}

/** Rejects after `ms`, for reads from the node, which has no timeouts of its own. */
export const NODE_TIMEOUT = 8000;
export function withTimeout<T>(promise: Promise<T>, ms = NODE_TIMEOUT): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new DOMException('Streamplace did not answer', 'TimeoutError')),
			ms
		);
		promise.then(
			(value) => (clearTimeout(timer), resolve(value)),
			(error) => (clearTimeout(timer), reject(error))
		);
	});
}
/** A signal that gives up on a read from the node after `ms`. */
export const nodeSignal = (ms = NODE_TIMEOUT) => AbortSignal.timeout(ms);

/** What a failed read from the node says on screen. */
export function nodeError(error: unknown): string {
	const name = (error as { name?: string } | null)?.name;
	if (name === 'TimeoutError' || name === 'AbortError') return 'Streamplace did not answer';
	if ((error as { status?: number } | null)?.status === 404) return 'Not found';
	if (error instanceof TypeError) return 'Network error';
	return error instanceof Error && error.message ? error.message : 'Something went wrong';
}
