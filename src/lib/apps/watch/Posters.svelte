<script lang="ts">
	import { PosterCard, mediaKey, type MediaSummary } from '@atmo-dev/kit/watch';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import type { Pager } from '#lib/state/pager.svelte.js';
	import Empty from './Empty.svelte';

	/** Posters that lead to their titles on atmo.watch, with the account's stars when it rated them. */
	let {
		pager,
		empty,
		mine = false
	}: {
		pager: Pager<MediaSummary & { rating?: number }>;
		empty: string;
		mine?: boolean;
	} = $props();
</script>

{#if pager.items.length}
	<div class="grid grid-cols-3 gap-3 p-4 sm:grid-cols-4" data-watch-posters>
		{#each pager.items as item (mediaKey(item))}
			<PosterCard {item} showTitle={false} rating={item.rating} />
		{/each}
	</div>
{/if}
<InfiniteList {pager} empty="" />
{#if pager.empty && pager.done}
	<Empty text={empty} {mine} />
{/if}
