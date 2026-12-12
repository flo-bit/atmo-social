import {
	REVIEW_COLLECTION,
	type ReviewCardModel,
	type ReviewRecordInput,
	type ReviewRef
} from '@atmo-dev/kit/watch-data';
import { resolveDid } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';
import { current, loadAuthor } from '../blog/author.js';
import { IndexError, selfLabelled, xrpc } from './api.js';
import { actorOf, listable } from './moderation.js';
import { reviewForCard } from './records.js';

// A review linked in a post, for Kit's review card. Its author is looked up first, for the
// reader: a review by someone the reader blocked, muted or should not be shown is never asked
// for, and the link stays a link. The review comes from atmo.watch's index only, never from
// its author's server, which could see everyone the link was shown to. `ReviewEmbed.svelte`
// does the same on screen, where the author's verdict follows blocks and mutes as they happen.

/** How long a card waits for the index, as Kit's own loaders do; it stays a link meanwhile. */
export const READ_TIMEOUT = 3000;
/** How long a review the index does not have is taken as missing: it may be indexed shortly. */
export const MISSING_FOR = 60_000;

const reviews = new Map<string, Promise<ReviewCardModel | null>>();

async function fromIndex(did: string, rkey: string): Promise<ReviewCardModel | null> {
	const uri = `at://${did}/${REVIEW_COLLECTION}/${rkey}`;
	let record: Record<string, unknown>;
	try {
		record = await xrpc(
			'watch.atmo.review.getRecord',
			{ uri },
			{ signal: AbortSignal.timeout(READ_TIMEOUT) }
		);
	} catch (error) {
		if (error instanceof IndexError && error.status === 404) return null;
		throw error;
	}
	const value = record.value;
	if (record.uri !== uri || record.did !== did || typeof value !== 'object' || !value) return null;
	if (selfLabelled(value)) return null;
	const review = reviewForCard({
		uri,
		did,
		value: value as ReviewRecordInput['value'],
		likesCount: typeof record.likesCount === 'number' ? record.likesCount : undefined
	});
	return review?.media.title.trim() ? review : null;
}

/**
 * The review as atmo.watch's index has it; null when it has none or it is not one to show.
 * Reviews are public, so one read serves every reader. Kept for the session; one the index did
 * not have for `MISSING_FOR`, and a failed read not at all.
 */
export function indexedReview(did: string, rkey: string): Promise<ReviewCardModel | null> {
	const key = `${did}/${rkey}`;
	let hit = reviews.get(key);
	if (!hit) {
		const read = fromIndex(did, rkey);
		const drop = () => reviews.get(key) === read && reviews.delete(key);
		read.then((review) => review === null && setTimeout(drop, MISSING_FOR), drop);
		reviews.set(key, read);
		hit = read;
	}
	return hit;
}

/** The review to show for a link, or null when there is none to show: once, not on screen. */
export async function loadReview(ref: ReviewRef): Promise<ReviewCardModel | null> {
	const did = await resolveDid(ref.actor);
	const profile = await loadAuthor(did);
	const author = profile && current(profile);
	if (!author || author.did !== did || !listable(author, session.moderation)) return null;
	const review = await indexedReview(did, ref.rkey);
	return review && { ...review, author: actorOf(author, session.moderation) };
}
