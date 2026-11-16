<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { feedPager, rowKey, type FeedItem, type FeedSource } from '#lib/feeds.js';
	import type { Feedback } from '#lib/feed-feedback.js';
	import { postUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { publications } from '#lib/state/publications.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import PublicationRow from './PublicationRow.svelte';
	import InfiniteList from '../InfiniteList.svelte';
	import PostItem from './PostItem.svelte';

	type PostView = AppBskyFeedDefs.PostView;
	let {
		source,
		empty = 'No posts yet',
		active = true,
		local = false
	}: {
		source: FeedSource;
		empty?: string;
		active?: boolean;
		local?: boolean;
	} = $props();

	let pager = $derived(feedPager(source));
	let following = $derived(source.type === 'following');
	let serverUris = $derived(new Set(pager.items.map((item) => item.post.uri)));
	let ownPosts = $derived(
		publications.items.filter((entry) => {
			if (entry.did !== session.did || (entry.status === 'sent' && serverUris.has(entry.post.uri)))
				return false;
			if (local) return !entry.replyTo || entry.status !== 'sent';
			return (
				source.type === 'author' &&
				source.actor === session.did &&
				(source.filter === 'posts_with_replies' ||
					(!entry.replyTo && source.filter === 'posts_and_author_threads'))
			);
		})
	);
	let localUris = $derived(new Set(ownPosts.map((entry) => entry.post.uri)));

	type Thread = { index: number; count: number };
	type Row = {
		key: string;
		item: FeedItem;
		parent?: PostView;
		replyTo?: PostView['author'];
		thread?: Thread;
		parentThread?: Thread;
	};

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
			if (seen.has(post.uri) || localUris.has(post.uri)) continue;
			const author = profileState(post.author);
			if (source.type !== 'author' && (author.muted || author.blocking)) continue;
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
			// Threads of one post are not worth numbering.
			const { opThreadPostIndex: index, opThreadPostCount: count } = item;
			const thread = index && count && count > 1 ? { index, count } : undefined;
			out.push({
				key,
				item,
				parent: showParent ? parent : undefined,
				replyTo: !showParent && isReply ? parent?.author : undefined,
				thread,
				parentThread:
					thread && thread.index > 1 && parent?.author.did === post.author.did
						? { index: thread.index - 1, count: thread.count }
						: undefined
			});
		}
		return out;
	});

	// A newer first page that arrived while the reader was scrolled into a restored list is
	// shown once they are back at the top, where nothing moves under them.
	$effect(() => {
		if (!active || !pager.pending) return;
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

{#each ownPosts as entry (entry.post.uri)}<PublicationRow {entry} />{/each}
<!-- Rows are derived from the pager; the list only drives pagination. -->
{#each rows as row (row.key)}
	{#if row.parent}
		<PostItem
			post={row.parent}
			lineBelow
			replyTo={row.item.reply?.grandparentAuthor}
			thread={row.parentThread}
		/>
		<PostItem post={row.item.post} lineAbove thread={row.thread} feedback={feedbackFor(row.item)} />
	{:else}
		<PostItem
			post={row.item.post}
			reason={row.item.reason}
			replyTo={row.replyTo}
			thread={row.thread}
			feedback={feedbackFor(row.item)}
		/>
	{/if}
{/each}
<InfiniteList {pager} empty={ownPosts.length ? '' : empty} {active} />
