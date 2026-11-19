import { SvelteMap, SvelteSet } from 'svelte/reactivity';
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
	/** Hidden for everyone by the author of the thread it is in. */
	replyHidden?: boolean;
	/** The viewer's post taken out of this post's quote of it. */
	quoteDetached?: boolean;
};
export type ActivitySubscription = { post: boolean; reply: boolean };
type ProfileShadow = {
	following?: string | null;
	blocking?: string | null;
	muted?: boolean;
	activity?: ActivitySubscription;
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
	hiddenReplies.clear();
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
		replyHidden: s?.replyHidden ?? hiddenReplies.has(post.uri),
		deleted: s?.deleted ?? false
	};
}
/**
 * Replies hidden by their thread's author. The list is on the thread's first post (its gate);
 * the replies themselves do not say, so it is noted whenever such a post is seen.
 */
const hiddenReplies = new SvelteSet<string>();
export function noteHiddenReplies(post: AppBskyFeedDefs.PostView) {
	const hidden = (post.threadgate?.record as { hiddenReplies?: string[] } | undefined)
		?.hiddenReplies;
	for (const uri of hidden ?? []) if (!hiddenReplies.has(uri)) hiddenReplies.add(uri);
}
export const isReplyHidden = (uri: string) => posts.get(uri)?.replyHidden ?? hiddenReplies.has(uri);

type Quoted = { $type?: string; uri?: string };
/** The record a post quotes, as the service shows it. */
function quotedRecord(embed: unknown): Quoted | undefined {
	const view = embed as { $type?: string; record?: Quoted & { record?: Quoted } } | undefined;
	if (view?.$type === 'app.bsky.embed.record#view') return view.record;
	if (view?.$type === 'app.bsky.embed.recordWithMedia#view') return view.record?.record;
}
const DETACHED = 'app.bsky.embed.record#viewDetached';
/** The post by `did` that another post quotes, and whether it has been taken out of the quote. */
export function quoteOf(post: AppBskyFeedDefs.PostView, did: string | null) {
	const quoted = quotedRecord(post.embed);
	if (!did || !quoted?.uri?.startsWith(`at://${did}/app.bsky.feed.post/`)) return;
	return {
		uri: quoted.uri,
		detached: posts.get(post.uri)?.quoteDetached ?? quoted.$type === DETACHED
	};
}
/** A post's embed, with a quote the viewer has just removed their post from shown as removed. */
export function shownEmbed(post: AppBskyFeedDefs.PostView): unknown {
	const quoted = quotedRecord(post.embed);
	if (!posts.get(post.uri)?.quoteDetached || !quoted || quoted.$type === DETACHED)
		return post.embed;
	const removed = { $type: DETACHED, uri: quoted.uri, detached: true };
	const embed = post.embed as { $type: string; record: { record?: unknown } };
	return embed.$type === 'app.bsky.embed.record#view'
		? { ...embed, record: removed }
		: { ...embed, record: { ...embed.record, record: removed } };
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
		activity: s?.activity ?? {
			post: !!viewer?.activitySubscription?.post,
			reply: !!viewer?.activitySubscription?.reply
		},
		followersCount:
			profile.followersCount === undefined
				? undefined
				: adjust(profile.followersCount, viewer?.following, following)
	};
}
