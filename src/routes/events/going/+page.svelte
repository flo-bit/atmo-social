<script lang="ts">
	import MyEvents from '#lib/apps/events/MyEvents.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { session } from '#lib/state/session.svelte.js';
</script>

<PageHeader title="Your events" />

{#if session.did}
	{#key session.did}
		<MyEvents did={session.did} />
	{/key}
{:else}
	<p class="px-6 py-14 text-center text-sm muted">Sign in to see your events</p>
{/if}
