<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import type { ThreadNumber } from '#lib/prefetch.js';
	import { isReplyHidden } from '#lib/state/shadow.svelte.js';
	import { ago, displayName, fullDate, plural } from '#lib/util/format.js';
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
		folded = false,
		hidden = 0,
		onfold,
		onreply,
		reply = false
	}: {
		post: AppBskyFeedDefs.PostView;
		/** Position in the author's own thread. */
		thread?: ThreadNumber;
		lineAbove?: boolean;
		lineBelow?: boolean;
		/** Set apart from what is above it. */
		spaced?: boolean;
		/** Reduced to its author line. */
		folded?: boolean;
		/** Replies folded away with it. */
		hidden?: number;
		/** Fold the post and what is below it, or bring them back. */
		onfold?: (event: MouseEvent) => void;
		onreply?: () => void;
		/** Among the replies to a post, not above it: see `ThreadReply`. */
		reply?: boolean;
	} = $props();

	let created = $derived((post.record as { createdAt?: string }).createdAt ?? post.indexedAt);
	const line =
		'pointer-events-none absolute left-[11px] border-l-2 border-base-300 dark:border-base-700';
	const focus =
		'focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300';
	let replies = $derived(hidden ? `${hidden} ${plural(hidden, 'reply', 'replies')}` : '');
</script>

<article
	class="relative min-w-0 rounded-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300 {spaced
		? 'pt-3'
		: ''}"
	data-post-uri={post.uri}
>
	{#if lineAbove}<span data-thread-line aria-hidden="true" class="{line} top-0 h-2"></span>{/if}
	{#if lineBelow}<span
			data-thread-line="below"
			aria-hidden="true"
			class="{line} bottom-0 {spaced ? 'top-10' : 'top-7'}"
		></span>{/if}
	<!-- The strip under the avatar folds the post. -->
	{#if onfold && !folded && lineBelow}<button
			type="button"
			class="absolute bottom-0 left-0.5 z-1 w-5 cursor-pointer rounded-ui {focus} {spaced
				? 'top-10'
				: 'top-7'}"
			aria-expanded="true"
			aria-label="Hide {displayName(post.author)}'s reply{replies && ` and ${replies}`}"
			data-thread-toggle={post.uri}
			onclick={onfold}
		></button>{/if}
	<div class="flex min-w-0 items-center gap-2 text-sm">
		<UserAvatar profile={post.author} size={24} />
		<span class="flex min-w-0 items-baseline gap-x-1.5">
			<a
				href={profileHref(post.author)}
				class="max-w-[65%] shrink-0 truncate font-medium hover-action"
			>
				{displayName(post.author)}
			</a><span class="min-w-0 truncate muted">@{post.author.handle}</span><span
				class="muted"
				aria-hidden="true"
			>
				·
			</span><a href={postHref(post)} class="shrink-0 hover-action muted">
				<time datetime={created} title={fullDate(created)}>{ago(created)}</time>
			</a>
		</span>
		{#if folded}<button
				type="button"
				class="shrink-0 cursor-pointer rounded-ui text-xs font-medium action {focus}"
				aria-expanded="false"
				data-thread-toggle={post.uri}
				onclick={onfold}
			>
				Show{replies && ` +${replies}`}
			</button>{/if}
	</div>
	{#if !folded}
		<!-- Beside a line down to the next post, the post moves in. -->
		<div class="min-w-0 pt-0.5 {lineBelow ? 'pl-8' : ''}">
			{#if isReplyHidden(post.uri)}
				<p class="text-xs muted">Hidden by the thread's author</p>
			{/if}
			<ThreadReply {post} {thread} {reply} />
			<PostActions {post} {onreply} />
		</div>
	{/if}
</article>
