<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import type { SiteLink } from '../types.js';

	let {
		heading,
		text,
		image,
		links = []
	}: { heading: string; text?: string; image?: string; links?: SiteLink[] } = $props();
</script>

<div class="py-8 sm:py-14">
	{#if image}
		<img src={image} alt="" class="mb-8 aspect-[21/9] w-full rounded-panel object-cover" />
	{/if}
	<h1 class="text-4xl leading-tight font-bold tracking-tight text-balance sm:text-5xl">
		{heading}
	</h1>
	{#if text}<p class="mt-4 max-w-2xl text-lg text-pretty muted">{text}</p>{/if}
	{#if links.length}
		<div class="mt-6 flex flex-wrap gap-2">
			{#each links as link, index (link.url)}
				<Button href={link.url} variant={index ? 'secondary' : 'primary'}>{link.label}</Button>
			{/each}
		</div>
	{/if}
</div>
