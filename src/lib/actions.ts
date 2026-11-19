import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { ApiError, errorMessage, get, post as call } from './api.js';
import { noteLibrary } from './state/library.svelte.js';
import {
	patchPost,
	patchProfile,
	postState,
	profileState,
	quoteOf,
	type ActivitySubscription
} from './state/shadow.svelte.js';
import { session } from './state/session.svelte.js';
import { setPref } from './state/prefs.js';
import { toast } from './state/toast.svelte.js';
import { parseAtUri } from './util/uri.js';

type PostView = AppBskyFeedDefs.PostView;
import type { Profile } from './types.js';

export async function createRecord(
	collection: string,
	record: Record<string, unknown>,
	rkey?: string
) {
	return call('com.atproto.repo.createRecord', {
		repo: session.did!,
		collection,
		rkey,
		record: { $type: collection, ...record }
	});
}
export async function putRecord(
	collection: string,
	rkey: string,
	record: Record<string, unknown>,
	swapRecord?: string
) {
	return call('com.atproto.repo.putRecord', {
		repo: session.did!,
		collection,
		rkey,
		swapRecord,
		record: { $type: collection, ...record }
	});
}
export async function deleteRecord(uri: string) {
	const p = parseAtUri(uri);
	if (!p) throw new Error('Invalid record');
	await call('com.atproto.repo.deleteRecord', {
		repo: p.repo,
		collection: p.collection,
		rkey: p.rkey
	});
}
const now = () => new Date().toISOString();
const ref = (post: PostView) => ({ uri: post.uri, cid: post.cid });

/** Apply an optimistic change, run the request, and roll back with a message if it fails. */
async function optimistic<T>(
	apply: () => void,
	revert: () => void,
	run: () => Promise<T>
): Promise<T | undefined> {
	apply();
	try {
		return await run();
	} catch (e) {
		revert();
		toast(errorMessage(e));
	}
}

// Serialize toggles per subject so rapid clicks cannot create duplicate records.
const busy = new Set<string>();
async function once(key: string, run: () => Promise<void>) {
	if (busy.has(key)) return;
	busy.add(key);
	try {
		await run();
	} finally {
		busy.delete(key);
	}
}

export function toggleLike(post: PostView) {
	if (!session.require()) return;
	return once(`like:${post.uri}`, async () => {
		const { like } = postState(post);
		if (like) {
			await optimistic(
				() => patchPost(post.uri, { like: null }),
				() => patchPost(post.uri, { like }),
				() => deleteRecord(like).then(() => noteLibrary('likes', post, false))
			);
		} else {
			const res = await optimistic(
				() => patchPost(post.uri, { like: 'pending' }),
				() => patchPost(post.uri, { like: null }),
				() => createRecord('app.bsky.feed.like', { subject: ref(post), createdAt: now() })
			);
			if (res) patchPost(post.uri, { like: res.uri });
			if (res) noteLibrary('likes', post, true);
		}
	});
}

export function toggleRepost(post: PostView) {
	if (!session.require()) return;
	return once(`repost:${post.uri}`, async () => {
		const { repost } = postState(post);
		if (repost) {
			await optimistic(
				() => patchPost(post.uri, { repost: null }),
				() => patchPost(post.uri, { repost }),
				() => deleteRecord(repost).then(() => noteLibrary('reposts', post, false))
			);
		} else {
			const res = await optimistic(
				() => patchPost(post.uri, { repost: 'pending' }),
				() => patchPost(post.uri, { repost: null }),
				() => createRecord('app.bsky.feed.repost', { subject: ref(post), createdAt: now() })
			);
			if (res) patchPost(post.uri, { repost: res.uri });
			if (res) noteLibrary('reposts', post, true);
		}
	});
}

