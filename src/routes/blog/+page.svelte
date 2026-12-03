<script lang="ts">
	import { Tabs } from '@atmo-dev/kit';
	import { blogIndex, type IndexList, type IndexedPost } from '#lib/apps/blog/index-source.js';
	import PostRow from '#lib/apps/blog/PostRow.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { loadAuthors } from '#lib/apps/blog/author.js';
	import { listedPosts } from '#lib/apps/blog/moderation.js';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	const tabs = [
		{ value: 'popular', label: 'Popular' },
		{ value: 'recent', label: 'Recent' }
	];
	let tab = $state('popular');

	type Row = IndexedPost & { author?: string };

	// Only posts whose author the app view answers for are listed, named as it names them.
	// When it cannot be asked the list fails, with Try again: nothing is listed unchecked.
	async function withAuthors(items: IndexedPost[]): Promise<Row[]> {
		if (!items.length) return [];
		const authors = await loadAuthors(items.map((item) => item.post.did));
		return listedPosts(items, authors, session.moderation);
	}

	const list = (name: IndexList) =>
		pager(
			// Per reader: who is left out depends on whose moderation it is.
			`blog:index:${session.did ?? ''}:${name}`,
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
