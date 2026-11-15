<!-- One part of a page, with its heading. `columns` lays its children side by side on wide screens. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		columns = 1,
		children
	}: { title?: string; description?: string; columns?: 1 | 2 | 3; children: Snippet } = $props();
	const grid = {
		1: '',
		2: 'grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2',
		3: 'grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 lg:grid-cols-3'
	};
</script>

<section aria-label={title}>
	{#if title}<h2 class="text-xl font-semibold">{title}</h2>{/if}
	{#if description}<p class="mt-1 text-sm muted">{description}</p>{/if}
	<div class="{title || description ? 'mt-4' : ''} {grid[columns]}">{@render children()}</div>
</section>
