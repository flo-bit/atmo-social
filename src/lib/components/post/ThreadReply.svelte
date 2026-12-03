<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import { postUi, replyUi } from '#lib/moderation.js';
	import { seedPost, type ThreadNumber } from '#lib/prefetch.js';
	import { session } from '#lib/state/session.svelte.js';
	import { currentPost } from '#lib/state/shadow.svelte.js';
	import { postHref } from '#lib/util/uri.js';
	import Labels from './Labels.svelte';
	import PostBody from './PostBody.svelte';

	// What a post says, without its author or actions; pressing it opens the post's own thread.
	let {
		post,
		thread,
		note,
		large = false,
		bleed,
		reply = false
	}: {
		post: AppBskyFeedDefs.PostView;
		thread?: ThreadNumber;
		/** A quiet remark set after the last word. */
		note?: Snippet;
		large?: boolean;
		bleed?: `${number}px ${number}px`;
		/**
		 * It is shown as an answer to another post, not asked for by itself: a muted account's
		 * is then covered until Show (`replyUi`).
		 */
		reply?: boolean;
	} = $props();

	let href = $derived(postHref(post));
	let ui = $derived(
		(reply ? replyUi(currentPost(post), session.moderation) : null) ??
			postUi(post, 'view', session.moderation)
	);

	function open(event: MouseEvent) {
		if ((event.target as HTMLElement).closest('a,button,video,input,[data-no-nav],[data-quote]'))
			return;
		if (getSelection()?.toString()) return;
		if (event.metaKey || event.ctrlKey) window.open(href, '_blank');
		else void goto(href);
	}
</script>

<!-- The timestamp above links to the same place for keyboard and screen reader users. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	class="cursor-pointer"
	data-prefetch={href}
	onpointerenter={() => seedPost(post)}
	ontouchstart={() => seedPost(post)}
	onclick={open}
>
	<Labels {ui} class="mb-1" />
	<PostBody {post} {ui} {thread} {note} {large} {bleed} />
</div>
