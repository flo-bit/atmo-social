<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { PosterCard, Rating, watchLinks } from '@atmo-dev/kit/watch';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { onPullRefresh } from '#lib/state/ui.svelte.js';
	import { shutNow } from '#lib/state/shadow.svelte.js';
	import { ACTIVITY, friendActivity, type FriendActivity } from './lists.js';

	/** What the people the reader follows watched, rated, liked or put on their watchlist last. */
	let { viewer }: { viewer: string } = $props();
	let found = $derived(friendActivity(viewer));
	$effect(() => {
		const current = found;
		return onPullRefresh(() => current.reload());
	});
	let entries = $derived(found.data?.filter((entry) => !shutNow(entry.did)));

	const watch = watchLinks();
	// A written review opens the review; anything else the title. Both are on atmo.watch.
	const href = (entry: FriendActivity) =>
		(entry.kind === 'review' && entry.hasText && watch.review(entry)) || watch.media(entry.media);
	// Stars say it for a rated log; otherwise a word does.
	function action(entry: FriendActivity) {
		if (entry.kind === 'liked') return 'liked';
		if (entry.kind === 'watchlist') return 'watchlisted';
		if (entry.kind === 'review' && entry.hasText) return 'reviewed';
		return entry.isRevisit ? 'rewatched' : 'watched';
	}
</script>

{#if entries?.length}
	<div class="grid grid-cols-3 gap-x-3 gap-y-4 px-4 pb-6 sm:grid-cols-4" data-watch-activity>
		{#each entries as entry (entry.uri)}
			<div class="min-w-0">
				<PosterCard item={entry.media} showTitle={false} links={{ media: () => href(entry) }} />
				<div class="mt-2 flex min-w-0 items-center gap-1.5 text-xs muted">
					<UserAvatar
						profile={{ ...entry.author, avatar: entry.author.avatarUrl }}
						size={20}
						class="shrink-0"
					/>
					{#if entry.rating}
						<Rating rating={entry.rating} size="size-3" />
					{:else}
						<span class="truncate">{action(entry)}</span>
					{/if}
				</div>
			</div>
		{/each}
	</div>
{:else if found.data !== undefined}
	<p class="px-4 pb-6 text-sm muted">
		{found.data === null
			? 'Follow people to see what they watch'
			: 'Nothing from the people you follow yet'}
	</p>
{:else if found.error}
	<p class="flex items-center justify-between gap-3 px-4 pb-6 text-sm muted">
		{found.error}
		<Button variant="secondary" size="sm" onclick={() => found.reload()}>Try again</Button>
	</p>
{:else}
	<div
		class="grid grid-cols-3 gap-3 px-4 pb-6 sm:grid-cols-4"
		aria-hidden="true"
		data-watch-loading
	>
		{#each Array.from({ length: ACTIVITY / 3 }, (_, index) => index) as index (index)}
			<div
				class="aspect-2/3 animate-pulse rounded-md recess motion-reduce:animate-none {index === 3
					? 'max-sm:hidden'
					: ''}"
			></div>
		{/each}
	</div>
{/if}
