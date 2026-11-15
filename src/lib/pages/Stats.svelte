<!-- A row of headline numbers. -->
<script lang="ts">
	import { compact } from '#lib/util/format.js';

	let { items }: { items: { label: string; value: number | string; hint?: string }[] } = $props();
</script>

<dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
	{#each items as item, index (index)}
		<div class="rounded-panel border line p-4">
			<dt class="text-sm muted">{item.label}</dt>
			<dd class="mt-1 text-3xl font-bold tracking-tight tabular-nums">
				{typeof item.value === 'number' ? compact(item.value) : item.value}
			</dd>
			{#if item.hint}<dd class="mt-1 text-xs muted">{item.hint}</dd>{/if}
		</div>
	{/each}
</dl>
