import { SvelteMap } from 'svelte/reactivity';
import type { AppBskyFeedDefs } from '@atcute/bluesky';
import type { Profile } from '../types.js';

/**
 * Local overrides for viewer state. Server views are immutable snapshots that appear in many
 * lists at once; mutations are recorded here so every copy updates immediately.
 */
type PostShadow = {
	like?: string | null;
	repost?: string | null;
	bookmarked?: boolean;
	threadMuted?: boolean;
	pinned?: boolean;
	deleted?: boolean;
	replyCount?: number;
};
type ProfileShadow = {
	following?: string | null;
	blocking?: string | null;
	muted?: boolean;
};

const posts = new SvelteMap<string, PostShadow>();
const profiles = new SvelteMap<string, ProfileShadow>();

export function patchPost(uri: string, patch: PostShadow) {
	posts.set(uri, { ...posts.get(uri), ...patch });
}
export function patchProfile(did: string, patch: ProfileShadow) {
	profiles.set(did, { ...profiles.get(did), ...patch });
}
export function clearShadows() {
	posts.clear();
	profiles.clear();
}

const adjust = (count: number | undefined, before: unknown, after: unknown) =>
	Math.max(0, (count ?? 0) + (after && !before ? 1 : !after && before ? -1 : 0));

export function postState(post: AppBskyFeedDefs.PostView) {
	const s = posts.get(post.uri);
	const viewer = post.viewer;
	const like = s?.like !== undefined ? s.like : (viewer?.like ?? null);
	const repost = s?.repost !== undefined ? s.repost : (viewer?.repost ?? null);
	return {
		like,
		repost,
		likeCount: adjust(post.likeCount, viewer?.like, like),
		repostCount: adjust(post.repostCount, viewer?.repost, repost),
		replyCount: Math.max(post.replyCount ?? 0, s?.replyCount ?? 0),
		quoteCount: post.quoteCount ?? 0,
		bookmarked: s?.bookmarked ?? viewer?.bookmarked ?? false,
		threadMuted: s?.threadMuted ?? viewer?.threadMuted ?? false,
		pinned: s?.pinned ?? viewer?.pinned ?? false,
		deleted: s?.deleted ?? false
	};
}
/** An acknowledged local reply must not be counted twice when a fresh view arrives. */
export function incrementReplies(post: AppBskyFeedDefs.PostView) {
	patchPost(post.uri, { replyCount: postState(post).replyCount + 1 });
}

export const isDeleted = (uri: string) => posts.get(uri)?.deleted === true;

export function profileState(profile: Profile) {
	const s = profiles.get(profile.did);
	const viewer = profile.viewer;
	const following = s?.following !== undefined ? s.following : (viewer?.following ?? null);
	return {
		following,
		followedBy: viewer?.followedBy ?? null,
		blocking: s?.blocking !== undefined ? s.blocking : (viewer?.blocking ?? null),
		blockedBy: viewer?.blockedBy ?? false,
		muted: s?.muted ?? viewer?.muted ?? false,
		followersCount:
			profile.followersCount === undefined
				? undefined
				: adjust(profile.followersCount, viewer?.following, following)
	};
}
