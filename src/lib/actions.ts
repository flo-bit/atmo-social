import type { AppBskyFeedDefs } from '@atcute/bluesky';
import { errorMessage, post as call } from './api.js';
import { noteLibrary } from './state/library.svelte.js';
import { patchPost, patchProfile, postState, profileState } from './state/shadow.svelte.js';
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
