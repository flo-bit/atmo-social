<script lang="ts">
	import { Subheading } from '@atmo-dev/kit';
	import { PosterCard, mediaKey, watchLinks } from '@atmo-dev/kit/watch';
	import { query } from '#lib/state/query.svelte.js';
	import { favourites } from './api.js';
	import { withoutOwnPicture } from './moderation.js';

	/**
	 * The account's favourite four, as on its atmo.watch profile. Nothing while they load or
	 * when they cannot be read. On the reader's own profile they are changed on atmo.watch.
	 * `covered`: the account's pictures are covered, and posters from its repository with them.
	 */
	let {
		did,
		mine = false,
		covered = false
	}: { did: string; mine?: boolean; covered?: boolean } = $props();
	const id = $props.id();
	let found = $derived(query(`watch:favorites:${did}`, () => favourites(did)));
	let shown = $derived(
		covered ? found.data?.flatMap((item) => withoutOwnPicture(item) ?? []) : found.data
	);
</script>

{#if shown?.length}
	<section aria-labelledby="{id}-favorites" class="border-b line px-4 pt-4 pb-5">
		<div class="flex items-baseline justify-between gap-3 pb-3">
			<Subheading id="{id}-favorites">Favorites</Subheading>
			{#if mine}
				<a
					href={watchLinks().profile({ did, handle: did })}
					target="_blank"
					rel="noopener noreferrer"
					aria-label="Edit favorites on atmo.watch"
					class="text-sm font-medium action hover:underline"
				>
					Edit
				</a>
			{/if}
		</div>
		<div class="grid grid-cols-4 gap-3">
			{#each shown as item (mediaKey(item))}
				<PosterCard {item} showTitle={false} />
			{/each}
		</div>
	</section>
{/if}