export function toggleBookmark(post: PostView) {
	if (!session.require()) return;
	return once(`bookmark:${post.uri}`, async () => {
		const { bookmarked } = postState(post);
		await optimistic(
			() => patchPost(post.uri, { bookmarked: !bookmarked }),
			() => patchPost(post.uri, { bookmarked }),
			() =>
				(bookmarked
					? call('app.bsky.bookmark.deleteBookmark', { uri: post.uri })
					: call('app.bsky.bookmark.createBookmark', ref(post))
				).then(() => noteLibrary('bookmarks', post, !bookmarked))
		);
		if (!bookmarked) toast('Saved');
	});
}

export async function deletePost(post: PostView) {
	const done = await optimistic(
		() => patchPost(post.uri, { deleted: true }),
		() => patchPost(post.uri, { deleted: false }),
		async () => (await deleteRecord(post.uri), true)
	);
	if (done) noteLibrary('posts', post, false);
	if (done) toast('Post deleted');
	return !!done;
}

export async function toggleThreadMute(post: PostView) {
	const { threadMuted } = postState(post);
	const root = (post.record as any)?.reply?.root?.uri ?? post.uri;
	await optimistic(
		() => patchPost(post.uri, { threadMuted: !threadMuted }),
		() => patchPost(post.uri, { threadMuted }),
		() => call(threadMuted ? 'app.bsky.graph.unmuteThread' : 'app.bsky.graph.muteThread', { root })
	);
	toast(threadMuted ? 'Thread unmuted' : 'Thread muted');
}

/**
 * Change one list on the gate record that belongs to one of the viewer's posts. The record is
 * read fresh and written back only if it has not changed meanwhile, so its other rules stay
 * as they were. A gate left with nothing to say is deleted.
 */
async function editGate(
	collection: 'app.bsky.feed.threadgate' | 'app.bsky.feed.postgate',
	subject: string,
	field: 'hiddenReplies' | 'detachedEmbeddingUris',
	uri: string,
	listed: boolean
) {
	const rkey = parseAtUri(subject)!.rkey;
	let existing: { value: Record<string, unknown>; cid?: string } | undefined;
	try {
		existing = await get('com.atproto.repo.getRecord', { repo: session.did, collection, rkey });
	} catch (e) {
		if (!(e instanceof ApiError && e.error === 'RecordNotFound')) throw e;
	}
	const before = (existing?.value[field] as string[] | undefined) ?? [];
	const list = [...before.filter((each) => each !== uri), ...(listed ? [uri] : [])];
	const record: Record<string, unknown> = {
		...(existing?.value ?? { post: subject, createdAt: now() }),
		[field]: list
	};
	if (!list.length) delete record[field];
	const rules = collection === 'app.bsky.feed.threadgate' ? 'allow' : 'embeddingRules';
	const empty =
		!list.length &&
		(rules === 'allow' ? !(rules in record) : !(record[rules] as unknown[] | undefined)?.length);
	if (empty) {
		if (existing)
			await call('com.atproto.repo.deleteRecord', {
				repo: session.did!,
				collection,
				rkey,
				swapRecord: existing.cid
			});
		return;
	}
	await putRecord(collection, rkey, record, existing?.cid);
}

/** The thread a reply is in, when the viewer started it and may hide replies there. */
export function ownThreadOf(post: PostView): string | undefined {
	const root = (post.record as { reply?: { root?: { uri?: string } } }).reply?.root?.uri;
	return session.did && root?.startsWith(`at://${session.did}/`) ? root : undefined;
}

/** Hide a reply from the viewer's thread for everyone, or show it again. */
export async function toggleReplyHidden(post: PostView) {
	const root = ownThreadOf(post);
	if (!root) return;
	const { replyHidden } = postState(post);
	const done = await optimistic(
		() => patchPost(post.uri, { replyHidden: !replyHidden }),
		() => patchPost(post.uri, { replyHidden }),
		async () => (
			await editGate('app.bsky.feed.threadgate', root, 'hiddenReplies', post.uri, !replyHidden),
			true
		)
	);
	if (done) toast(replyHidden ? 'Reply shown' : 'Reply hidden for everyone');
}

