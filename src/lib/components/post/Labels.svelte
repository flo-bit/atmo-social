<script lang="ts">
	import { Badge } from '@atmo-dev/kit';
	import { causeLabel, type DisplayRestrictions } from '#lib/moderation.js';

	// Informational labels on a post or its author; the first few, with the rest on demand.
	let { ui, class: className = '' }: { ui: DisplayRestrictions; class?: string } = $props();

	const LIMIT = 3;
	let names = $derived([...new Set([...ui.alerts, ...ui.informs].map(causeLabel))]);
	let expanded = $state(false);
	let shown = $derived(expanded ? names : names.slice(0, LIMIT));
	let hidden = $derived(names.length - shown.length);
</script>

{#if names.length}
	<div data-no-nav class="flex flex-wrap items-center gap-1.5 {className}">
		{#each shown as name (name)}<Badge>{name}</Badge>{/each}
		{#if hidden > 0}
			<button
				type="button"
				class="cursor-pointer text-xs muted hover:underline"
				aria-expanded="false"
				onclick={() => (expanded = true)}
			>
				{hidden} more {hidden === 1 ? 'label' : 'labels'}
			</button>
		{/if}
	</div>
{/if}
