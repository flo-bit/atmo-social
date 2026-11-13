<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { feedPager, rowKey, type FeedItem, type FeedSource } from '#lib/feeds.js';
	import type { Feedback } from '#lib/feed-feedback.js';
	import { postUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import InfiniteList from '../InfiniteList.svelte';
	import PostItem from './PostItem.svelte';

	type PostView = AppBskyFeedDefs.PostView;
	let { source, empty = 'No posts yet' }: { source: FeedSource; empty?: string } = $props();

	let pager = $derived(feedPager(source));
	let following = $derived(source.type === 'following');

	type Row = { key: string; item: FeedItem; parent?: PostView; replyTo?: PostView['author'] };

	const isPost = (value: unknown): value is PostView =>
		(value as { $type?: string } | undefined)?.$type === 'app.bsky.feed.defs#postView';
	const followed = (author: PostView['author']) =>
		author.did === session.did || !!author.viewer?.following;

	/** Apply moderation and feed preferences, attach reply context, and drop duplicates. */
	let rows = $derived.by(() => {
		const prefs = session.prefs.feedView;
		const seen = new Set<string>();
		const out: Row[] = [];
		for (const item of pager.items) {
			const { post, reason } = item;
			const repost = reason?.$type === 'app.bsky.feed.defs#reasonRepost';
			const parent = isPost(item.reply?.parent) ? item.reply.parent : undefined;
			const root = isPost(item.reply?.root) ? item.reply.root : undefined;
			const isReply = !!(post.record as { reply?: unknown }).reply;
			if (seen.has(post.uri)) continue;
			if (postUi(post, 'list', session.moderation).filters.length) continue;
			if (following) {
				if (repost && prefs.hideReposts) continue;
				if (isReply && !repost) {
					if (prefs.hideReplies) continue;
					// Replies are only interesting when the viewer follows the conversation.
					if (
						prefs.hideRepliesByUnfollowed &&
						post.author.did !== session.did &&
						!(parent && followed(parent.author) && (!root || followed(root.author)))
					)
						continue;
				}
				if (prefs.hideQuotePosts && !repost) {
					const type = (post.embed as { $type?: string } | undefined)?.$type ?? '';
					if (type.startsWith('app.bsky.embed.record')) continue;
				}
			}
			seen.add(post.uri);
			const key = rowKey(item);
			const showParent =
				!repost &&
				parent &&
				!seen.has(parent.uri) &&
				!postUi(parent, 'list', session.moderation).filters.length;
			if (showParent) seen.add(parent.uri);
			out.push({
				key,
				item,
				parent: showParent ? parent : undefined,
				replyTo: !showParent && isReply && !repost ? parent?.author : undefined
			});
		}
		return out;
	});

	// A newer first page that arrived while the reader was scrolled into a restored list is
	// shown once they are back at the top, where nothing moves under them.
	$effect(() => {
		if (!pager.pending) return;
		const list = pager;
		const swap = () => scrollY < 50 && void list.refresh();
		swap();
		addEventListener('scroll', swap, { passive: true });
		return () => removeEventListener('scroll', swap);
	});

	const feedbackFor = (item: FeedItem): Feedback | undefined =>
		source.type === 'feed'
			? { feed: source.uri, feedContext: item.feedContext, reqId: item.reqId }
			: undefined;
</script>

<!-- Rows are derived from the pager; the list only drives pagination. -->
{#each rows as row (row.key)}
	{#if row.parent}
		<PostItem post={row.parent} lineBelow replyTo={row.item.reply?.grandparentAuthor} />
		<PostItem post={row.item.post} lineAbove feedback={feedbackFor(row.item)} />
	{:else}
		<PostItem
			post={row.item.post}
			reason={row.item.reason}
			replyTo={row.replyTo}
			feedback={feedbackFor(row.item)}
		/>
	{/if}
{/each}
<InfiniteList {pager} {empty} />
