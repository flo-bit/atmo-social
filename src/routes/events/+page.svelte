<script lang="ts">
	import { Subheading } from '@atmo-dev/kit';
	import EventList from '#lib/apps/events/EventList.svelte';
	import MyEvents from '#lib/apps/events/MyEvents.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { session } from '#lib/state/session.svelte.js';
</script>

<PageHeader title="Events" root />

{#if session.did}
	<!-- What the reader is going to comes first; the rest of it is a link away. -->
	{#key session.did}
		<MyEvents did={session.did} limit={3} />
	{/key}
	<Subheading class="px-4 pt-6 pb-2">Popular</Subheading>
	<div class="border-t line">
		<EventList list="popular" />
	</div>
{:else}
	<EventList list="popular" />
{/if}
