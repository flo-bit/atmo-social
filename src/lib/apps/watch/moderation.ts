import type { ModerationOptions } from '@atcute/bluesky-moderation';
import { accountHandle, type WatchActor } from '@atmo-dev/kit/watch-data';
import { profileUi } from '#lib/moderation.js';
import { avatarThumb } from '#lib/util/avatar.js';
import { streamVerdict } from '../streamplace/moderation.js';

// The reader's moderation, applied to the people whose reviews and logs are shown: their
// account as the app view answers for the reader (labels, blocks, mutes). The verdict on the
// account is the one streams and blog posts get (`streamVerdict`).

/** An account as the app view returns it. */
export type Author = {
	did: string;
	handle: string;
	displayName?: string;
	avatar?: string;
	labels?: unknown;
	viewer?: unknown;
};

/**
 * Whether a list may show what this account wrote or logged: only when it is known and nothing
 * stands against it. Blocked, muted, hidden and labelled accounts are left out, as is one
 * whose moderation could not be worked out.
 */
export function listable(author: Author | null | undefined, options: ModerationOptions): boolean {
	if (!author) return false;
	const verdict = streamVerdict(author, options);
	// It answers with nothing at all when it could not decide: that is not a pass.
	if (!('cover' in verdict)) return false;
	return !verdict.hidden && !verdict.muted && !verdict.cover;
}

/** An account as the cards show it. A picture the reader's settings cover is left out. */
export function actorOf(author: Author, options: ModerationOptions): WatchActor {
	const covered = profileUi(author, 'media', options).blurs.length > 0;
	const avatar = covered ? undefined : avatarThumb(author.avatar);
	return {
		did: author.did,
		handle: accountHandle(author.handle, author.did),
		...(author.displayName ? { displayName: author.displayName } : {}),
		...(avatar ? { avatarUrl: avatar } : {})
	};
}

/**
 * The items a list may show, with their author as the app view names them. An item whose
 * author did not come back (taken down, deactivated) is left out. The caller must not get here
 * with a lookup that failed: an empty map leaves every item out.
 */
export function listed<T>(
	items: readonly T[],
	didOf: (item: T) => string,
	authors: ReadonlyMap<string, Author>,
	options: ModerationOptions
): { item: T; author: WatchActor }[] {
	return items.flatMap((item) => {
		const author = authors.get(didOf(item));
		return author && listable(author, options) ? [{ item, author: actorOf(author, options) }] : [];
	});
}
