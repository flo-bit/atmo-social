<!-- A bordered panel for one thing inside a section. -->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, href, children }: { title?: string; href?: string; children: Snippet } = $props();
</script>

<svelte:element
	this={href ? 'a' : 'div'}
	{href}
	class="block rounded-panel border line p-4 sm:p-5 {href
		? 'hover:bg-base-100/60 dark:hover:bg-base-900/40'
		: ''}"
>
	{#if title}<h3 class="mb-3 text-sm font-medium muted">{title}</h3>{/if}
	{@render children()}
</svelte:element>
