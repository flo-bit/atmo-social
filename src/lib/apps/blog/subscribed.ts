import type { ModerationOptions } from '@atcute/bluesky-moderation';
import { parseAtUri } from '#lib/util/uri.js';
import { blogVerdict, type Author } from './moderation.js';
import { isBridged, type BlogPost } from './records.js';

// Recent posts of the publications a reader subscribes to, for the Blog page.

/** Publications read at most (the newest subscriptions), and posts taken from each. */
export const SUBSCRIBED_PUBLICATIONS = 30;
export const SUBSCRIBED_POSTS = 5;
const AT_ONCE = 6;

export type SubscribedRow = {
	post: BlogPost;
	handle: string;
	author: string;
	/** Why the post is covered, in place of its opening. */
	warning?: string;
	/** No pictures of the author's. */
	covered: boolean;
};

type Known = NonNullable<Exclude<Author, false>> & { handle: string; displayName?: string };

/** The publications to read, as account and record key; anything else is not one. */
export function subscribedRefs(uris: readonly string[], most = SUBSCRIBED_PUBLICATIONS) {
	const refs: { did: string; rkey: string }[] = [];
	for (const uri of uris) {
		const parts = parseAtUri(uri);
		if (!parts?.repo.startsWith('did:')) continue;
		refs.push({ did: parts.repo, rkey: parts.rkey });
		if (refs.length >= most) break;
	}
	return refs;
}

/**
 * The posts of subscribed publications, newest first. Authors are looked up first, and only
 * those the app view answers for, and whom the reader's moderation shows, have their server
 * asked: a blocked, hidden or taken-down author's is not. A muted author's posts are left out;
 * a labelled one's are covered. A publication that cannot be read is skipped, unless none can.
 */
export async function subscribedPosts(
	uris: readonly string[],
	options: ModerationOptions,
	deps: {
		authors: (dids: string[]) => Promise<ReadonlyMap<string, Known>>;
		posts: (did: string, rkey: string, most: number) => Promise<BlogPost[]>;
	}
): Promise<SubscribedRow[]> {
	const refs = subscribedRefs(uris);
	if (!refs.length) return [];
	// Throws when authors cannot be looked up: nothing is listed unchecked.
	const authors = await deps.authors(refs.map((ref) => ref.did));
	const allowed = refs.filter((ref) => {
		const author = authors.get(ref.did);
		if (!author || isBridged(author.handle, undefined)) return false;
		const verdict = blogVerdict(author, options, [], ref.did);
		return verdict.state === 'shown' && !verdict.muted;
	});
	const rows: SubscribedRow[] = [];
	let failed = 0;
	const queue = [...allowed];
	const work = async () => {
		for (let ref = queue.shift(); ref; ref = queue.shift()) {
			const author = authors.get(ref.did)!;
			try {
				for (const post of await deps.posts(ref.did, ref.rkey, SUBSCRIBED_POSTS)) {
					const verdict = blogVerdict(author, options, post.labels, ref.did);
					if (verdict.state !== 'shown') continue;
					rows.push({
						post,
						handle: author.handle,
						author: author.displayName || author.handle,
						...(verdict.warning ? { warning: verdict.warning } : {}),
						covered: verdict.covered
					});
				}
			} catch {
				failed++;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(AT_ONCE, allowed.length) }, work));
	if (allowed.length && failed === allowed.length) throw new Error('Could not load these posts');
	return rows.sort(
		(a, b) =>
			Date.parse(b.post.publishedAt) - Date.parse(a.post.publishedAt) ||
			(a.post.rkey < b.post.rkey ? 1 : -1)
	);
}
