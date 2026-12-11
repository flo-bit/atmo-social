<script lang="ts">
	import { untrack } from 'svelte';
	import type { AppBskyFeedDefs, AppBskyGraphDefs } from '@atcute/bluesky';
	import { page } from '$app/state';
	import { Button, Subheading, Tabs, ToggleGroup, ToggleGroupItem } from '@atmo-dev/kit';
	import { get } from '#lib/api.js';
	import { appsWithRecords } from '#lib/apps/enabled.js';
	import { appEnabled, optionalApps } from '#lib/apps/index.js';
	import { reveal } from '#lib/apps/reveal.js';
	import LiveIndicator from '#lib/apps/streamplace/LiveIndicator.svelte';
	import FeedCard from '#lib/components/FeedCard.svelte';
	import FeedsManager from '#lib/components/FeedsManager.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import ListCard from '#lib/components/ListCard.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import SavedPosts from '#lib/components/SavedPosts.svelte';
	import ProfileHeader from '#lib/components/ProfileHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { feedPager } from '#lib/feeds.js';
	import { pdsOf } from '#lib/pages/data.js';
	import { profileQuery } from '#lib/prefetch.js';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { onPullRefresh } from '#lib/state/ui.svelte.js';
	import { ownSavedTab, savedSearchIn } from '#lib/state/saved.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import { profileTabs, rememberProfileTab } from '#lib/state/view-tabs.svelte.js';

	let actor = $derived(page.params.actor!);
	let profile = $derived(query(...profileQuery(actor)));
	$effect(() => {
		const current = profile;
		return onPullRefresh(() => current.reload());
	});
	let data = $derived(profile.data);
	let shadow = $derived(data && profileState(data));
	let mine = $derived(!!data && data.did === session.did);

	let posts = $derived([
		{ value: 'posts', label: 'Posts' },
		{ value: 'replies', label: 'Replies' },
		{ value: 'media', label: 'Media' },
		{ value: 'videos', label: 'Videos' },
		...(mine
			? [
					{ value: 'likes', label: 'Likes' },
					{ value: 'saved', label: 'Saved' }
				]
			: []),
		...(mine || data?.associated?.feedgens ? [{ value: 'feeds', label: 'Feeds' }] : []),
		...(data?.associated?.lists ? [{ value: 'lists', label: 'Lists' }] : []),
		...(data?.associated?.starterPacks ? [{ value: 'packs', label: 'Starter packs' }] : [])
	]);
	let tabKey = $derived(`${session.did ?? 'anon'}:${data?.did ?? actor}`);
	// The reader's own profile with a search of their saved posts in its address (a reload, an
	// old /saved link) opens on Saved.
	$effect(() => {
		const did = session.did;
		if (mine && did && savedSearchIn(page.url.searchParams)) untrack(() => ownSavedTab(did));
	});

	// Apps the reader switched on are offered where the account has records of theirs.
	let enabled = $derived(optionalApps.filter((app) => app.profile && appEnabled(app)));
	let collections = $derived(
		data && enabled.length
			? query(`collections:${data.did}`, async () => {
					const search = new URLSearchParams({ repo: data.did });
					const response = await fetch(
						`${await pdsOf(data.did)}/xrpc/com.atproto.repo.describeRepo?${search}`
					);
					return ((await response.json()) as { collections?: string[] }).collections ?? [];
				})
			: undefined
	);
	let used = $derived(appsWithRecords(enabled, collections?.data));
	// The app being looked at; none means the account's posts.
	let app = $derived(used.find((entry) => entry.id === profileTabs.get(`${tabKey}:app`)));
	let tabs = $derived(
		app ? app.profile!.sections.map(({ id, label }) => ({ value: id, label })) : posts
	);
	let key = $derived(app ? `${tabKey}:${app.id}` : tabKey);
	let tab = $derived(
		profileTabs.get(key) ?? app?.profile!.first?.(collections?.data ?? []) ?? tabs[0].value
	);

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
			...(posts.some((t) => t.value === 'feeds') && feeds ? [feeds] : []),
			...(posts.some((t) => t.value === 'lists') && lists ? [lists] : []),
			...(posts.some((t) => t.value === 'packs') && packs ? [packs] : [])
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

{#if data && shadow}
	<ProfileHeader profile={data} onchanged={() => profile.reload()} />
	{#if shadow.blocking || shadow.blockedBy}
		<p class="border-t line px-6 py-14 text-center text-sm muted">
			{shadow.blocking ? 'You have blocked this account.' : 'This account has blocked you.'}
		</p>
	{:else}
		<LiveIndicator did={data.did} {actor} collections={collections?.data} />
		<div class="border-t line">
			{#if used.length}
				<!-- Only for apps the account has records in; it opens gently when they are known. -->
				<div transition:reveal>
					<ToggleGroup
						size="xs"
						aria-label="Apps"
						class="mx-3 mt-2.5"
						bind:value={
							() => app?.id ?? 'posts',
							(value) => value && rememberProfileTab(`${tabKey}:app`, value)
						}
					>
						<ToggleGroupItem size="xs" value="posts">Bluesky</ToggleGroupItem>
						{#each used as entry (entry.id)}
							<ToggleGroupItem size="xs" value={entry.id}>{entry.label}</ToggleGroupItem>
						{/each}
					</ToggleGroup>
				</div>
			{/if}
			<Tabs
				items={tabs}
				bind:value={() => tab, (value) => rememberProfileTab(key, value)}
				label="Profile sections"
				class="tabs-bar {tabs.length === 1 ? 'tabs-single mt-2.5' : ''}"
			>
				{#snippet children(value)}
					{#if value === tab}
						{#if app}
							{#await app.profile!.load() then { default: Section }}
								<Section did={data.did} {mine} section={value} profile={data} />
							{/await}
						{:else if value in filters}
							<PostFeed source={{ type: 'author', actor: data.did, filter: filters[value] }} />
						{:else if value === 'likes'}
							<PostFeed source={{ type: 'likes', actor: data.did }} empty="No likes yet" />
						{:else if value === 'saved' && mine}
							<SavedPosts did={data.did} />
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
