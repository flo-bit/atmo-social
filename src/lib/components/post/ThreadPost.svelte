<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import type { ThreadNumber } from '#lib/prefetch.js';
	import { isReplyHidden } from '#lib/state/shadow.svelte.js';
	import { ago, displayName, fullDate } from '#lib/util/format.js';
	import { postHref, profileHref } from '#lib/util/uri.js';
	import UserAvatar from '../UserAvatar.svelte';
	import PostActions from './PostActions.svelte';
	import ThreadReply from './ThreadReply.svelte';

	// A post around the focused one in a thread: above it, or among its replies.
	let {
		post,
		thread,
		lineAbove = false,
		lineBelow = false,
		spaced = lineAbove,
		onreply
	}: {
		post: AppBskyFeedDefs.PostView;
		/** Position in the author's own thread. */
		thread?: ThreadNumber;
		lineAbove?: boolean;
		lineBelow?: boolean;
		/** Set apart from what is above it. */
		spaced?: boolean;
		onreply?: () => void;
	} = $props();

	let created = $derived((post.record as { createdAt?: string }).createdAt ?? post.indexedAt);
	const line =
		'pointer-events-none absolute left-[13px] border-l-2 border-base-300 dark:border-base-700';
</script>

<article
	class="relative min-w-0 rounded-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300 {spaced
		? 'pt-3'
		: ''}"
	data-post-uri={post.uri}
>
	{#if lineAbove}<span data-thread-line aria-hidden="true" class="{line} top-0 h-2"></span>{/if}
	{#if lineBelow}<span
			data-thread-line
			aria-hidden="true"
			class="{line} bottom-0 {spaced ? 'top-11' : 'top-8'}"
		></span>{/if}
	<div class="flex min-w-0 items-center gap-2.5 text-sm">
		<UserAvatar profile={post.author} size={28} />
		<span class="flex min-w-0 items-baseline gap-x-1.5">
			<a
				href={profileHref(post.author)}
				class="max-w-[65%] shrink-0 truncate font-medium hover:underline"
				>{displayName(post.author)}</a
			><span class="min-w-0 truncate muted">@{post.author.handle}</span><span
				class="muted"
				aria-hidden="true">·</span
			><a href={postHref(post)} class="shrink-0 muted hover:underline"
				><time datetime={created} title={fullDate(created)}>{ago(created)}</time></a
			>
		</span>
	</div>
	<div class="min-w-0 pt-0.5 pl-[38px]">
		{#if isReplyHidden(post.uri)}
			<p class="text-xs muted">Hidden by the thread's author</p>
		{/if}
		<ThreadReply {post} {thread} />
		<PostActions {post} {onreply} />
	</div>
</article>
