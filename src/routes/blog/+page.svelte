<script lang="ts">
	import { Button, Tabs } from '@atmo-dev/kit';
	import { blogIndex, type IndexList, type IndexedPost } from '#lib/apps/blog/index-source.js';
	import PostRow from '#lib/apps/blog/PostRow.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { recentPosts } from '#lib/apps/blog/api.js';
	import { loadAuthors } from '#lib/apps/blog/author.js';
	import {
		SUBSCRIBED_PUBLICATIONS,
		subscribedPosts,
		type SubscribedRow
	} from '#lib/apps/blog/subscribed.js';
	import { subscriptions } from '#lib/apps/blog/subscriptions.svelte.js';
	import { listedPosts } from '#lib/apps/blog/moderation.js';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { shutNow } from '#lib/state/shadow.svelte.js';

	// Subscriptions are the reader's own records: the tab is there when signed in.
	let tabs = $derived([
		{ value: 'popular', label: 'Popular' },
		{ value: 'recent', label: 'Recent' },
		...(session.signedIn ? [{ value: 'subscribed', label: 'Subscribed' }] : [])
	]);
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

	const PAGE = 20;
	// Read when the tab is opened: first the reader's subscription records, then the newest
	// posts of those publications from their authors' servers, handed out a page at a time.
	$effect(() => {
		if (tab === 'subscribed' && session.did) void subscriptions.load();
	});
	let subscribed = $derived.by(() => {
		if (tab !== 'subscribed' || !session.did || !subscriptions.loaded) return undefined;
		const uris = subscriptions.publications.slice(0, SUBSCRIBED_PUBLICATIONS);
		return pager(`blog:subscribed:${session.did}:${uris.join()}`, () => {
			let all: Promise<SubscribedRow[]> | undefined;
			return new Pager<SubscribedRow>(
				async (cursor) => {
					if (cursor === undefined) all = undefined;
					all ??= subscribedPosts(uris, session.moderation, {
						authors: loadAuthors,
						posts: recentPosts
					});
					const from = Number(cursor ?? 0);
					const found = await all;
					return {
						items: found.slice(from, from + PAGE),
						cursor: from + PAGE < found.length ? String(from + PAGE) : undefined
					};
				},
				(item) => `${item.post.did}/${item.post.rkey}`
			);
		});
	});
</script>

<PageHeader title="Blog" root />

<Tabs items={tabs} bind:value={tab} label="Blog posts" class="tabs-bar">
	{#snippet children(value)}
		{#if value === tab && value === 'subscribed'}
			{#if subscribed}
				<InfiniteList
					pager={subscribed}
					key={(item) => `${item.post.did}/${item.post.rkey}`}
					empty={subscriptions.publications.length
						? 'No posts'
						: 'Publications you subscribe to show here'}
				>
					{#snippet item(entry)}
						<!-- An author muted or blocked since the list was read is left out at once. -->
						{#if !shutNow(entry.post.did)}
							<PostRow
								post={entry.post}
								actor={entry.handle}
								author={entry.author}
								warning={entry.warning}
								covered={entry.covered}
							/>
						{/if}
					{/snippet}
				</InfiniteList>
			{:else if subscriptions.error}
				<div class="flex flex-col items-center gap-3 px-6 py-10 text-center">
					<p class="text-sm muted">{subscriptions.error}</p>
					<Button variant="secondary" size="sm" onclick={() => subscriptions.load(true)}>
						Try again
					</Button>
				</div>
			{:else}
				<Spinner />
			{/if}
		{:else if value === tab}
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
