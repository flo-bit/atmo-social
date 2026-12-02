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
