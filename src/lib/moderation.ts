import {
	DisplayContext,
	getDisplayRestrictions,
	ModerationCauseType,
	moderatePost,
	moderateProfile,
	type DisplayRestrictions,
	type ModerationCause,
	type ModerationOptions
} from '@atcute/bluesky-moderation';

export type { DisplayRestrictions };
export const NONE: DisplayRestrictions = {
	noOverride: false,
	filters: [],
	blurs: [],
	alerts: [],
	informs: []
};

const postContexts = {
	list: DisplayContext.ContentList,
	view: DisplayContext.ContentView,
	media: DisplayContext.ContentMedia
} as const;
const profileContexts = {
	list: DisplayContext.ProfileList,
	view: DisplayContext.ProfileView,
	media: DisplayContext.ProfileMedia,
	bio: DisplayContext.ProfileBio
} as const;

type PostDecision = {
	options: ModerationOptions;
	decision: ReturnType<typeof moderatePost>;
	contexts: Partial<Record<keyof typeof postContexts, DisplayRestrictions>>;
};
const postDecisions = new WeakMap<object, PostDecision>();

// Immutable server views share one decision across the feed, row and media contexts.
// Malformed or unexpected views must never break rendering.
export function postUi(
	post: unknown,
	context: keyof typeof postContexts,
	options: ModerationOptions
) {
	try {
		if (!post || typeof post !== 'object') return NONE;
		let cached = postDecisions.get(post);
		if (!cached || cached.options !== options) {
			cached = { options, decision: moderatePost(post as any, options), contexts: {} };
			postDecisions.set(post, cached);
		}
		return (cached.contexts[context] ??= getDisplayRestrictions(
			cached.decision,
			postContexts[context]
		));
	} catch {
		return NONE;
	}
}
/**
 * Whether a post is left out of a list. On an account's own profile (`profileOf`) its posts
 * stay, covered where their labels say so: someone who opens a labelled account's profile
 * has asked for it, and a list that drops every row would only keep loading. Not when there
 * is no way past the filter (`!hide`, or `!no-unauthenticated` signed out): those stay out.
 */
export function leftOut(post: unknown, options: ModerationOptions, profileOf?: string) {
	const ui = postUi(post, 'list', options);
	if (!ui.filters.length) return false;
	const own =
		!!profileOf && (post as { author?: { did?: string } } | null)?.author?.did === profileOf;
	return !own || ui.noOverride;
}
export function profileUi(
	profile: unknown,
	context: keyof typeof profileContexts,
	options: ModerationOptions
) {
	try {
		return getDisplayRestrictions(
			moderateProfile(profile as any, options),
			profileContexts[context]
		);
	} catch {
		return NONE;
	}
}

/**
 * Causes there is no way past: a block either way, and a label that hides (moderators' `!hide`,
 * `!no-unauthenticated` signed out, adult content while that is off, a label the reader set to
 * hide). Mutes, muted words and a post the reader hid are not: those cover, with a Show.
 */
const HARD: number[] = [
	ModerationCauseType.Blocking,
	ModerationCauseType.BlockedBy,
	ModerationCauseType.Label
];
const MUTES: number[] = [ModerationCauseType.MutedPermanent, ModerationCauseType.MutedTemporary];

/**
 * Why a post is not shown at all where a list would leave it out, if for a reason there is no
 * way past. A post opened on its own page (`'view'`) is never filtered by the library, so
 * this goes by what a list does.
 */
export function shutOut(post: unknown, options: ModerationOptions): ModerationCause | undefined {
	return postUi(post, 'list', options).filters.find((cause) => HARD.includes(cause.type));
}

/**
 * How a reply is shown under the post it answers, as in Bluesky's own app:
 * - `null`: not at all (`shutOut`);
 * - covered until Show, with nothing of it drawn or requested before: a muted account's, one
 *   with a muted word, one under a label that warns, one the reader hid;
 * - otherwise as it is.
 * Opened on its own page a muted account's post is only marked, so its cover is added here.
 */
export function replyUi(post: unknown, options: ModerationOptions): DisplayRestrictions | null {
	const list = postUi(post, 'list', options);
	if (list.filters.some((cause) => HARD.includes(cause.type))) return null;
	const view = postUi(post, 'view', options);
	const mutes = list.filters.filter(
		(cause) => MUTES.includes(cause.type) && !view.blurs.includes(cause)
	);
	return mutes.length ? { ...view, blurs: [...mutes, ...view.blurs] } : view;
}

/**
 * Whether a profile may be shown as a card in running text: not when a list of accounts would
 * leave it out (blocked, muted, hidden by a label) or cover it.
 */
export function profileListed(profile: unknown, options: ModerationOptions): boolean {
	try {
		const ui = getDisplayRestrictions(
			moderateProfile(profile as any, options),
			DisplayContext.ProfileList
		);
		return !ui.filters.length && !ui.blurs.length;
	} catch {
		// Not decided is not a pass.
		return false;
	}
}

const labelNames: Record<string, string> = {
	porn: 'Adult content',
	sexual: 'Sexually suggestive',
	nudity: 'Nudity',
	'graphic-media': 'Graphic media',
	gore: 'Graphic media',
	'!hide': 'Hidden by moderators',
	'!warn': 'Content warning',
	'!no-unauthenticated': 'Sign-in required'
};

export function causeLabel(cause: ModerationCause | undefined): string {
	if (!cause) return 'Content warning';
	switch (cause.type) {
		case ModerationCauseType.Blocking:
			return cause.source ? `Blocked by list “${cause.source.name}”` : 'Blocked account';
		case ModerationCauseType.BlockedBy:
			return 'This account has blocked you';
		case ModerationCauseType.MutedPermanent:
			return cause.source ? `Muted by list “${cause.source.name}”` : 'Muted account';
		case ModerationCauseType.MutedTemporary:
			return 'Muted account';
		case ModerationCauseType.MutedKeyword:
			return 'Muted word';
		case ModerationCauseType.Hidden:
			return 'Post hidden by you';
		case ModerationCauseType.Label: {
			const def = cause.labelDef;
			const locale = def.locales.find((l) => l.lang === 'en') ?? def.locales[0];
			return locale?.name || labelNames[def.identifier] || def.identifier;
		}
	}
	return 'Content warning';
}
