<script lang="ts">
	import { causeLabel, type DisplayRestrictions } from '#lib/moderation.js';
	import { settings } from '#lib/state/ui.svelte.js';

	// Informational labels on a post or its author; the first few, with the rest on demand.
	let { ui, class: className = '' }: { ui: DisplayRestrictions; class?: string } = $props();

	const LIMIT = 3;
	let names = $derived([...new Set([...ui.alerts, ...ui.informs].map(causeLabel))]);
	let expanded = $state(false);
	let shown = $derived(expanded ? names : names.slice(0, LIMIT));
	let hidden = $derived(names.length - shown.length);
</script>

{#if settings.showLabels && names.length}
	<p data-no-nav class="text-xs muted {className}">
		{shown.join(' · ')}{#if hidden > 0}<span aria-hidden="true">&nbsp;·&nbsp;</span><button
				type="button"
				class="cursor-pointer hover:underline"
				onclick={() => (expanded = true)}
			>
				{hidden} more {hidden === 1 ? 'label' : 'labels'}
			</button>{/if}
	</p>
{/if}
