<script lang="ts" module>
	import { goto } from '$app/navigation';

	// Whether an in-app navigation has happened, i.e. history.back() stays inside the app.
	let depth = 0;
	export const navigated = () => depth++;
	export function goBack() {
		if (depth > 0) history.back();
		else void goto('/');
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { IconButton, Icon } from '@atmo-dev/kit';
	import { ArrowLeft } from '@sketchyicons/svelte';
	import { chrome } from '#lib/state/ui.svelte.js';

	let {
		title,
		subtitle,
		root = false,
		children,
		below
	}: {
		title?: string;
		subtitle?: string;
		/** Top-level pages have no back button. */
		root?: boolean;
		children?: Snippet;
		/** Extra sticky row, e.g. tabs. */
		below?: Snippet;
	} = $props();
</script>

<header
	data-page-header
	inert={chrome.topHidden}
	class="sticky top-0 z-30 border-b line page pt-[env(safe-area-inset-top)] transition-transform duration-200 motion-reduce:transition-none {chrome.topHidden
		? '-translate-y-full'
		: ''}"
>
	<div class="flex h-14 items-center gap-2 px-3">
		{#if !root}
			<IconButton label="Back" onclick={goBack}><Icon img={ArrowLeft} /></IconButton>
		{/if}
		<div class="min-w-0 flex-1 px-1">
			{#if title}<h1 class="truncate text-base leading-tight font-semibold">{title}</h1>{/if}
			{#if subtitle}<p class="truncate text-xs muted">{subtitle}</p>{/if}
		</div>
		{@render children?.()}
	</div>
	{@render below?.()}
</header>
