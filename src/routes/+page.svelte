<script lang="ts">
	import { Tabs } from '@atmo-dev/kit';
	import { get } from '#lib/api.js';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import { feedPager, type FeedSource } from '#lib/feeds.js';
	import { DISCOVER } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';

	type Tab = { value: string; label: string; source: FeedSource };

	// Feed and list names for the pinned tabs; cached for the session.
	let names = $state<Record<string, string>>({});
	let pinned = $derived(session.prefs.savedFeeds.filter((f) => f.pinned));

	$effect(() => {
		const feeds = pinned.filter((f) => f.type === 'feed' && !names[f.value]).map((f) => f.value);
		const lists = pinned.filter((f) => f.type === 'list' && !names[f.value]).map((f) => f.value);
		if (feeds.length)
			void get('app.bsky.feed.getFeedGenerators', { feeds })
				.then((r) => {
					for (const feed of r.feeds) names[feed.uri] = feed.displayName;
				})
				.catch(() => {});
		for (const list of lists)
			void get('app.bsky.graph.getList', { list, limit: 1 })
				.then((r) => (names[list] = r.list.name))
				.catch(() => {});
	});

	let tabs = $derived.by((): Tab[] => {
		if (!session.signedIn)
			return [{ value: DISCOVER, label: 'Discover', source: { type: 'feed', uri: DISCOVER } }];
		return pinned.map((f) =>
			f.type === 'timeline'
				? { value: 'following', label: 'Following', source: { type: 'following' } }
				: {
						value: f.value,
						label: names[f.value] ?? (f.value === DISCOVER ? 'Discover' : '…'),
						source: { type: f.type, uri: f.value } as FeedSource
					}
		);
	});

	// Once the visible feed is in, load the first page of its neighbours so switching is instant.
	$effect(() => {
		if (tabs.length < 2) return;
		const index = Math.max(
			0,
			tabs.findIndex((t) => t.value === tab)
		);
		if (!feedPager(tabs[index].source).loaded) return;
		const next = [tabs[index + 1], tabs[index - 1]].filter((t) => !!t);
		const timer = setTimeout(() => {
			for (const t of next) {
				const pager = feedPager(t.source);
				if (!pager.loaded && !pager.loading) void pager.more();
			}
		}, 400);
		return () => clearTimeout(timer);
	});

	const STORAGE = 'atmo-social:home-tab';
	let tab = $state(sessionStorage.getItem(STORAGE) ?? '');
	$effect(() => {
		if (tab) sessionStorage.setItem(STORAGE, tab);
	});
</script>

<h1 class="sr-only">Home</h1>

<div style="--header: 0rem">
	{#if tabs.length > 1}
		<Tabs items={tabs} bind:value={tab} label="Feeds" class="tabs-bar">
			{#snippet children(value)}
				{@const current = tabs.find((t) => t.value === value)}
				{#if current && value === tab}
					<PostFeed source={current.source} poll />
				{/if}
			{/snippet}
		</Tabs>
	{:else if tabs.length}
		<PostFeed source={tabs[0].source} poll />
	{:else}
		<p class="px-6 py-14 text-center text-sm muted">
			No pinned feeds. <a href="/feeds" class="action hover:underline">Choose feeds</a>
		</p>
	{/if}
</div>
