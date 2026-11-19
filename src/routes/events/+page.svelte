<script lang="ts">
	import { Tabs } from '@atmo-dev/kit';
	import EventList from '#lib/apps/events/EventList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { session } from '#lib/state/session.svelte.js';

	const tabs = [
		{ value: 'popular', label: 'Popular' },
		{ value: 'going', label: 'Going' }
	];
	let tab = $state('popular');
</script>

<svelte:head><title>Events · Atmo Social</title></svelte:head>

<PageHeader title="Events" root />

{#if session.did}
	<Tabs items={tabs} bind:value={tab} label="Events" class="tabs-bar">
		{#snippet children(value)}
			{#if value === tab}
				{#if value === 'going'}
					<EventList list="going" did={session.did!} empty="Events you answer appear here" />
				{:else}
					<EventList list="popular" />
				{/if}
			{/if}
		{/snippet}
	</Tabs>
{:else}
	<EventList list="popular" />
{/if}
