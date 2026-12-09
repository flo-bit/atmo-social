<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { Button } from '@atmo-dev/kit';
	import { TILE_COLLECTION, parseTilePointer } from '@atmo-dev/kit/tiles-data';
	import TileEmbed from '#lib/apps/tiles/TileEmbed.svelte';
	import TileInstallButton from '#lib/apps/tiles/TileInstallButton.svelte';
	import { installs, takeOpened, TileView } from '#lib/apps/tiles/library.svelte.js';
	import { tileScreenshotUrl } from '#lib/apps/tiles/record.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	// A mini-app on a page of its own, with no post around it: where an installed one opens.
	// The same player, with the same moderation by its author, as in a post. The author is the
	// account this page reads, so the mini-app's record is asked for only once they may be shown.
	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let profile = $derived(query(...profileQuery(actor)));
	let pointer = $derived(
		profile.data ? parseTilePointer(`at://${profile.data.did}/${TILE_COLLECTION}/${rkey}`) : null
	);
	const view = new TileView({ pointer: () => pointer, known: () => profile.data });

	$effect(() => {
		if (session.did) untrack(() => void installs.load());
	});
	// One that cannot be shown can still be uninstalled.
	let installable = $derived(
		!!pointer && (!!view.info || (!!session.did && !!installs.installed(pointer.uri)))
	);

	// Opened from the library: it starts, as an app does. Arrived at any other way, it waits for
	// Play. Taken as the page opens, however long the mini-app then takes to be read.
	let opened = takeOpened(page.params.rkey!);
	function start(node: HTMLElement) {
		// Once, whatever is read again meanwhile.
		untrack(() => {
			const uri = opened;
			opened = undefined;
			if (!pointer || pointer.uri !== uri) return;
			requestAnimationFrame(() =>
				node
					.querySelector<HTMLButtonElement>('button[aria-label^="Play mini-app"]:enabled')
					?.click()
			);
		});
	}
</script>

<PageHeader title={view.info?.name ?? 'Mini-app'}>
	{#if pointer && installable}
		<TileInstallButton {pointer} size={20} class="size-10" />
	{/if}
</PageHeader>

{#if profile.data && !pointer}
	<p class="px-6 py-14 text-center text-sm muted">This mini-app no longer exists.</p>
{:else if pointer && view.info}
	{#key pointer.uri}
		<div class="p-3 sm:p-4" data-tile-page {@attach start}>
			<TileEmbed
				{pointer}
				external={{
					uri: pointer.uri,
					title: view.info.name,
					description: view.info.description,
					// Covered or left out by the card, as the author's moderation says.
					thumb: view.info.screenshot && tileScreenshotUrl(pointer.did, view.info.screenshot)
				}}
				known={profile.data}
				install={false}
			/>
		</div>
	{/key}
{:else if profile.error || view.unavailable}
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{profile.error ?? view.unavailable}</p>
		{#if profile.error || view.failed}
			<Button
				variant="secondary"
				size="sm"
				onclick={() => (profile.error ? profile.reload() : view.retry())}
			>
				Try again
			</Button>
		{/if}
	</div>
{:else}
	<Spinner class="pt-24" />
{/if}
