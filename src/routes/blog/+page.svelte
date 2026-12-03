<script lang="ts">
	import { Tabs } from '@atmo-dev/kit';
	import { blogIndex, type IndexList, type IndexedPost } from '#lib/apps/blog/index-source.js';
	import PostRow from '#lib/apps/blog/PostRow.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { get } from '#lib/api.js';
	import { profileUi } from '#lib/moderation.js';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	const tabs = [
		{ value: 'popular', label: 'Popular' },
		{ value: 'recent', label: 'Recent' }
	];
	let tab = $state('popular');

	type Row = IndexedPost & { author?: string };

	// The authors as the reader's account sees them: named, and left out when muted, blocked
	// or labeled so. Without an answer the posts are listed as they came.
	async function withAuthors(items: IndexedPost[]): Promise<Row[]> {
		const dids = [...new Set(items.map((item) => item.post.did))];
		const batches = Array.from({ length: Math.ceil(dids.length / 25) }, (_, index) =>
			dids.slice(index * 25, index * 25 + 25)
		);
		const found = await Promise.all(
			batches.map((actors) =>
				get('app.bsky.actor.getProfiles', { actors }).then(
					(result) => result.profiles,
					() => []
				)
			)
		);
		const profiles = new Map(found.flat().map((profile) => [profile.did as string, profile]));
		return items.flatMap((item) => {
			const profile = profiles.get(item.post.did);
			if (!profile) return [item];
			if (profileUi(profile, 'list', session.moderation).filters.length) return [];
			if (profile.viewer?.blocking || profile.viewer?.blockedBy) return [];
			return [{ ...item, handle: profile.handle, author: profile.displayName || profile.handle }];
		});
	}

	const list = (name: IndexList) =>
		pager(
			`blog:index:${name}`,
			() =>
				new Pager<Row>(
					async (cursor) => {
						const page = await blogIndex(name, cursor);
						return { items: await withAuthors(page.items), cursor: page.cursor };
					},
					(item) => `${item.post.did}/${item.post.rkey}`
				)
		);
</script>

<PageHeader title="Blog" root />

<Tabs items={tabs} bind:value={tab} label="Blog posts" class="tabs-bar">
	{#snippet children(value)}
		{#if value === tab}
			<InfiniteList
				pager={list(value as IndexList)}
				key={(item) => `${item.post.did}/${item.post.rkey}`}
				empty="No posts"
			>
				{#snippet item(entry)}
					<PostRow
						post={entry.post}
						actor={entry.handle}
						author={entry.author}
						inline={entry.inline}
					/>
				{/snippet}
			</InfiniteList>
		{/if}
	{/snippet}
</Tabs>
