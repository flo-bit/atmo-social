<script lang="ts">
	import { PosterCard, mediaKey, type MediaSummary } from '@atmo-dev/kit/watch';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import type { Pager } from '#lib/state/pager.svelte.js';
	import Empty from './Empty.svelte';
	import { withoutOwnPicture } from './moderation.js';

	/**
	 * Posters that lead to their titles on atmo.watch, with the account's stars when it rated
	 * them. `covered`: the account's pictures are covered, and posters from its repository with
	 * them.
	 */
	let {
		pager,
		empty,
		mine = false,
		covered = false
	}: {
		pager: Pager<MediaSummary & { rating?: number }>;
		empty: string;
		mine?: boolean;
		covered?: boolean;
	} = $props();
	let items = $derived(
		covered ? pager.items.flatMap((item) => withoutOwnPicture(item) ?? []) : pager.items
	);
</script>

{#if items.length}
	<div class="grid grid-cols-3 gap-3 p-4 sm:grid-cols-4" data-watch-posters>
		{#each items as item (mediaKey(item))}
			<PosterCard {item} showTitle={false} rating={item.rating} />
		{/each}
	</div>
{/if}
<InfiniteList {pager} empty="" />
{#if pager.empty && pager.done}
	<Empty text={empty} {mine} />
{/if}
