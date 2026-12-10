<script lang="ts">
	import { Subheading } from '@atmo-dev/kit';
	import { PosterCard, mediaKey, watchLinks } from '@atmo-dev/kit/watch';
	import { query } from '#lib/state/query.svelte.js';
	import { favourites } from './api.js';

	/**
	 * The account's favourite four, as on its atmo.watch profile. Nothing while they load or
	 * when they cannot be read. On the reader's own profile they are changed on atmo.watch.
	 */
	let { did, mine = false }: { did: string; mine?: boolean } = $props();
	let found = $derived(query(`watch:favorites:${did}`, () => favourites(did)));
</script>

{#if found.data?.length}
	<section aria-labelledby="watch-favorites" class="border-b line px-4 pt-4 pb-5">
		<div class="flex items-baseline justify-between gap-3 pb-3">
			<Subheading id="watch-favorites">Favorites</Subheading>
			{#if mine}
				<a
					href={watchLinks().profile({ did, handle: did })}
					target="_blank"
					rel="noopener noreferrer"
					class="text-sm font-medium action hover:underline"
				>
					Edit
				</a>
			{/if}
		</div>
		<div class="grid grid-cols-4 gap-3">
			{#each found.data as item (mediaKey(item))}
				<PosterCard {item} showTitle={false} />
			{/each}
		</div>
	</section>
{/if}
