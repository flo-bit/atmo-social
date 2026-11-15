<!-- The frame of a custom page: its colours, its heading and an even rhythm between sections. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		accent = '',
		base = '',
		children
	}: {
		title: string;
		description?: string;
		/** One of the theme's accent and base colour names; the app's own when left out. */
		accent?: string;
		base?: string;
		children: Snippet;
	} = $props();
</script>

<svelte:head><title>{title} · Atmo Social</title></svelte:head>

<div class="{accent} {base} px-4 pt-8 pb-20 max-sm:pt-14">
	<header class="pb-8 sm:pb-10">
		<h1 class="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl">
			{title}
		</h1>
		{#if description}<p class="mt-3 max-w-2xl text-lg text-pretty muted">{description}</p>{/if}
	</header>
	<!-- One column that never grows past the page, however wide its content wants to be. -->
	<div class="grid grid-cols-[minmax(0,1fr)] gap-10">{@render children()}</div>
</div>
