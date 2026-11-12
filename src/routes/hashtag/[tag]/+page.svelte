<script lang="ts">
	import { page } from '$app/state';
	import { Tabs } from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';

	let tag = $derived(page.params.tag!);
	let tab = $state('top');
</script>

<svelte:head><title>#{tag} · Atmo Social</title></svelte:head>

<PageHeader title="#{tag}" />
<Tabs
	items={[
		{ value: 'top', label: 'Top' },
		{ value: 'latest', label: 'Latest' }
	]}
	bind:value={tab}
	label="Sort"
	class="tabs-bar"
>
	{#snippet children(value)}
		{#if value === tab}
			<PostFeed
				source={{ type: 'search', q: `#${tag}`, sort: value as 'top' | 'latest' }}
				empty="No posts with this tag"
			/>
		{/if}
	{/snippet}
</Tabs>
