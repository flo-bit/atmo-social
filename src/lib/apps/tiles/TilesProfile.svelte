<script lang="ts">
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import type { ProfileSectionProps } from '../types.js';
	import TileEmbed from './TileEmbed.svelte';
	import { tileList } from './profile.js';

	let { did }: ProfileSectionProps = $props();
	let pager = $derived(tileList(did));
</script>

<!--
	The account's mini-apps as cards. A card is words and a picture from the record; nothing of
	a mini-app is fetched before Play. Two to a row there is no room to run one in place, so
	each opens over the page.
-->
{#if pager.items.length}
	<ul class="grid items-start gap-3 p-3 sm:grid-cols-2 sm:p-4">
		{#each pager.items as tile (tile.pointer.uri)}
			<li class="min-w-0">
				<TileEmbed
					pointer={tile.pointer}
					external={{
						uri: tile.pointer.uri,
						title: tile.title,
						description: tile.description,
						thumb: tile.image
					}}
					presentation="fullscreen"
				/>
			</li>
		{/each}
	</ul>
{/if}
<InfiniteList {pager} empty="No mini-apps" />
