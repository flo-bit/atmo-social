<!-- Bars for a handful to a few dozen values: upright over time, or sideways for a ranking. -->
<script lang="ts">
	import { compact } from '#lib/util/format.js';

	let {
		data,
		horizontal = false,
		height = 160
	}: {
		data: { label: string; value: number; href?: string }[];
		/** Sideways bars with their labels in front, for rankings and long labels. */
		horizontal?: boolean;
		height?: number;
	} = $props();
	let most = $derived(Math.max(1, ...data.map((entry) => entry.value)));
</script>

{#if horizontal}
	<ul class="grid gap-2">
		{#each data as entry, index (index)}
			<li class="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-sm">
				<svelte:element
					this={entry.href ? 'a' : 'span'}
					href={entry.href}
					class="truncate {entry.href ? 'hover:underline' : ''}"
				>
					{entry.label}
				</svelte:element>
				<span class="h-2.5 overflow-hidden rounded-full bg-base-200 dark:bg-base-800">
					<span
						class="block h-full rounded-full bg-accent-500"
						style="width:{(entry.value / most) * 100}%"
					></span>
				</span>
				<span class="text-right muted tabular-nums">{compact(entry.value)}</span>
			</li>
		{/each}
	</ul>
{:else}
	<div class="flex items-end gap-1.5" style="height:{height}px" role="img" aria-label="Bar chart">
		{#each data as entry, index (index)}
			<div
				class="flex h-full min-w-0 flex-1 flex-col justify-end"
				title="{entry.label}: {entry.value.toLocaleString()}"
			>
				<span class="mb-1 text-center text-[10px] whitespace-nowrap muted tabular-nums"
					>{entry.value ? compact(entry.value) : ''}</span
				>
				<span
					class="rounded-t-[5px] bg-accent-500"
					style="height:{Math.max(
						entry.value ? 3 : 1,
						(entry.value / most) * (height - 20)
					)}px;{entry.value ? '' : 'opacity:.25'}"
				></span>
			</div>
		{/each}
	</div>
	<div class="mt-1.5 flex gap-1.5">
		{#each data as entry, index (index)}
			<span class="min-w-0 flex-1 truncate text-center text-[11px] muted">{entry.label}</span>
		{/each}
	</div>
{/if}
