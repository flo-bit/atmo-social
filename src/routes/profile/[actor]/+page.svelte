<script lang="ts">
	import type { AppBskyFeedDefs, AppBskyGraphDefs } from '@atcute/bluesky';
	import { page } from '$app/state';
	import { Button, Subheading, Tabs } from '@atmo-dev/kit';
	import { get } from '#lib/api.js';
	import FeedCard from '#lib/components/FeedCard.svelte';
	import FeedsManager from '#lib/components/FeedsManager.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import ListCard from '#lib/components/ListCard.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import ProfileHeader from '#lib/components/ProfileHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { feedPager } from '#lib/feeds.js';
	import { profileQuery } from '#lib/prefetch.js';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import { profileTabs, rememberProfileTab } from '#lib/state/view-tabs.svelte.js';

	let actor = $derived(page.params.actor!);
	let profile = $derived(query(...profileQuery(actor)));
	let data = $derived(profile.data);
	let shadow = $derived(data && profileState(data));
	let mine = $derived(!!data && data.did === session.did);

	let tabs = $derived([
		{ value: 'posts', label: 'Posts' },
		{ value: 'replies', label: 'Replies' },
		{ value: 'media', label: 'Media' },
		{ value: 'videos', label: 'Videos' },
		...(mine ? [{ value: 'likes', label: 'Likes' }] : []),
		...(mine || data?.associated?.feedgens ? [{ value: 'feeds', label: 'Feeds' }] : []),
		...(data?.associated?.lists ? [{ value: 'lists', label: 'Lists' }] : []),
		...(data?.associated?.starterPacks ? [{ value: 'packs', label: 'Starter packs' }] : [])
	]);
	let tabKey = $derived(`${session.did ?? 'anon'}:${data?.did ?? actor}`);
	let tab = $derived(profileTabs.get(tabKey) ?? 'posts');

	const filters: Record<string, string> = {
		posts: 'posts_and_author_threads',
		replies: 'posts_with_replies',
		media: 'posts_with_media',
		videos: 'posts_with_video'
	};

	let feeds = $derived(
		data &&
			pager(
				`actor-feeds:${data.did}`,
				() =>
					new Pager<AppBskyFeedDefs.GeneratorView>(async (cursor) => {
						const r = await get('app.bsky.feed.getActorFeeds', { actor: data.did, cursor });
						return { items: r.feeds, cursor: r.cursor };
					})
			)
	);
	let lists = $derived(
		data &&
			pager(
				`actor-lists:${data.did}`,
				() =>
					new Pager<AppBskyGraphDefs.ListView>(async (cursor) => {
						const r = await get('app.bsky.graph.getLists', { actor: data.did, cursor });
						return { items: r.lists, cursor: r.cursor };
					})
			)
	);
	let packs = $derived(
		data &&
			pager(
				`actor-packs:${data.did}`,
				() =>
					new Pager<AppBskyGraphDefs.StarterPackViewBasic>(async (cursor) => {
						const r = await get('app.bsky.graph.getActorStarterPacks', { actor: data.did, cursor });
						return { items: r.starterPacks, cursor: r.cursor };
					})
			)
	);

	// With the first tab in, load the others so switching between them never waits.
	$effect(() => {
		if (!data || !shadow || shadow.blocking || shadow.blockedBy) return;
		const did = data.did;
		const author = (filter: string) => feedPager({ type: 'author', actor: did, filter });
		if (!author(filters.posts).loaded) return;
		const rest = [
			author(filters.replies),
			author(filters.media),
			author(filters.videos),
			...(mine ? [feedPager({ type: 'likes', actor: did })] : []),
			...(tabs.some((t) => t.value === 'feeds') && feeds ? [feeds] : []),
			...(tabs.some((t) => t.value === 'lists') && lists ? [lists] : []),
			...(tabs.some((t) => t.value === 'packs') && packs ? [packs] : [])
		];
		const timers = rest.map((pager, order) =>
			setTimeout(
				() => {
					if (!pager.loaded && !pager.loading) void pager.more();
				},
				100 + order * 100
			)
		);
		return () => timers.forEach(clearTimeout);
	});
</script>

<svelte:head>
	{#if data}<title>{data.displayName || data.handle} (@{data.handle}) · Atmo Social</title>{/if}
</svelte:head>

{#if data && shadow}
	<ProfileHeader profile={data} onchanged={() => profile.reload()} />
	{#if shadow.blocking || shadow.blockedBy}
		<p class="border-t line px-6 py-14 text-center text-sm muted">
			{shadow.blocking ? 'You have blocked this account.' : 'This account has blocked you.'}
		</p>
	{:else}
		<div class="border-t line">
			<Tabs
				items={tabs}
				bind:value={() => tab, (value) => rememberProfileTab(tabKey, value)}
				label="Profile sections"
				class="tabs-bar"
			>
				{#snippet children(value)}
					{#if value === tab}
						{#if value in filters}
							<PostFeed source={{ type: 'author', actor: data.did, filter: filters[value] }} />
						{:else if value === 'likes'}
							<PostFeed source={{ type: 'likes', actor: data.did }} empty="No likes yet" />
						{:else if value === 'feeds' && mine}
							<FeedsManager />
							{#if feeds && data.associated?.feedgens}
								<Subheading class="px-4 pt-5 pb-2">Created by you</Subheading>
								<InfiniteList pager={feeds} key={(feed) => feed.uri}>
									{#snippet item(feed)}<FeedCard {feed} />{/snippet}
								</InfiniteList>
							{/if}
						{:else if value === 'feeds' && feeds}
							<InfiniteList pager={feeds} key={(feed) => feed.uri} empty="No feeds">
								{#snippet item(feed)}<FeedCard {feed} />{/snippet}
							</InfiniteList>
						{:else if value === 'lists' && lists}
							<InfiniteList pager={lists} key={(list) => list.uri} empty="No lists">
								{#snippet item(list)}<ListCard {list} />{/snippet}
							</InfiniteList>
						{:else if value === 'packs' && packs}
							<InfiniteList pager={packs} key={(pack) => pack.uri} empty="No starter packs">
								{#snippet item(pack)}<ListCard {pack} />{/snippet}
							</InfiniteList>
						{/if}
					{/if}
				{/snippet}
			</Tabs>
		</div>
	{/if}
{:else if profile.error}
	<PageHeader title="Profile" />
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{profile.error}</p>
		<Button variant="secondary" size="sm" onclick={() => profile.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner />
{/if}
