<!--
  Waits for a page's data and hands it to the content, with the same loading, empty and
  error states everywhere. `load` returns anything; `empty` is shown when it is an empty list.
-->
<script lang="ts" generics="T">
	import type { Snippet } from 'svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { errorMessage } from '#lib/api.js';
	import { repoState } from '#lib/state/repo.svelte.js';

	let {
		load,
		children,
		empty = 'Nothing here yet'
	}: { load: () => Promise<T>; children: Snippet<[T]>; empty?: string } = $props();

	// What is on screen stays there while a newer copy of the data is fetched behind it.
	let shown = $state.raw<{ data: T } | null>(null);
	let failed = $state<string | null>(null);
	$effect(() => {
		void repoState.version;
		let current = true;
		load().then(
			(data) => current && ((shown = { data }), (failed = null)),
			(error) => current && !shown && (failed = errorMessage(error))
		);
		return () => (current = false);
	});
</script>

{#if shown}
	{#if Array.isArray(shown.data) && !shown.data.length}
		<p class="py-6 text-sm muted">{empty}</p>
	{:else}
		{@render children(shown.data)}
	{/if}
{:else if failed}
	<p class="py-6 text-sm muted">{failed}</p>
{:else}
	<Spinner class="py-10" />
{/if}
