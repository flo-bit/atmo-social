<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { Tabs } from '@atmo-dev/kit';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import { feedPager, type FeedSource } from '#lib/feeds.js';
	import Spinner from '#lib/components/Spinner.svelte';
	import { feedMeta, loadFeedMeta } from '#lib/state/feed-meta.svelte.js';
	import { DISCOVER } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';

	type Tab = { value: string; label: string; source: FeedSource };

	let pinned = $derived(session.prefs.savedFeeds.filter((f) => f.pinned));
	$effect(() => loadFeedMeta(pinned));

	let tabs = $derived.by((): Tab[] => {
		if (!session.signedIn)
			return [{ value: DISCOVER, label: 'Discover', source: { type: 'feed', uri: DISCOVER } }];
		return pinned.map((f) =>
			f.type === 'timeline'
				? { value: 'following', label: 'Following', source: { type: 'following' } }
				: {
						value: f.value,
						label: feedMeta[f.value]?.name ?? (f.value === DISCOVER ? 'Discover' : '…'),
						source: { type: f.type, uri: f.value } as FeedSource
					}
		);
	});

	// Once the visible feed is in, load the first page of every other tab, nearest first,
	// so switching never waits.
	$effect(() => {
		if (tabs.length < 2) return;
		const index = Math.max(
			0,
			tabs.findIndex((t) => t.value === tab)
		);
		if (!feedPager(tabs[index].source).loaded) return;
		const rest = tabs
			.map((t, i) => ({ t, distance: Math.abs(i - index) }))
			.filter((entry) => entry.distance > 0)
			.sort((a, b) => a.distance - b.distance);
		const timers = rest.map(({ t }, order) =>
			setTimeout(
				() => {
					const pager = feedPager(t.source);
					if (!pager.loaded && !pager.loading) void pager.more();
				},
				150 + order * 120
			)
		);
		return () => timers.forEach(clearTimeout);
	});

	const STORAGE = 'atmo-social:home-tab';
	let tab = $state(localStorage.getItem(STORAGE) ?? '');
	$effect(() => {
		if (tab) localStorage.setItem(STORAGE, tab);
	});

	// Each tab keeps its own scroll position.
	const scrolls = new Map<string, number>();
	let shown = untrack(() => tab);
	$effect.pre(() => {
		const next = tab;
		if (next === shown) return;
		if (shown) scrolls.set(shown, scrollY);
		const first = !shown;
		shown = next;
		if (!first) void tick().then(() => scrollTo({ top: scrolls.get(next) ?? 0 }));
	});
</script>

<h1 class="sr-only">Home</h1>

<div style="--header: 0rem">
	{#if !session.prefsReady}
		<!-- The account's own tabs are about to arrive; don't flash the defaults. -->
		<Spinner />
	{:else if tabs.length > 1}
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
