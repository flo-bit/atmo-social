<script lang="ts" module>
	// Whether an in-app navigation has happened, i.e. history.back() stays inside the app.
	let depth = $state(0);
	export const navigated = () => depth++;
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { goto } from '$app/navigation';
	import { IconButton, Icon } from '@atmo-dev/kit';
	import { ArrowLeft, Menu } from '@sketchyicons/svelte';
	import { drawer } from '#lib/state/ui.svelte.js';

	let {
		title,
		subtitle,
		root = false,
		children,
		below
	}: {
		title?: string;
		subtitle?: string;
		/** Top-level pages show the navigation button instead of back on small screens. */
		root?: boolean;
		children?: Snippet;
		/** Extra sticky row, e.g. tabs. */
		below?: Snippet;
	} = $props();

	function back() {
		if (depth > 0) history.back();
		else void goto('/');
	}
</script>

<header class="sticky top-0 z-30 border-b page line">
	<div class="flex h-14 items-center gap-2 px-3">
		{#if root}
			<IconButton label="Open navigation" class="sm:hidden" onclick={() => (drawer.open = true)}>
				<Icon img={Menu} />
			</IconButton>
		{:else}
			<IconButton label="Back" onclick={back}><Icon img={ArrowLeft} /></IconButton>
		{/if}
		<div class="min-w-0 flex-1 px-1">
			{#if title}<h1 class="truncate text-base leading-tight font-semibold">{title}</h1>{/if}
			{#if subtitle}<p class="truncate text-xs muted">{subtitle}</p>{/if}
		</div>
		{@render children?.()}
	</div>
	{@render below?.()}
</header>
