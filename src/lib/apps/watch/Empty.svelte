<script lang="ts">
	import { WATCH_HOST } from './api.js';

	/** An empty list. On the reader's own profile, a way to atmo.watch, where titles are logged. */
	let { text, mine = false }: { text: string; mine?: boolean } = $props();
</script>

<div class="flex flex-col items-center gap-2 px-6 py-14 text-center text-sm">
	<p class="muted">{text}</p>
	{#if mine}
		<a href={WATCH_HOST} target="_blank" rel="noopener noreferrer" class="font-medium action">
			Open atmo.watch
		</a>
	{/if}
</div>
