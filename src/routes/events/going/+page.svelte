<script lang="ts">
	import MyEvents from '#lib/apps/events/MyEvents.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { session } from '#lib/state/session.svelte.js';
</script>

<PageHeader title="Your events" />

{#if session.did}
	{#key session.did}
		<MyEvents did={session.did} />
	{/key}
{:else}
	<SignedOut text="Sign in to see your events" />
{/if}
