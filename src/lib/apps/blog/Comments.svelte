<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { Button } from '@atmo-dev/kit';
	import PostActions from '#lib/components/post/PostActions.svelte';
	import PublicationRow from '#lib/components/post/PublicationRow.svelte';
	import ThreadTree from '#lib/components/post/ThreadTree.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { postUi } from '#lib/moderation.js';
	import { THREAD_DEPTH, threadQuery } from '#lib/prefetch.js';
	import { publications } from '#lib/state/publications.svelte.js';
	import { query, seed } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { isDeleted } from '#lib/state/shadow.svelte.js';
	import {
		anchorReplyKey,
		inlineReply,
		onPullRefresh,
		settings,
		startReply,
		threadViews
	} from '#lib/state/ui.svelte.js';
	import { ReplyTree } from '#lib/thread-replies.svelte.js';
	import { postHref } from '#lib/util/uri.js';
	import { COMMENTS_STEP, loadComments } from './comments.js';

	// The comments under a blog post: the replies to the Bluesky post that announced it, drawn
	// by the thread page's own components, so they look and behave as replies do everywhere
	// (likes, reposts, replying, moderation, hidden replies, the reader's thread settings).
	// The thread is asked for when the reader comes near the end of the post, not on open. A
	// deleted announcement leaves no section at all.
	let { post }: { post: { uri: string; did: string; rkey: string } } = $props();

	let seen = $state(false);
	function near(node: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				seen = true;
				observer.disconnect();
			},
			{ rootMargin: '600px 0px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}

	let thread = $derived.by(() => {
		if (!seen) return undefined;
		const [key, read] = threadQuery(post.did, post.rkey);
		return query(`blog:comments:${post.uri}`, async () => {
			const found = await loadComments(read);
			// The thread page opens with what was read here, and reads it again.
			if (found) seed(key, found);
			return found;
		});
	});
	$effect(() => {
		const current = thread;
		if (current) return onPullRefresh(() => current.reload());
	});
	let root = $derived(thread?.data ?? undefined);
	let announcement = $derived(root?.thread.post);
	// An announcement the reader's moderation leaves out, or one deleted in this session.
	let gone = $derived(
		thread?.data === null ||
			(!!announcement &&
				(isDeleted(announcement.uri) ||
					postUi(announcement, 'view', session.moderation).filters.length > 0))
	);

	const replies = new ReplyTree(
		() => root?.thread,
		() => threadViews.get(post.uri) ?? settings.threadView
	);
	const narrow = new MediaQuery('max-width: 480px');
	// A long thread is not drawn whole under a post.
	let limit = $derived.by(() => (void post.uri, COMMENTS_STEP));
	let shown = $derived(replies.tree.slice(0, limit));
	// The reader's own new comments, shown at once, until the thread has them.
	let local = $derived(
		publications.items.filter(
			(entry) =>
				entry.did === session.did &&
				entry.replyTo?.uri === post.uri &&
				!replies.tree.some((reply) => reply.uri === entry.post.uri)
		)
	);
	const reload = () => thread?.reload();
	let href = $derived(postHref(announcement ?? { uri: post.uri }));
</script>

{#if !gone}
	<section aria-labelledby="comments-heading" class="mt-14" data-blog-comments {@attach near}>
		<div class="flex items-baseline justify-between gap-4">
			<h2 id="comments-heading" class="text-xl font-semibold tracking-tight">Comments</h2>
			<a {href} class="text-sm hover-action muted">Open thread</a>
		</div>
		{#if announcement}
			<!-- Set as on the thread page; the rows bring their own space at the sides. -->
			<div class="-mx-4 mt-2">
				<div class="border-b line px-4">
					<PostActions
						post={announcement}
						large
						onreply={reload}
						replyKey={anchorReplyKey(post.uri)}
					/>
				</div>
				{#if announcement.viewer?.replyDisabled}
					<!-- The author limited who can reply; the row above says so. -->
				{:else if session.profile}
					{#if inlineReply.key !== anchorReplyKey(post.uri)}
						<button
							type="button"
							class="flex w-full cursor-pointer items-center gap-3 border-b line px-4 py-3 text-left hover:recess"
							onclick={() => startReply(anchorReplyKey(post.uri), announcement, reload)}
						>
							<UserAvatar profile={session.profile} size={32} link={false} />
							<span class="text-[15px] muted">Write a comment</span>
						</button>
					{/if}
				{:else if session.ready}
					<p class="border-b line px-4 py-3 text-sm muted">
						<button
							type="button"
							class="cursor-pointer font-medium action"
							onclick={() => (session.loginOpen = true)}>Sign in</button
						> to comment
					</p>
				{/if}

				{#each local as entry (entry.post.uri)}<PublicationRow {entry} />{/each}
				{#if shown.length}
					<ThreadTree
						replies={shown}
						numbers={root?.numbers}
						loading={replies.fetching}
						onmore={replies.more}
						onpreload={replies.preload}
						onreply={reload}
						maxDepth={narrow.current ? 4 : THREAD_DEPTH}
					/>
				{:else if !local.length}
					<p class="px-4 py-6 text-sm muted">No comments yet</p>
				{/if}
				{#if replies.tree.length > limit || replies.hiddenCount}
					<div class="flex flex-wrap justify-center gap-2 py-4">
						{#if replies.tree.length > limit}
							<Button variant="ghost" size="sm" onclick={() => (limit += COMMENTS_STEP)}
								>Show more</Button
							>
						{/if}
						{#if replies.hiddenCount}
							<Button
								variant="ghost"
								size="sm"
								class="muted"
								onclick={() => (replies.showHidden = !replies.showHidden)}
							>
								{replies.showHidden ? 'Hide' : 'Show'}
								{replies.hiddenCount} hidden {replies.hiddenCount === 1 ? 'reply' : 'replies'}
							</Button>
						{/if}
					</div>
				{/if}
			</div>
		{:else if thread?.error}
			<p class="mt-4 flex flex-wrap items-center gap-3 text-sm muted" role="status">
				Comments could not be loaded
				<Button variant="secondary" size="sm" onclick={reload}>Try again</Button>
			</p>
		{:else}
			<Spinner />
		{/if}
	</section>
{/if}
