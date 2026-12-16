<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { Button, Icon, IconButton } from '@atmo-dev/kit';
	import {
		Blend,
		ChevronDown,
		List,
		ListFilter,
		RefreshCw,
		Rss,
		Settings2,
		Users
	} from '@sketchyicons/svelte';
	import { FOR_YOU_FEED_URI } from '#lib/atmosphere/types.js';
	import ForYouFilter from './ForYouFilter.svelte';
	import Menu from '#lib/components/Menu.svelte';
	import MenuButton from '#lib/components/MenuButton.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import { feedPager, type FeedSource } from '#lib/feeds.js';
	import Spinner from '#lib/components/Spinner.svelte';
	import { feedMeta, loadFeedMeta } from '#lib/state/feed-meta.svelte.js';
	import { DISCOVER } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';
	import { localFeeds, localFeedTab } from '#lib/state/local-feeds.svelte.js';
	import { chrome, chromeNavigated, home, showHomeTab } from '#lib/state/ui.svelte.js';

	let { active }: { active: boolean } = $props();
	type Tab = { value: string; label: string; source: FeedSource; mixed?: boolean };

	let pinned = $derived(session.prefs.savedFeeds.filter((f) => f.pinned));
	$effect(() => loadFeedMeta(pinned));

	// Feeds made on this device come after the account's own, unless they are set to come first.
	const localTabs = (first: boolean) =>
		localFeeds.items
			.filter((feed) => !!feed.first === first)
			.map((feed): Tab => ({
				value: localFeedTab(feed.id),
				label: feed.name,
				mixed: feed.sources.length > 1,
				source: { type: 'local', id: feed.id, rev: feed.rev }
			}));
	let leading = $derived(localTabs(true));
	let local = $derived(localTabs(false));
	let tabs = $derived.by((): Tab[] => {
		if (!session.signedIn)
			return [
				...leading,
				{ value: DISCOVER, label: 'Discover', source: { type: 'feed', uri: DISCOVER } },
				...local
			];
		return [
			...leading,
			...pinned.map((f): Tab =>
				f.type === 'timeline'
					? { value: 'following', label: 'Following', source: { type: 'following' } }
					: {
							value: f.value,
							label: feedMeta[f.value]?.name ?? (f.value === DISCOVER ? 'Discover' : '…'),
							source: { type: f.type, uri: f.value } as FeedSource
						}
			),
			...local
		];
	});

	// Once the visible feed is in, load the first page of every other tab, nearest first,
	// so switching never waits.
	$effect(() => {
		if (!active || tabs.length < 2) return;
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

	let tab = $derived(home.tab);
	// The remembered feed may no longer be pinned.
	let current = $derived(tabs.find((t) => t.value === tab) ?? tabs[0]);

	// Retain the last three visited feeds, not every pinned feed's DOM.
	let visited = $state<string[]>([]);
	$effect(() => {
		if (!active || !current) return;
		const value = current.value;
		visited = [...untrack(() => visited).filter((id) => id !== value), value].slice(-3);
	});
	let retained = $derived(tabs.filter((t) => visited.includes(t.value) || t === current));

	// Each tab keeps its own scroll position.
	const scrolls = new Map<string, number>();
	let shown = untrack(() => current?.value ?? '');
	$effect.pre(() => {
		if (!active) return;
		const next = current?.value ?? '';
		if (next === shown) return;
		if (shown) scrolls.set(shown, scrollY);
		const first = !shown;
		shown = next;
		if (!first)
			void tick().then(() => {
				chromeNavigated();
				scrollTo({ top: scrolls.get(next) ?? 0 });
			});
	});

	let list = $derived(current && feedPager(current.source));
	function refresh() {
		scrollTo({ top: 0 });
		void list?.refresh();
	}

	// Choosing Home while already on it reloads the feed being shown.
	beforeNavigate((navigation) => {
		if (navigation.type === 'popstate' || !current) return;
		if (navigation.from?.url.pathname !== '/' || navigation.to?.url.pathname !== '/') return;
		refresh();
	});
</script>

<h1 class="sr-only">Home</h1>
<!-- Without the feed bar, nothing else keeps the first rows clear of the status bar. -->
{#if !session.prefsReady || !current}<div class="h-[env(safe-area-inset-top)]"></div>{/if}

{#if !session.prefsReady}
	<!-- The account's own feeds are about to arrive; don't flash the defaults. -->
	<Spinner />
{:else if current}
	<!-- On small screens the bar also holds the way into the menu, so it is always there. -->
	<div
		data-top-bar
		inert={chrome.topHidden}
		class="sticky top-0 z-30 flex h-[calc(3.5rem+1px+env(safe-area-inset-top))] items-center border-b line page px-2 pt-[env(safe-area-inset-top)] transition-transform duration-200 motion-reduce:transition-none {chrome.topHidden
			? '-translate-y-full'
			: ''}"
	>
		<MenuButton />
		<Menu
			label="Feeds"
			align="start"
			items={[
				...tabs.map((t) => ({
					key: t.value,
					label: t.label,
					icon:
						t.source.type === 'following'
							? Users
							: t.source.type === 'list'
								? List
								: t.mixed
									? Blend
									: t.source.type === 'local'
										? ListFilter
										: Rss,
					image: feedMeta[t.value]?.avatar,
					checked: t.value === current.value,
					onselect: () => showHomeTab(t.value)
				})),
				{ label: 'Edit feeds', icon: Settings2, separated: true, href: '/feeds' }
			]}
		>
			{#snippet trigger({ props })}
				<Button
					{...props}
					variant="ghost"
					class="min-w-0 shrink gap-1.5 px-2.5 text-base font-semibold text-base-950 dark:text-base-50"
				>
					<span class="truncate">{current.label}</span>
					<Icon img={ChevronDown} size={17} class="muted" />
				</Button>
			{/snippet}
		</Menu>
		<div class="ml-auto flex shrink-0">
			{#if session.signedIn && current.value === FOR_YOU_FEED_URI}
				{#key session.did}<ForYouFilter />{/key}
			{/if}
			<IconButton
				label="Refresh feed"
				onclick={refresh}
				disabled={list.loading}
				aria-busy={list.loading}
			>
				<Icon img={RefreshCw} size={18} class={list.loading ? 'motion-safe:animate-spin' : ''} />
			</IconButton>
		</div>
	</div>
	{#each retained as feed (feed.value)}
		<div hidden={feed.value !== current.value} data-home-feed={feed.value}>
			<PostFeed source={feed.source} active={active && feed.value === current.value} local />
		</div>
	{/each}
{:else}
	<p class="px-6 py-14 text-center text-sm muted">
		No pinned feeds. <a href="/feeds" class="action">Choose feeds</a>
	</p>
{/if}
