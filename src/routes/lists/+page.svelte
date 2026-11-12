<script lang="ts">
	import type { AppBskyGraphDefs } from '@atcute/bluesky';
	import { Button, Icon } from '@atmo-dev/kit';
	import { Plus } from '@sketchyicons/svelte';
	import { get } from '#lib/api.js';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import ListCard from '#lib/components/ListCard.svelte';
	import ListEditor from '#lib/components/ListEditor.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	let creating = $state(false);
	let lists = $derived(
		pager(
			`my-lists:${session.did}`,
			() =>
				new Pager<AppBskyGraphDefs.ListView>(async (cursor) => {
					const r = await get('app.bsky.graph.getLists', { actor: session.did, cursor, limit: 50 });
					return { items: r.lists, cursor: r.cursor };
				})
		)
	);
</script>

<svelte:head><title>Lists · Atmo Social</title></svelte:head>

<PageHeader title="Lists" root>
	{#if session.signedIn}
		<Button size="sm" onclick={() => (creating = true)}
			><Icon img={Plus} size={15} /> New list</Button
		>
	{/if}
</PageHeader>

{#if session.signedIn}
	<InfiniteList pager={lists} key={(list) => list.uri} empty="You have no lists yet">
		{#snippet item(list)}<ListCard {list} />{/snippet}
	</InfiniteList>
	<ListEditor bind:open={creating} />
{:else}
	<SignedOut text="Sign in to see your lists" />
{/if}
