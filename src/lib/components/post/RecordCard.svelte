<script lang="ts">
	import { avatarThumb } from '#lib/util/avatar.js';
	import { Icon } from '@atmo-dev/kit';
	import { List, Rss, ShieldCheck, Users } from '@sketchyicons/svelte';
	import { recordHref } from '#lib/util/uri.js';

	// Feed generators, lists, starter packs and labelers embedded in posts.
	let { record }: { record: any } = $props();

	const kinds = {
		'app.bsky.feed.defs#generatorView': { label: 'Feed', icon: Rss },
		'app.bsky.graph.defs#listView': { label: 'List', icon: List },
		'app.bsky.graph.defs#starterPackViewBasic': { label: 'Starter pack', icon: Users },
		'app.bsky.labeler.defs#labelerView': { label: 'Moderation service', icon: ShieldCheck }
	} as const;
	let kind = $derived(kinds[record.$type as keyof typeof kinds]);
	let creator = $derived(record.creator);
	let title = $derived(
		record.displayName ||
			record.name ||
			record.record?.name ||
			creator?.displayName ||
			creator?.handle ||
			'Untitled'
	);
	let image = $derived(
		record.avatar ?? (record.$type?.includes('labeler') ? creator?.avatar : undefined)
	);
</script>

{#if kind}
	<a
		data-no-nav
		href={recordHref(record.uri, creator)}
		class="flex items-center gap-3 rounded-ui border line p-3 hover:recess"
	>
		{#if image}
			<img src={avatarThumb(image)} alt="" class="size-10 shrink-0 rounded-lg object-cover" />
		{:else}
			<span class="grid size-10 shrink-0 place-items-center rounded-lg recess muted">
				<Icon img={kind.icon} size={20} />
			</span>
		{/if}
		<span class="min-w-0">
			<span class="block truncate text-sm font-medium">{title}</span>
			<span class="block truncate text-xs muted">
				{kind.label}{creator?.handle ? ` by @${creator.handle}` : ''}
			</span>
		</span>
	</a>
{/if}
