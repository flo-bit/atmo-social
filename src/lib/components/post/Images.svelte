<script lang="ts">
	import { showPhotos } from '#lib/state/ui.svelte.js';

	type Image = {
		thumb: string;
		fullsize: string;
		alt?: string;
		aspectRatio?: { width: number; height: number };
	};
	let { images }: { images: Image[] } = $props();

	let shown = $derived(images.slice(0, 4));
	let photos = $derived(
		images.map((image) => ({
			src: image.fullsize,
			thumbnail: image.thumb,
			alt: image.alt,
			width: image.aspectRatio?.width,
			height: image.aspectRatio?.height
		}))
	);
	// Single images keep their shape within sensible bounds; groups use fixed tiles.
	let single = $derived.by(() => {
		const ratio = images[0]?.aspectRatio;
		if (!ratio?.width || !ratio.height) return 1.5;
		return Math.min(3, Math.max(0.6, ratio.width / ratio.height));
	});
</script>

<div
	data-no-nav
	class="grid gap-0.5 overflow-hidden rounded-ui border line {shown.length > 1
		? 'aspect-[3/2] grid-cols-2'
		: ''} {shown.length > 2 ? 'grid-rows-2' : ''}"
	style={shown.length === 1 ? `aspect-ratio:${single};max-height:32rem` : undefined}
>
	{#each shown as image, index (index)}
		<button
			type="button"
			class="relative min-h-0 min-w-0 cursor-pointer recess {shown.length === 3 && index === 0
				? 'row-span-2'
				: ''}"
			aria-label={image.alt ? `View image: ${image.alt}` : 'View image'}
			onclick={() => showPhotos(photos, index)}
		>
			<img
				src={image.thumb}
				alt={image.alt ?? ''}
				loading="lazy"
				decoding="async"
				class="absolute inset-0 size-full object-cover"
			/>
			{#if image.alt}
				<span
					class="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1 py-px text-[10px] font-semibold tracking-wide text-white"
					aria-hidden="true">ALT</span
				>
			{/if}
			{#if index === 3 && images.length > 4}
				<span
					class="absolute inset-0 grid place-items-center bg-black/55 text-lg font-semibold text-white"
					>+{images.length - 4}</span
				>
			{/if}
		</button>
	{/each}
</div>
