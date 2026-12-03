<script lang="ts">
	import { SvelteSet } from 'svelte/reactivity';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import type { ProfileSectionProps } from '../types.js';
	import TileEmbed from './TileEmbed.svelte';
	import { tileList } from './profile.js';

	let { did, profile }: ProfileSectionProps = $props();
	let pager = $derived(tileList(did));

	// A card's picture is asked for when the card comes near the window, not with the list.
	const near = new SvelteSet<string>();
	function whenNear(node: HTMLElement, uri: string) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				near.add(uri);
				observer.disconnect();
			},
			{ rootMargin: '300px 0px' }
		);
		observer.observe(node);
		return { destroy: () => observer.disconnect() };
	}
</script>

<!--
	The account's mini-apps as cards. A card is words and a picture from the record; nothing of
	a mini-app is fetched before Play. Two to a row there is no room to run one in place, so
	each opens over the page. The account is the one this page has already read, so the cards
	are moderated from the start.
-->
{#if pager.items.length}
	<ul class="grid items-start gap-3 p-3 sm:grid-cols-2 sm:p-4">
		{#each pager.items as tile (tile.pointer.uri)}
			<li
				class="min-w-0 {tile.image ? 'pictured' : 'plain'}"
				data-tile-card
				use:whenNear={tile.pointer.uri}
			>
				<TileEmbed
					pointer={tile.pointer}
					external={{
						uri: tile.pointer.uri,
						title: tile.title,
						description: tile.description,
						thumb: near.has(tile.pointer.uri) ? tile.image : undefined
					}}
					presentation="fullscreen"
					known={profile}
				/>
			</li>
		{/each}
	</ul>
{/if}
<InfiniteList {pager} empty="No mini-apps" />

<style>
	/* Kit's card, which is built for a picture. Its room is kept while the picture is on its way. */
	.pictured :global([data-tile] button[aria-label^='Play mini-app']) {
		height: auto;
		aspect-ratio: 1.91 / 1;
	}
	/*
	 * Without a picture there is no empty box: Play sits beside the name and the description,
	 * and the line that names the author has the card's whole width.
	 */
	.plain :global([data-tile] > div:has(> button[aria-label^='Play mini-app'])) {
		position: relative;
	}
	.plain :global([data-tile] > div > button[aria-label^='Play mini-app']) {
		position: absolute;
		top: 0.5rem;
		right: 0.75rem;
		width: 3rem;
		height: 3rem;
		border-radius: 9999px;
		background: transparent;
	}
	.plain :global([data-tile] > div > button[aria-label^='Play mini-app'] + div > .line-clamp-2) {
		padding-right: 3.5rem;
	}
	/* A one-line name with nothing under it still clears the button. */
	.plain :global([data-tile] > div > button[aria-label^='Play mini-app'] + div) {
		min-height: 4rem;
	}
</style>
