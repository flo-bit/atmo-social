import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { ApiError } from '#lib/api.js';
import { parseAtUri } from '#lib/util/uri.js';

// The comments under a post are the replies to the Bluesky post that announced it, which the
// document names (`bskyPostRef`), as on atmo.blog.

/** How many top-level comments are drawn at first, and added by each "Show more". */
export const COMMENTS_STEP = 20;

/**
 * The announcement whose replies are a post's comments: the document's `bskyPostRef`, when it
 * is a post of the document's own account. Anyone else's post is not taken: its replies were
 * not written about this post, and its author's moderation is not the one the reader passed.
 */
export function commentsPost(
	did: string,
	bskyPost: string | undefined
): { uri: string; did: string; rkey: string } | null {
	const parts = bskyPost ? parseAtUri(bskyPost) : null;
	if (!parts || parts.collection !== 'app.bsky.feed.post' || parts.repo !== did) return null;
	return { uri: bskyPost!, did, rkey: parts.rkey };
}

/**
 * The thread of an announcement, or null when there is none to comment on: the post was
 * deleted, or is not shown to this reader (blocked). Anything else that goes wrong is an
 * error, to be tried again.
 */
export async function loadComments<T extends { thread: { $type?: string } }>(
	read: () => Promise<T>
): Promise<(T & { thread: AppBskyFeedDefs.ThreadViewPost }) | null> {
	try {
		const found = await read();
		return found.thread?.$type === 'app.bsky.feed.defs#threadViewPost'
			? (found as T & { thread: AppBskyFeedDefs.ThreadViewPost })
			: null;
	} catch (error) {
		if (error instanceof ApiError && error.error === 'NotFound') return null;
		throw error;
	}
}
