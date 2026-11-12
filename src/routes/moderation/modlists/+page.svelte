<script lang="ts">
	import type { AppBskyGraphDefs } from '@atcute/bluesky';
	import { Tabs } from '@atmo-dev/kit';
	import { get } from '#lib/api.js';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import ListCard from '#lib/components/ListCard.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { Pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	type ListView = AppBskyGraphDefs.ListView;
	const muted = new Pager<ListView>(async (cursor) => {
		const r = await get('app.bsky.graph.getListMutes', { cursor, limit: 50 });
		return { items: r.lists, cursor: r.cursor };
	});
	const blocked = new Pager<ListView>(async (cursor) => {
		const r = await get('app.bsky.graph.getListBlocks', { cursor, limit: 50 });
		return { items: r.lists, cursor: r.cursor };
	});
	let tab = $state('muted');
</script>

<svelte:head><title>Moderation lists · Atmo Social</title></svelte:head>

<PageHeader title="Moderation lists" />
{#if session.signedIn}
	<Tabs
		items={[
			{ value: 'muted', label: 'Muted' },
			{ value: 'blocked', label: 'Blocked' }
		]}
		bind:value={tab}
		label="Subscription type"
		class="tabs-bar"
	>
		{#snippet children(value)}
			{#if value === tab}
				<InfiniteList
					pager={value === 'muted' ? muted : blocked}
					key={(list) => list.uri}
					empty="No {value} lists"
				>
					{#snippet item(list)}<ListCard {list} />{/snippet}
				</InfiniteList>
			{/if}
		{/snippet}
	</Tabs>
{:else}
	<SignedOut text="Sign in to continue" />
{/if}
