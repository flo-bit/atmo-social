<!--
  Waits for a page's data and hands it to the content, with the same loading, empty and
  error states everywhere. `load` returns anything; `empty` is shown when it is an empty list.
-->
<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { errorMessage } from '#lib/api.js';

	let {
		load,
		children,
		empty = 'Nothing here yet'
	}: { load: () => Promise<T>; children: Snippet<[T]>; empty?: string } = $props();
	let pending = $derived(load());
</script>

{#await pending}
	<Spinner class="py-10" />
{:then data}
	{#if Array.isArray(data) && !data.length}
		<p class="py-6 text-sm muted">{empty}</p>
	{:else}
		{@render children(data)}
	{/if}
{:catch error}
	<p class="py-6 text-sm muted">{errorMessage(error)}</p>
{/await}
