<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { Images } from '@sketchyicons/svelte';
	import GrainActions from './GrainActions.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import { showPhotos } from '#lib/state/ui.svelte.js';
	import type { ProfileSectionProps } from '../types.js';
	import { galleryList, type GrainGallery } from './api.js';

	let { did }: ProfileSectionProps = $props();
	let pager = $derived(galleryList(did));

	const open = (gallery: GrainGallery) =>
		showPhotos(
			gallery.photos.map((photo) => ({
				src: photo.fullsize,
				thumbnail: photo.thumb,
				alt: photo.alt,
				width: photo.aspectRatio?.width,
				height: photo.aspectRatio?.height
			}))
		);
</script>

<!-- A grid of covers, as on atmo.pics; each opens its photos in the photo viewer. -->
<div class="grid grid-cols-3 gap-[3px]">
	{#each pager.items as gallery (gallery.uri)}
		{@const count = gallery.photos.length}
		<div class="min-w-0">
			<button
				type="button"
				class="relative block aspect-square w-full cursor-pointer overflow-hidden recess"
				title={gallery.title}
				aria-label="{gallery.title}{count > 1 ? `, ${count} photos` : ''}{gallery.warning
					? ', content warning'
					: ''}"
				onclick={() => open(gallery)}
			>
				{#if gallery.warning}
					<span class="absolute inset-0 grid place-items-center p-2 text-center text-xs muted">
						Content warning
					</span>
				{:else}
					<img
						src={gallery.photos[0].thumb}
						alt={gallery.photos[0].alt ?? ''}
						loading="lazy"
						class="absolute inset-0 size-full object-cover"
					/>
				{/if}
				{#if count > 1}
					<span
						class="absolute top-2 right-2 inline-flex items-center gap-1 rounded-[3px] bg-zinc-900/80 px-1.5 py-1 text-xs font-medium text-zinc-50 tabular-nums"
						aria-hidden="true"
					>
						<Icon img={Images} size={16} />{count}
					</span>
				{/if}
			</button>
			{#if !gallery.warning}
				<div class="py-1.5"><GrainActions {gallery} /></div>
			{/if}
		</div>
	{/each}
</div>
<InfiniteList {pager} empty="No galleries" />
