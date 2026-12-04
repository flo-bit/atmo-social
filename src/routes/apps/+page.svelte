<script lang="ts" module>
	// The tab chosen last, for coming back from a mini-app's page.
	let chosen = $state<string>();
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { Button, Tabs } from '@atmo-dev/kit';
	import { parseTilePointer } from '@atmo-dev/kit/tiles-data';
	import LibraryTile from '#lib/apps/tiles/LibraryTile.svelte';
	import StoreTile from '#lib/apps/tiles/StoreTile.svelte';
	import { forgetOpened, installs } from '#lib/apps/tiles/library.svelte.js';
	import { storeList, type StoreList } from '#lib/apps/tiles/store.js';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { onPullRefresh } from '#lib/state/ui.svelte.js';

	// A mini-app pressed here starts on its page; leaving for anywhere else forgets the press.
	beforeNavigate(({ to }) => {
		if (to?.route.id !== '/profile/[actor]/app/[rkey]') forgetOpened();
	});

	const LABELS: Record<StoreList, string> = { trending: 'Trending', popular: 'Top', new: 'New' };
	// Trending is asked for when the page opens: with nothing installed lately the store answers
	// an empty list, and the tab is left out rather than show it (Top is then first).
	const trending = storeList('trending');
	$effect(() => {
		if (!trending.loaded && !trending.loading && !trending.error) void trending.more();
	});
	const tabs = $derived([
		...(session.signedIn ? [{ value: 'installed', label: 'Installed' }] : []),
		...(trending.empty ? [] : [{ value: 'trending', label: LABELS.trending }]),
		{ value: 'popular', label: LABELS.popular },
		{ value: 'new', label: LABELS.new }
	]);
	// Signed out there is nothing installed to show; a Trending that went empty gives way to Top.
	let tab = $derived(
		chosen && tabs.some((item) => item.value === chosen)
			? chosen
			: chosen === 'trending'
				? 'popular'
				: tabs[0].value
	);

	// The mini-apps the account has installed, here or on mu: the same records.
	$effect(() => {
		if (!session.did || tab !== 'installed') return;
		// Opening the library asks, even shortly after a reading that failed.
		untrack(() => void installs.load(true));
		return onPullRefresh(() => installs.reload());
	});
	// An install always names a mini-app by DID (`parseTileInstall`).
	let tiles = $derived(
		installs.tiles?.flatMap((install) => parseTilePointer(install.tile.uri) ?? [])
	);
</script>

<PageHeader title="Mini-apps" root />

<Tabs
	items={tabs}
	bind:value={() => tab, (value) => (chosen = value)}
	label="Mini-apps"
	class="tabs-bar"
>
	{#snippet children(value)}
		{#if value === tab && value === 'installed'}
			{#if !session.signedIn}
				<SignedOut text="Sign in to see your mini-apps" />
			{:else if tiles?.length}
				<ul
					class="grid grid-cols-4 gap-y-4 px-2 py-5 sm:grid-cols-5"
					aria-label="Installed mini-apps"
				>
					{#each tiles as pointer (pointer.uri)}
						<LibraryTile {pointer} />
					{/each}
				</ul>
			{:else if tiles}
				<p class="px-6 py-14 text-center text-sm muted">
					Install a mini-app from Trending, Top or New, or with the download button on its card.
				</p>
			{:else if installs.failed}
				<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
					<p class="text-sm muted">Your mini-apps could not be loaded</p>
					<Button variant="secondary" size="sm" onclick={() => installs.reload()}>Try again</Button>
				</div>
			{:else}
				<Spinner class="pt-24" />
			{/if}
		{:else if value === tab}
			{@const pager = storeList(value as StoreList)}
			<ul class="py-1" aria-label="{LABELS[value as StoreList]} mini-apps">
				{#each pager.items as app (app.pointer.uri)}
					<StoreTile {app} />
				{/each}
			</ul>
			<InfiniteList
				{pager}
				held={pager.items.length > 0}
				more="Show more"
				onmore={() => pager.more()}
				empty="No mini-apps"
			/>
		{/if}
	{/snippet}
</Tabs>
