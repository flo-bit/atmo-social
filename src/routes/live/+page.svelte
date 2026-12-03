<script lang="ts">
	import { Tabs } from '@atmo-dev/kit';
	import LiveNow from '#lib/apps/streamplace/LiveNow.svelte';
	import VideoGrid from '#lib/apps/streamplace/VideoGrid.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';

	const tabs = [
		{ value: 'live', label: 'Live now' },
		{ value: 'videos', label: 'Videos' }
	];
	let tab = $state('live');
</script>

<PageHeader title="Video" root />

<Tabs items={tabs} bind:value={tab} label="Video" class="tabs-bar">
	{#snippet children(value)}
		{#if value === tab}
			{#if value === 'videos'}
				<VideoGrid />
			{:else}
				<LiveNow />
			{/if}
		{/if}
	{/snippet}
</Tabs>
