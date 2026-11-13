<script lang="ts">
	import { onMount } from 'svelte';

	let offline = $state(false);
	onMount(() => {
		const update = () => (offline = !navigator.onLine);
		update();
		window.addEventListener('online', update);
		window.addEventListener('offline', update);
		return () => {
			window.removeEventListener('online', update);
			window.removeEventListener('offline', update);
		};
	});
</script>

<div role="status" aria-live="polite">
	{#if offline}
		<p
			class="border-b line px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 text-center text-sm muted"
		>
			You’re offline. Connect to load updates or post.
		</p>
	{/if}
</div>
