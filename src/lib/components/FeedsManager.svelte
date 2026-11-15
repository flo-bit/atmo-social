<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { Button, Icon, IconButton, Input, Subheading } from '@atmo-dev/kit';
	import {
		ChevronDown,
		ChevronUp,
		List,
		ListFilter,
		Pin,
		PinOff,
		Rss,
		Trash2,
		Users
	} from '@sketchyicons/svelte';
	import { get } from '#lib/api.js';
	import FeedCard from './FeedCard.svelte';
	import InfiniteList from './InfiniteList.svelte';
	import { feedMeta, loadFeedMeta } from '#lib/state/feed-meta.svelte.js';
	import { describeLocalFeed } from '#lib/local-feeds.js';
	import { movePinned, removeFeed, setPinned } from '#lib/saved-feeds.js';
	import { localFeeds, localFeedTab, removeLocalFeed } from '#lib/state/local-feeds.svelte.js';
	import { showHomeTab } from '#lib/state/ui.svelte.js';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	let saved = $derived(session.prefs.savedFeeds);
	let pinned = $derived(saved.filter((f) => f.pinned));
	let ordered = $derived([...pinned, ...saved.filter((f) => !f.pinned)]);

	$effect(() => loadFeedMeta(saved));

	let q = $state('');
	let term = $state('');
	$effect(() => {
		const value = q.trim();
		const timer = setTimeout(() => (term = value), 300);
		return () => clearTimeout(timer);
	});
	let discover = $derived(
		pager(
			`discover-feeds:${term}`,
			() =>
				new Pager<AppBskyFeedDefs.GeneratorView>(async (cursor) => {
					const r = await get('app.bsky.unspecced.getPopularFeedGenerators', {
						query: term || undefined,
						cursor,
						limit: 30
					});
					return { items: r.feeds, cursor: r.cursor };
				})
		)
	);
</script>

{#if session.signedIn}
	<section aria-label="My feeds">
		<div class="flex items-center justify-between px-4 pt-4 pb-2">
			<Subheading>My feeds</Subheading>
			<Button href="/lists" variant="secondary" size="sm">Lists</Button>
		</div>
		<ul>
			{#each ordered as feed (feed.id)}
				{@const meta =
					feed.type === 'timeline'
						? { name: 'Following', href: '/' }
						: (feedMeta[feed.value] ?? { name: '…' })}
				{@const index = pinned.indexOf(feed)}
				<li class="flex items-center gap-2 border-b line py-2 pr-2 pl-4">
					<a href={meta.href} class="flex min-w-0 flex-1 items-center gap-3">
						{#if meta.avatar}
							<img src={meta.avatar} alt="" class="size-9 shrink-0 rounded-lg object-cover" />
						{:else}
							<span class="grid size-9 shrink-0 place-items-center rounded-lg recess muted">
								<Icon
									img={feed.type === 'timeline' ? Users : feed.type === 'list' ? List : Rss}
									size={18}
								/>
							</span>
						{/if}
						<span class="min-w-0">
							<span class="block truncate text-[15px] font-medium">{meta.name}</span>
							{#if meta.by}<span class="block truncate text-xs muted">by @{meta.by}</span>{/if}
						</span>
					</a>
					{#if feed.pinned}
						<IconButton
							label="Move up"
							size="sm"
							disabled={index <= 0}
							onclick={() => movePinned(feed.value, -1)}
							><Icon img={ChevronUp} size={17} /></IconButton
						>
						<IconButton
							label="Move down"
							size="sm"
							disabled={index === pinned.length - 1}
							onclick={() => movePinned(feed.value, 1)}
							><Icon img={ChevronDown} size={17} /></IconButton
						>
					{/if}
					<IconButton
						label={feed.pinned ? 'Unpin from home' : 'Pin to home'}
						size="sm"
						class={feed.pinned ? 'action' : ''}
						aria-pressed={feed.pinned}
						onclick={() => setPinned(feed.value, !feed.pinned)}
					>
						<Icon img={feed.pinned ? Pin : PinOff} size={17} />
					</IconButton>
					{#if feed.type !== 'timeline'}
						<IconButton label="Remove" size="sm" onclick={() => removeFeed(feed.value)}>
							<Icon img={Trash2} size={17} />
						</IconButton>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if localFeeds.items.length}
	<section aria-label="Feeds on this device">
		<Subheading class="px-4 pt-5 pb-2">On this device</Subheading>
		<ul>
			{#each localFeeds.items as feed (feed.id)}
				<li class="flex items-center gap-2 border-b line py-2 pr-2 pl-4">
					<a
						href="/"
						class="flex min-w-0 flex-1 items-center gap-3"
						onclick={() => showHomeTab(localFeedTab(feed.id))}
					>
						<span class="grid size-9 shrink-0 place-items-center rounded-lg recess muted">
							<Icon img={ListFilter} size={18} />
						</span>
						<span class="min-w-0">
							<span class="block truncate text-[15px] font-medium">{feed.name}</span>
							<span class="block truncate text-xs muted">{describeLocalFeed(feed)}</span>
						</span>
					</a>
					<IconButton label="Remove" size="sm" onclick={() => removeLocalFeed(feed.id)}>
						<Icon img={Trash2} size={17} />
					</IconButton>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section aria-label="Discover feeds">
	<Subheading class="px-4 pt-5 pb-2">Discover feeds</Subheading>
	<div class="border-b line px-4 pb-3">
		<Input type="search" bind:value={q} placeholder="Search feeds" aria-label="Search feeds" />
	</div>
	<InfiniteList pager={discover} key={(feed) => feed.uri} empty="No feeds found">
		{#snippet item(feed)}<FeedCard {feed} />{/snippet}
	</InfiniteList>
</section>
