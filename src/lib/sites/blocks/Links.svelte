<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { ArrowUpRight } from '@sketchyicons/svelte';
	import type { SiteLink } from '../types.js';

	let { items }: { items: SiteLink[] } = $props();
</script>

<ul class="grid gap-2 sm:grid-cols-2">
	{#each items as link (link.url)}
		<li>
			<a
				href={link.url}
				class="flex h-full items-start gap-3 rounded-ui border line px-4 py-3 hover:bg-base-100/60 dark:hover:bg-base-900/40"
			>
				<span class="min-w-0 flex-1">
					<span class="block font-medium">{link.label}</span>
					{#if link.description}<span class="block text-sm muted">{link.description}</span>{/if}
				</span>
				<Icon img={ArrowUpRight} size={16} class="mt-1 shrink-0 muted" />
			</a>
		</li>
	{/each}
</ul>
