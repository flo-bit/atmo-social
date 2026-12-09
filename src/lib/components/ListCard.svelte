<script lang="ts">
	import { avatarThumb } from '#lib/util/avatar.js';
	import type { AppBskyGraphDefs } from '@atcute/bluesky';
	import { Icon } from '@atmo-dev/kit';
	import { List, Users } from '@sketchyicons/svelte';
	import { recordHref } from '#lib/util/uri.js';

	// Lists and starter packs share a row layout.
	let {
		list,
		pack
	}: {
		list?: AppBskyGraphDefs.ListView | AppBskyGraphDefs.ListViewBasic;
		pack?: AppBskyGraphDefs.StarterPackViewBasic | AppBskyGraphDefs.StarterPackView;
	} = $props();

	let creator = $derived(list && 'creator' in list ? list.creator : pack?.creator);
	let uri = $derived(list?.uri ?? pack?.uri ?? '');
	let title = $derived(
		list?.name ?? (pack?.record as { name?: string } | undefined)?.name ?? 'Untitled'
	);
	let description = $derived(
		list && 'description' in list
			? list.description
			: (pack?.record as { description?: string } | undefined)?.description
	);
	let kind = $derived(
		pack
			? 'Starter pack'
			: list?.purpose === 'app.bsky.graph.defs#modlist'
				? 'Moderation list'
				: 'List'
	);
</script>

<a href={recordHref(uri, creator)} class="flex gap-3 border-b line px-4 py-3 hover:recess">
	{#if list?.avatar}
		<img src={avatarThumb(list.avatar)} alt="" class="size-10 shrink-0 rounded-lg object-cover" />
	{:else}
		<span class="grid size-10 shrink-0 place-items-center rounded-lg recess muted">
			<Icon img={pack ? Users : List} size={20} />
		</span>
	{/if}
	<span class="min-w-0 flex-1">
		<span class="block truncate text-[15px] leading-snug font-semibold">{title}</span>
		<span class="block truncate text-sm muted">
			{kind}{creator ? ` by @${creator.handle}` : ''}
		</span>
		{#if description}
			<span class="mt-1 line-clamp-2 block text-sm leading-snug wrap-anywhere">{description}</span>
		{/if}
	</span>
</a>
