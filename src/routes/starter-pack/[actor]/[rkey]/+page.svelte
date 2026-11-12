<script lang="ts">
	import type { AppBskyGraphDefs } from '@atcute/bluesky';
	import { page } from '$app/state';
	import { Subheading } from '@atmo-dev/kit';
	import { get, resolveDid } from '#lib/api.js';
	import FeedCard from '#lib/components/FeedCard.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import ProfileRow from '#lib/components/ProfileRow.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import Text from '#lib/components/Text.svelte';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { profileHref } from '#lib/util/uri.js';
	import { atUri } from '#lib/util/uri.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let pack = $derived(
		query(`pack:${actor}/${rkey}`, async () =>
			get('app.bsky.graph.getStarterPack', {
				starterPack: atUri(await resolveDid(actor), 'app.bsky.graph.starterpack', rkey)
			})
		)
	);
	let view = $derived(pack.data?.starterPack);
	let record = $derived(view?.record as { name?: string; description?: string } | undefined);
	let listUri = $derived(view?.list?.uri);

	let members = $derived(
		listUri
			? pager(
					`pack-members:${listUri}`,
					() =>
						new Pager<AppBskyGraphDefs.ListItemView>(async (cursor) => {
							const r = await get('app.bsky.graph.getList', { list: listUri, cursor, limit: 50 });
							return { items: r.items, cursor: r.cursor };
						})
				)
			: undefined
	);
</script>

<svelte:head
	>{#if record?.name}<title>{record.name} · Atmo Social</title>{/if}</svelte:head
>

<PageHeader
	title={record?.name ?? 'Starter pack'}
	subtitle={view ? `by @${view.creator.handle}` : undefined}
/>

{#if view}
	<section class="border-b line px-4 py-4">
		<h2 class="text-lg leading-tight font-semibold">{record?.name}</h2>
		<p class="text-sm muted">
			Starter pack by
			<a href={profileHref(view.creator)} class="hover:underline">@{view.creator.handle}</a>
		</p>
		{#if record?.description}
			<Text text={record.description} detect class="mt-3 text-[15px] leading-snug" />
		{/if}
	</section>
	{#if view.feeds?.length}
		<Subheading class="px-4 pt-4 pb-1">Feeds</Subheading>
		{#each view.feeds as feed (feed.uri)}<FeedCard {feed} />{/each}
	{/if}
	{#if members}
		<Subheading class="px-4 pt-4 pb-1">People</Subheading>
		<InfiniteList pager={members} key={(item) => item.uri} empty="Nobody here yet">
			{#snippet item(entry)}<ProfileRow profile={entry.subject} />{/snippet}
		</InfiniteList>
	{/if}
{:else if pack.error}
	<p class="px-6 py-14 text-center text-sm muted">{pack.error}</p>
{:else}
	<Spinner />
{/if}
