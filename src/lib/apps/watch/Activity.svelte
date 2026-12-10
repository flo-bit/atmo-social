<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import {
		PosterPlaceholder,
		Rating,
		handleLabel,
		posterUrl,
		watchLinks
	} from '@atmo-dev/kit/watch';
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
		if (entry.rating) return 'rated';
		return entry.isRevisit ? 'rewatched' : 'watched';
	}
	/** Who did what, as one: "Alice reviewed Dune, 4 out of 5 stars". */
	function label(entry: FriendActivity) {
		const name = entry.author.displayName || handleLabel(entry.author.handle);
		const stars = entry.rating ? `, ${entry.rating / 2} out of 5 stars` : '';
		return `${name} ${action(entry)} ${entry.media.title || 'a title'}${stars}`;
	}
</script>

{#if entries?.length}
	<div class="grid grid-cols-3 gap-x-3 gap-y-4 px-4 pb-6 sm:grid-cols-4" data-watch-activity>
		{#each entries as entry (entry.uri)}
			{@const image = posterUrl(entry.media.poster, 'w342')}
			<div class="min-w-0">
				<a
					href={href(entry)}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={label(entry)}
					class="group block rounded-md"
				>
					<div
						class="aspect-2/3 w-full overflow-hidden rounded-md border line recess transition-opacity group-hover:opacity-75"
					>
						{#if image}
							<img
								src={image}
								alt=""
								class="size-full object-cover"
								loading="lazy"
								draggable="false"
							/>
						{:else}
							<PosterPlaceholder title={entry.media.title} year={entry.media.year} />
						{/if}
					</div>
				</a>
				<div class="mt-2 flex min-w-0 items-center gap-1.5 text-xs muted">
					<UserAvatar
						profile={{ ...entry.author, avatar: entry.author.avatarUrl }}
						size={20}
						class="shrink-0"
					/>
					<!-- The poster's link says it already. -->
					<span class="flex min-w-0" aria-hidden="true">
						{#if entry.rating}
							<Rating rating={entry.rating} size="size-3" />
						{:else}
							<span class="truncate">{action(entry)}</span>
						{/if}
					</span>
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
