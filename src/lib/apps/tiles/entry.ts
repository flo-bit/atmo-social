import type { AppBskyActorDefs } from '@atcute/bluesky';
import {
	DisplayContext,
	getDisplayRestrictions,
	moderateProfile,
	type ModerationOptions
} from '@atcute/bluesky-moderation';
import { BSKY_LABELER } from '#lib/api.js';
import { causeLabel, profileListed } from '#lib/moderation.js';
import { tileVerdict } from './verdict.js';
import type { StoreApp } from './store.js';

type Profile = AppBskyActorDefs.ProfileViewDetailed;

/** What the store's lists may show of one mini-app, for this reader. */
export type StoreEntry =
	/** The author is still being looked up, or the reader's label settings are not in. */
	| { kind: 'pending' }
	/** Left out: a blocked, blocking, muted or hidden author, or labels the reader hides. */
	| { kind: 'hidden' }
	/** Nothing of it is shown: under a label, or its author could not be looked up. */
	| { kind: 'covered'; reason: string }
	| {
			kind: 'shown';
			name: string;
			icon?: string;
			screenshot?: string;
			/** How the author is named: their name only where a list of accounts would show it. */
			author: string;
			handle: string;
	  };

/**
 * The store's own labels on a covered mini-app, weighed by the reader's label settings as if
 * Bluesky's moderation service had put them on its author: left out where the reader hides
 * them (adult content while that is off), covered otherwise. Never uncovered here.
 */
function storeLabels(app: StoreApp & { covered: true }, options: ModerationOptions) {
	const labels = app.labels.map((val) => ({
		src: BSKY_LABELER,
		uri: app.pointer.did,
		val,
		cts: app.createdAt ?? new Date(0).toISOString()
	}));
	try {
		const decision = moderateProfile(
			{ did: app.pointer.did, handle: 'handle.invalid', labels } as any,
			options
		);
		const list = getDisplayRestrictions(decision, DisplayContext.ContentList);
		if (list.filters.length) return { hidden: true as const };
		// Covered in any case: named after the label that counts most for this reader.
		const cause = [...decision.causes].sort((a, b) => a.priority - b.priority)[0];
		return { reason: causeLabel(cause) };
	} catch {
		return { reason: 'Content warning' };
	}
}

/**
 * Whether, and how much of, a mini-app from the store may be shown. Nothing of it before its
 * author, as the app view answers for this reader (`author`), and the reader's label settings
 * (`ready`) are in. A failed lookup (`failed`) stays covered, and so does a mini-app the store
 * covered; neither is ever filled in from elsewhere. The author's account decides as it does
 * for a card in a post (`tileVerdict`): a block, a mute or a hiding label leaves it out, a
 * warning covers it.
 */
export function storeEntry(
	app: StoreApp,
	{
		author,
		failed = false,
		ready,
		options
	}: { author?: Profile; failed?: boolean; ready: boolean; options: ModerationOptions }
): StoreEntry {
	if (!ready) return { kind: 'pending' };
	const stub = app.covered ? storeLabels(app, options) : undefined;
	if (stub && 'hidden' in stub) return { kind: 'hidden' };
	if (!author || author.did !== app.pointer.did) {
		if (failed) return { kind: 'covered', reason: 'The author’s account is unavailable.' };
		return { kind: 'pending' };
	}
	const verdict = tileVerdict(author, options);
	if (!verdict.playable) return { kind: 'hidden' };
	if (app.covered) return { kind: 'covered', reason: stub?.reason ?? 'Content warning' };
	if (verdict.warning) return { kind: 'covered', reason: verdict.warning };
	const handle = author.handle && author.handle !== 'handle.invalid' ? author.handle : author.did;
	return {
		kind: 'shown',
		name: app.name,
		icon: app.icon,
		screenshot: app.screenshot,
		author: (profileListed(author, options) && author.displayName?.trim()) || `@${handle}`,
		handle
	};
}
