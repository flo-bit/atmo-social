<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { ChevronLeft, ChevronRight } from '@sketchyicons/svelte';
	import { showPhotos } from '#lib/state/ui.svelte.js';
	import Parallax from '#lib/parallax/Parallax.svelte';
	import ParallaxButton from '#lib/parallax/ParallaxButton.svelte';
	import { photoKey } from '#lib/parallax/source.js';

	type Image = {
		thumb: string;
		fullsize: string;
		alt?: string;
		aspectRatio?: { width: number; height: number };
	};
	// Sideways-scrolling strip of equally tall images. It extends to the edges of the post
	// (set through --bleed-l and --bleed-r by the surrounding layout) while resting aligned
	// with the text.
	let { images }: { images: Image[] } = $props();

	let photos = $derived(
		images.map((image) => ({
			src: image.fullsize,
			thumbnail: image.thumb,
			alt: image.alt,
			width: image.aspectRatio?.width,
			height: image.aspectRatio?.height
		}))
	);
	// Between 2:3 portrait and 3:2 landscape, so no item dominates the strip.
	const ratio = (image: Image) => {
		const { width, height } = image.aspectRatio ?? {};
		return Math.max(2 / 3, Math.min(width && height ? width / height : 1, 3 / 2));
	};

	let strip = $state<HTMLElement>();
	let atStart = $state(true);
	let atEnd = $state(false);
	function measure() {
		if (!strip) return;
		atStart = strip.scrollLeft < 8;
		atEnd = strip.scrollLeft + strip.clientWidth > strip.scrollWidth - 8;
	}
	$effect(() => {
		void images;
		measure();
	});
	const move = (direction: 1 | -1) =>
		strip?.scrollBy({ left: direction * strip.clientWidth * 0.7, behavior: 'smooth' });
	const arrow =
		'absolute top-1/2 z-10 hidden size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/60 text-white group-hover/gallery:grid pointer-coarse:!hidden';
</script>

<div data-no-nav class="group/gallery relative">
	<div
		bind:this={strip}
		onscroll={measure}
		class="gallery flex h-[200px] snap-x gap-2 overflow-x-auto overflow-y-hidden overscroll-x-contain sm:h-[300px]"
		role="group"
		aria-label="{images.length} images"
	>
		{#each images as image, index (index)}
			<div
				data-photo
				class="group/photo relative h-full shrink-0 snap-start"
				style="aspect-ratio:{ratio(image)}"
			>
				<button
					type="button"
					class="absolute inset-0 cursor-pointer overflow-hidden rounded-ui border line recess"
					aria-label={image.alt ? `View image: ${image.alt}` : `View image ${index + 1}`}
					onclick={() => showPhotos(photos, index)}
				>
					<img
						src={image.thumb}
						alt={image.alt ?? ''}
						decoding="sync"
						draggable="false"
						class="absolute inset-0 size-full object-cover"
					/>
					<Parallax key={photoKey(image.thumb)} src={image.thumb} alt={image.alt} />
					{#if image.alt}
						<span
							class="absolute bottom-1.5 left-1.5 rounded bg-black/65 px-1 py-px text-[10px] font-semibold tracking-wide text-white"
							aria-hidden="true"
						>
							ALT
						</span>
					{/if}
				</button>
				<ParallaxButton key={photoKey(image.thumb)} />
			</div>
		{/each}
	</div>
	{#if !atStart}
		<button
			type="button"
			class="{arrow} left-2"
			aria-label="Previous images"
			onclick={() => move(-1)}
		>
			<Icon img={ChevronLeft} size={18} />
		</button>
	{/if}
	{#if !atEnd}
		<button type="button" class="{arrow} right-2" aria-label="More images" onclick={() => move(1)}>
			<Icon img={ChevronRight} size={18} />
		</button>
	{/if}
</div>

<style>
	.gallery {
		margin-left: calc(-1 * var(--bleed-l, 0px));
		margin-right: calc(-1 * var(--bleed-r, 0px));
		padding-left: var(--bleed-l, 0px);
		padding-right: var(--bleed-r, 0px);
		scroll-padding-left: var(--bleed-l, 0px);
		scrollbar-width: none;
	}
	.gallery::-webkit-scrollbar {
		display: none;
	}
</style>
