<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { Button, Icon } from '@atmo-dev/kit';
	import { ArrowUp } from '@sketchyicons/svelte';
	import {
		feedPager,
		peekLatest,
		rowKey,
		sourceKey,
		type FeedItem,
		type FeedSource
	} from '#lib/feeds.js';
	import type { Feedback } from '#lib/feed-feedback.js';
	import { postUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import InfiniteList from '../InfiniteList.svelte';
	import PostItem from './PostItem.svelte';

	type PostView = AppBskyFeedDefs.PostView;
	let {
		source,
		empty = 'No posts yet',
		poll = false
	}: {
		source: FeedSource;
		empty?: string;
		/** Periodically check for newer posts and offer to load them. */
		poll?: boolean;
	} = $props();

	let pager = $derived(feedPager(source));
	let following = $derived(source.type === 'following');
	let hasNew = $state(false);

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

	$effect(() => {
		if (!poll) return;
		const current = source;
		const key = sourceKey(current);
		hasNew = false;
		const timer = setInterval(async () => {
			if (document.visibilityState !== 'visible' || !pager.loaded || hasNew) return;
			try {
				const latest = await peekLatest(current);
				const first = pager.items.find((i) => i.reason?.$type !== 'app.bsky.feed.defs#reasonPin');
				if (key === sourceKey(source) && latest && first && latest !== rowKey(first)) hasNew = true;
			} catch {
				/* try again on the next tick */
			}
		}, 60_000);
		return () => clearInterval(timer);
	});

	const feedbackFor = (item: FeedItem): Feedback | undefined =>
		source.type === 'feed'
			? { feed: source.uri, feedContext: item.feedContext, reqId: item.reqId }
			: undefined;

	export async function refresh() {
		hasNew = false;
		scrollTo({ top: 0 });
		await pager.refresh();
	}
</script>

{#if hasNew || pager.pending}
	<div
		class="pointer-events-none sticky top-[calc(var(--header,3.5rem)+0.75rem)] z-20 flex h-0 justify-center"
	>
		<Button size="sm" class="pointer-events-auto h-fit" onclick={refresh}>
			<Icon img={ArrowUp} size={15} /> New posts
		</Button>
	</div>
{/if}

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
