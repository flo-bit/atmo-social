<!-- Shows a section's data once it has arrived, or says why there is none. -->
<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { errorMessage } from '#lib/api.js';

	let {
		load,
		children,
		empty = 'Nothing here yet'
	}: { load: () => Promise<T[]>; children: Snippet<[T[]]>; empty?: string } = $props();
	let pending = $derived(load());
</script>

{#await pending}
	<Spinner class="py-8" />
{:then items}
	{#if items.length}
		{@render children(items)}
	{:else}
		<p class="py-6 text-sm muted">{empty}</p>
	{/if}
{:catch error}
	<p class="py-6 text-sm muted">{errorMessage(error)}</p>
{/await}
