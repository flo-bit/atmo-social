import type { AppBskyActorDefs } from '@atcute/bluesky';
import {
	REVIEW_COLLECTION,
	reviewFromRecord,
	type ReviewCardModel,
	type ReviewRef
} from '@atmo-dev/kit/watch-data';
import { resolveDid } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';
import { current, loadAuthor } from '../blog/author.js';
import { selfLabelled, xrpc, type IndexedReview } from './api.js';
import { actorOf, listable } from './moderation.js';

// A review linked in a post, for Kit's review card. Its author is looked up first, for the
// reader: a review by someone the reader blocked, muted or should not be shown is never asked
// for, and the link stays a link. The review comes from atmo.watch's index only, never from
// its author's server, which could see everyone the link was shown to.

/** How long a card waits for the index, as Kit's own loaders do; it stays a link meanwhile. */
export const READ_TIMEOUT = 3000;

const authors = new Map<string, Promise<AppBskyActorDefs.ProfileViewDetailed | null>>();
const reviews = new Map<string, Promise<ReviewCardModel | null>>();

/** Kept for the session; a failed lookup is asked again next time. */
function remember<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>) {
	let hit = cache.get(key);
	if (!hit) {
		hit = load();
		hit.catch(() => cache.delete(key));
		cache.set(key, hit);
	}
	return hit;
}

/** The review as the index has it; null when it has none (yet) or it is not one to show. */
async function fromIndex(did: string, rkey: string): Promise<ReviewCardModel | null> {
	const uri = `at://${did}/${REVIEW_COLLECTION}/${rkey}`;
	let record: IndexedReview;
	try {
		record = await xrpc<IndexedReview>(
			'watch.atmo.review.getRecord',
			{ uri },
			{ signal: AbortSignal.timeout(READ_TIMEOUT) }
		);
	} catch (error) {
		if ((error as { status?: number }).status === 404) return null;
		throw error;
	}
	if (record.uri !== uri || record.did !== did || selfLabelled(record.value)) return null;
	return reviewFromRecord(record) ?? null;
}

/** The review to show for a link, or null when there is none to show. */
export async function loadReview(ref: ReviewRef): Promise<ReviewCardModel | null> {
	const did = await resolveDid(ref.actor);
	const author = await remember(authors, `${session.did ?? ''}|${did}`, () => loadAuthor(did));
	// Blocks and mutes made in this session count at once.
	if (!author || author.did !== did || !listable(current(author), session.moderation)) return null;
	const review = await remember(reviews, `${did}/${ref.rkey}`, () => fromIndex(did, ref.rkey));
	if (!review?.media.title.trim()) return null;
	return { ...review, author: actorOf(author, session.moderation) };
}
