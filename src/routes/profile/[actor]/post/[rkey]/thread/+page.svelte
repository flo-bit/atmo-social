<script lang="ts">
	import { page } from '$app/state';
	import { Button, Icon, IconButton } from '@atmo-dev/kit';
	import { MessageCircle, ScrollText } from '@sketchyicons/svelte';
	import FollowButton from '#lib/components/FollowButton.svelte';
	import PageHeader, { leave } from '#lib/components/PageHeader.svelte';
	import ThreadReply from '#lib/components/post/ThreadReply.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { authorThreadQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { isDeleted, postState } from '#lib/state/shadow.svelte.js';
	import { compact, displayName, fullDate, plural } from '#lib/util/format.js';
	import { postHref, profileHref } from '#lib/util/uri.js';

	// An author's own thread, read as one post.
	let thread = $derived(query(...authorThreadQuery(page.params.actor!, page.params.rkey!)));
	let parts = $derived(thread.data?.filter((post) => !isDeleted(post.uri)));
	let first = $derived(parts?.[0]);
	let author = $derived(first?.author);
	// Every part but the last is answered once by the next.
	const comments = (index: number) =>
		postState(parts![index]).replyCount - (index < parts!.length - 1 ? 1 : 0);
</script>

<svelte:head>
	{#if author}<title>Thread by {displayName(author)} · Atmo Social</title>{/if}
</svelte:head>

<PageHeader title="Thread">
	<!-- Where the post has it, to leave the same way as entering. -->
	<IconButton
		label="Read thread"
		aria-pressed="true"
		class="text-accent-700 dark:text-accent-300"
		onclick={() => leave(`/profile/${page.params.actor}/post/${page.params.rkey}`)}
	>
		<Icon img={ScrollText} size={18} />
	</IconButton>
</PageHeader>

{#if first && author && parts}
	<article class="px-4 pb-24" data-thread-reader>
		<div class="flex items-center gap-3 py-3">
			<UserAvatar profile={author} size={48} />
			<a href={profileHref(author)} class="min-w-0 flex-1">
				<span class="block truncate leading-snug font-semibold hover:underline"
					>{displayName(author)}</span
				>
				<span class="block truncate text-sm muted">
					@{author.handle} ·
					{fullDate((first.record as { createdAt?: string }).createdAt ?? first.indexedAt)}
				</span>
			</a>
			<FollowButton profile={author} />
		</div>
		<div class="grid gap-4">
			{#each parts as part, index (part.uri)}
				{@const count = comments(index)}
				<section class="min-w-0">
					<ThreadReply post={part} large bleed="16px 16px">
						{#snippet note()}
							{#if count > 0}
								<a
									href={postHref(part)}
									aria-label="{count} {plural(count, 'reply', 'replies')}"
									class="ml-2 inline-flex items-center gap-1 align-baseline text-[13px] whitespace-nowrap muted hover:text-base-950 dark:hover:text-base-50"
								>
									<Icon img={MessageCircle} size={14} />
									{compact(count)}
								</a>
							{/if}
						{/snippet}
					</ThreadReply>
				</section>
			{/each}
		</div>
	</article>
{:else if thread.error}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{thread.error}</p>
		<Button variant="secondary" size="sm" onclick={() => thread.reload()}>Try again</Button>
	</div>
{:else if parts}
	<p class="px-6 py-14 text-center text-sm muted">Post not found.</p>
{:else}
	<Spinner />
{/if}
