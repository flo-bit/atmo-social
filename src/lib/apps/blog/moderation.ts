import {
	DisplayContext,
	getDisplayRestrictions,
	moderatePost,
	type ModerationOptions
} from '@atcute/bluesky-moderation';
import { causeLabel } from '#lib/moderation.js';
import { streamVerdict } from '../streamplace/moderation.js';
import { isBridged, labelGate, unlisted, type BlogPost } from './records.js';

// What the reader's moderation does to a post, going by its author's account. The rule is the
// one for mini-app and stream cards: nothing of a post (text, cover, pictures) is shown before
// its author's moderation is known, and a lookup that failed counts as not known. The verdict
// on the account is the streams' (`streamVerdict`), not a variant of it.

/**
 * A post's author as the app view answers for the reader:
 * - a profile;
 * - `null`: it has no such account to show (taken down, deactivated, never there);
 * - `false`: the lookup failed;
 * - `undefined`: not answered yet.
 */
export type Author = { did: string; handle?: string; labels?: unknown } | null | false | undefined;

export type BlogVerdict =
	/** Not known yet: nothing is shown, and nothing of the post's pictures is asked for. */
	| { state: 'pending' }
	/** The lookup failed: nothing is shown; it can be tried again. */
	| { state: 'unknown' }
	/** Not shown, with no way past. */
	| { state: 'hidden'; reason: string }
	| {
			state: 'shown';
			/** Shown only after a click, with this reason. */
			warning?: string;
			/** The viewer muted the author: left out of lists, a plain link in a post. */
			muted: boolean;
			/** No pictures of the author's until that click: cover, images, icon. */
			covered: boolean;
	  };

export const UNAVAILABLE = 'This post is not available';

/** Labels the reader's own moderation settings decide about. The rest follow `labelGate`. */
const BY_PREFERENCE = ['porn', 'sexual', 'nudity', 'graphic-media', '!no-unauthenticated'];

/**
 * What the labels an author put on their own post or publication ask for, for this reader:
 * moderated as the same labels on a Bluesky post are (`postUi`), so that adult content a
 * reader has switched off is not one click away. A filter, or a cover with no way past it,
 * is `hidden`; a cover that can be lifted is a `warning`.
 */
export function declaredVerdict(
	did: string,
	labels: readonly string[],
	options: ModerationOptions
): { hidden?: string; warning?: string } {
	if (!labels.length) return {};
	try {
		const uri = `at://${did}/site.standard.document/self`;
		const decision = moderatePost(
			{
				uri,
				cid: '',
				author: { did, handle: 'handle.invalid', labels: [] },
				record: {},
				labels: labels.map((val) => ({ src: did, uri, val, cts: '1970-01-01T00:00:00.000Z' })),
				indexedAt: '1970-01-01T00:00:00.000Z'
			} as any,
			options
		);
		const [list, ...covers] = [
			DisplayContext.ContentList,
			DisplayContext.ContentView,
			DisplayContext.ContentMedia
		].map((context) => getDisplayRestrictions(decision, context));
		const hidden = list.filters[0] ?? covers.find((ui) => ui.noOverride)?.blurs[0];
		if (hidden) return { hidden: causeLabel(hidden) };
		// Labels that are atmo.blog's own, or that no preference covers.
		const rest = labelGate(labels.filter((label) => !BY_PREFERENCE.includes(label)));
		if (rest.action === 'hide') return { hidden: UNAVAILABLE };
		const blur = covers.find((ui) => ui.blurs.length)?.blurs[0];
		const warning = blur ? causeLabel(blur) : rest.reasons.join(', ');
		return warning ? { warning } : {};
	} catch {
		// Labelled, and what the labels ask for could not be worked out.
		return { hidden: UNAVAILABLE };
	}
}

/**
 * `labels`: what the author declared about the post and its publication. `did`: the account
 * the post was read from; a profile of any other account says nothing about it.
 */
export function blogVerdict(
	author: Author,
	options: ModerationOptions,
	labels: readonly string[] = [],
	did?: string
): BlogVerdict {
	if (author === undefined) return { state: 'pending' };
	if (author === false) return { state: 'unknown' };
	if (author === null || typeof author.did !== 'string' || (did && author.did !== did))
		return { state: 'hidden', reason: UNAVAILABLE };
	const account = streamVerdict(author, options);
	// It answers with nothing at all when it could not decide: that is not a pass.
	if (!account.hidden && !('cover' in account)) return { state: 'unknown' };
	if (account.hidden) return { state: 'hidden', reason: account.hidden };
	const declared = declaredVerdict(author.did, labels, options);
	if (declared.hidden) return { state: 'hidden', reason: declared.hidden };
	const warning = account.muted ?? account.cover ?? declared.warning;
	return {
		state: 'shown',
		...(warning ? { warning } : {}),
		muted: !!account.muted,
		covered: !!(account.cover ?? declared.warning)
	};
}

/** Whether anything of the post may be on screen, given whether the reader clicked Show. */
export const revealed = (verdict: BlogVerdict, shown: boolean) =>
	verdict.state === 'shown' && (!verdict.warning || shown);

/**
 * How a link to a post shows inside a Bluesky post:
 * - `link`: the ordinary link card, while the author is not known, when they cannot be looked
 *   up, and for an author the viewer should not be shown;
 * - `plain`: publication, title and date, without the author's pictures, when their media or
 *   the sharing post's own is covered;
 * - `card`: with the picture.
 */
export function blogCard(verdict: BlogVerdict, covered: boolean): 'link' | 'plain' | 'card' {
	if (verdict.state !== 'shown' || verdict.muted) return 'link';
	return covered || verdict.covered ? 'plain' : 'card';
}

/** Every label value on an account; a negation is not weighed, which only errs towards leaving out. */
const labelValues = (labels: unknown) =>
	Array.isArray(labels)
		? labels.flatMap((label) => (typeof label?.val === 'string' ? [label.val.toLowerCase()] : []))
		: [];

/**
 * Whether a post belongs in a list made for everyone (the Blog page): only when its author is
 * known and nothing at all stands against them or it. Labels that keep a post out of
 * atmo.blog's lists keep it out here too, whatever the reader's own settings allow.
 */
export function listable(
	author: Author,
	options: ModerationOptions,
	labels: readonly string[] = [],
	did?: string
): boolean {
	const verdict = blogVerdict(author, options, labels, did);
	if (verdict.state !== 'shown' || verdict.warning) return false;
	const account = labelValues(author && author.labels);
	// An account that asks for sign-in is not put in a list anyone can open, signed in or not.
	return !unlisted(labels) && !unlisted(account) && !account.includes('!no-unauthenticated');
}

type Known = { did: string; handle: string; displayName?: string; labels?: unknown };

/**
 * The rows of a list made for everyone, given the authors the app view answered with. A post
 * whose author did not come back (taken down, deactivated) is left out, as is everything a
 * reader's moderation or atmo.blog's own lists would leave out. The caller must not get here
 * with a lookup that failed: an empty map leaves every row out, it does not let them through.
 */
export function listedPosts<T extends { post: BlogPost }>(
	items: T[],
	authors: ReadonlyMap<string, Known>,
	options: ModerationOptions
): (T & { handle: string; author: string })[] {
	return items.flatMap((item) => {
		const profile = authors.get(item.post.did);
		if (!profile || isBridged(profile.handle, undefined)) return [];
		if (!listable(profile, options, item.post.labels, item.post.did)) return [];
		return [{ ...item, handle: profile.handle, author: profile.displayName || profile.handle }];
	});
}