/** Take the viewer's post out of another post's quote of it, or put it back. */
export async function toggleQuoteDetached(post: PostView) {
	const quote = quoteOf(post, session.did);
	if (!quote) return;
	const done = await optimistic(
		() => patchPost(post.uri, { quoteDetached: !quote.detached }),
		() => patchPost(post.uri, { quoteDetached: quote.detached }),
		async () => (
			await editGate(
				'app.bsky.feed.postgate',
				quote.uri,
				'detachedEmbeddingUris',
				post.uri,
				!quote.detached
			),
			true
		)
	);
	if (done) toast(quote.detached ? 'Your post is back in the quote' : 'Your post was removed');
}

export async function hidePost(post: PostView) {
	try {
		await session.updatePrefs((raw) => {
			const items = raw.find((p) => p.$type === 'app.bsky.actor.defs#hiddenPostsPref')?.items ?? [];
			return setPref(raw, 'hiddenPostsPref', { items: [...new Set([...items, post.uri])] });
		});
		toast('Post hidden');
	} catch (e) {
		toast(errorMessage(e));
	}
}

export function toggleFollow(profile: Profile) {
	if (!session.require()) return;
	return once(`follow:${profile.did}`, async () => {
		const { following } = profileState(profile);
		if (following) {
			await optimistic(
				() => patchProfile(profile.did, { following: null }),
				() => patchProfile(profile.did, { following }),
				() => deleteRecord(following)
			);
		} else {
			const res = await optimistic(
				() => patchProfile(profile.did, { following: 'pending' }),
				() => patchProfile(profile.did, { following: null }),
				() => createRecord('app.bsky.graph.follow', { subject: profile.did, createdAt: now() })
			);
			if (res) patchProfile(profile.did, { following: res.uri });
		}
	});
}

/** Be notified of an account's posts, of its replies too, or of neither. */
export async function setActivitySubscription(profile: Profile, activity: ActivitySubscription) {
	if (!session.require()) return;
	const before = profileState(profile).activity;
	await optimistic(
		() => patchProfile(profile.did, { activity }),
		() => patchProfile(profile.did, { activity: before }),
		() =>
			call('app.bsky.notification.putActivitySubscription', {
				subject: profile.did,
				activitySubscription: activity
			})
	);
}

export async function toggleMute(profile: Profile) {
	if (!session.require()) return;
	const { muted } = profileState(profile);
	await optimistic(
		() => patchProfile(profile.did, { muted: !muted }),
		() => patchProfile(profile.did, { muted }),
		() =>
			call(muted ? 'app.bsky.graph.unmuteActor' : 'app.bsky.graph.muteActor', {
				actor: profile.did
			})
	);
	toast(muted ? 'Account unmuted' : 'Account muted');
}

export async function toggleBlock(profile: Profile) {
	if (!session.require()) return;
	const { blocking } = profileState(profile);
	if (blocking) {
		await optimistic(
			() => patchProfile(profile.did, { blocking: null }),
			() => patchProfile(profile.did, { blocking }),
			() => deleteRecord(blocking)
		);
		toast('Account unblocked');
	} else {
		const res = await optimistic(
			() => patchProfile(profile.did, { blocking: 'pending', following: null }),
			() => patchProfile(profile.did, { blocking: null }),
			() => createRecord('app.bsky.graph.block', { subject: profile.did, createdAt: now() })
		);
		if (res) {
			patchProfile(profile.did, { blocking: res.uri });
			toast('Account blocked');
		}
	}
}

export async function copy(text: string, message = 'Copied') {
	try {
		await navigator.clipboard.writeText(text);
		toast(message);
	} catch {
		toast('Could not copy');
	}
}
export async function share(path: string) {
	const url = new URL(path, location.origin).toString();
	if (navigator.share && matchMedia('(pointer: coarse)').matches) {
		try {
			await navigator.share({ url });
		} catch {
			/* dismissed */
		}
	} else await copy(url, 'Link copied');
}
