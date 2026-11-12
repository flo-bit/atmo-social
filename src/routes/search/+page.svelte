<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Icon, Input, Subheading, Tabs } from '@atmo-dev/kit';
	import { Search } from '@sketchyicons/svelte';
	import { get } from '#lib/api.js';
	import FeedCard from '#lib/components/FeedCard.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import ProfileList from '#lib/components/ProfileList.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import ProfileRow from '#lib/components/ProfileRow.svelte';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { compact } from '#lib/util/format.js';

	let q = $derived(page.url.searchParams.get('q')?.trim() ?? '');
	let text = $state('');
	// Post search needs an account; signed-out visitors start with people.
	let tab = $state(session.signedIn ? 'top' : 'people');
	// Keep the field in sync when the query changes through navigation.
	$effect(() => {
		text = page.url.searchParams.get('q') ?? '';
	});

	function submit(event: SubmitEvent) {
		event.preventDefault();
		const value = text.trim();
		void goto(value ? `/search?q=${encodeURIComponent(value)}` : '/search');
	}

	let people = $derived(
		pager(
			`search-people:${q}`,
			() =>
				new Pager<Profile>(async (cursor) => {
					const r = await get('app.bsky.actor.searchActors', { q, cursor, limit: 30 });
					return { items: r.actors, cursor: r.cursor };
				})
		)
	);
	let feeds = $derived(
		pager(
			`search-feeds:${q}`,
			() =>
				new Pager<AppBskyFeedDefs.GeneratorView>(async (cursor) => {
					const r = await get('app.bsky.unspecced.getPopularFeedGenerators', {
						query: q,
						cursor,
						limit: 30
					});
					return { items: r.feeds, cursor: r.cursor };
				})
		)
	);

	// Explore content for an empty query.
	let trends = $derived(
		q ? undefined : query('trends', () => get('app.bsky.unspecced.getTrends', { limit: 10 }))
	);
	let suggestions = $derived(
		q || !session.signedIn
			? undefined
			: query('suggestions', () => get('app.bsky.actor.getSuggestions', { limit: 10 }))
	);
	let popular = $derived(
		q
			? undefined
			: query('popular-feeds', () =>
					get('app.bsky.unspecced.getPopularFeedGenerators', { limit: 8 })
				)
	);
</script>

<svelte:head><title>{q ? `${q} · ` : ''}Search · Atmo Social</title></svelte:head>

<PageHeader root>
	<form class="relative min-w-0 flex-[100]" role="search" onsubmit={submit}>
		<Icon
			img={Search}
			size={17}
			class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 muted"
		/>
		<Input
			type="search"
			bind:value={text}
			placeholder="Search"
			aria-label="Search"
			enterkeyhint="search"
			class="min-h-10 py-2 pl-9"
		/>
	</form>
</PageHeader>

{#if q}
	<Tabs
		items={[
			{ value: 'top', label: 'Top' },
			{ value: 'latest', label: 'Latest' },
			{ value: 'people', label: 'People' },
			{ value: 'feeds', label: 'Feeds' }
		]}
		bind:value={tab}
		label="Result type"
		class="tabs-bar"
	>
		{#snippet children(value)}
			{#if value === tab}
				{#if value === 'people'}
					<ProfileList pager={people} filter empty="No accounts found" />
				{:else if value === 'feeds'}
					<InfiniteList pager={feeds} key={(feed) => feed.uri} empty="No feeds found">
						{#snippet item(feed)}<FeedCard {feed} />{/snippet}
					</InfiniteList>
				{:else if session.signedIn}
					<PostFeed
						source={{ type: 'search', q, sort: value as 'top' | 'latest' }}
						empty="No posts found"
					/>
				{:else}
					<SignedOut text="Sign in to search posts" />
				{/if}
			{/if}
		{/snippet}
	</Tabs>
{:else}
	{#if trends?.data?.trends.length}
		<section class="border-b py-4 line">
			<Subheading class="px-4">Trending</Subheading>
			<ol class="mt-2">
				{#each trends.data.trends as trend, index (trend.topic)}
					<li>
						<a href={trend.link} class="flex items-baseline gap-3 px-4 py-2 hover:recess">
							<span class="w-5 shrink-0 text-right text-sm muted">{index + 1}</span>
							<span class="min-w-0 flex-1">
								<span class="block truncate text-[15px] font-medium">{trend.displayName}</span>
								<span class="block truncate text-xs muted">
									{compact(trend.postCount)} posts{trend.category ? ` · ${trend.category}` : ''}
								</span>
							</span>
						</a>
					</li>
				{/each}
			</ol>
		</section>
	{/if}
	{#if suggestions?.data?.actors.length}
		<section>
			<Subheading class="px-4 pt-4 pb-1">Suggested accounts</Subheading>
			{#each suggestions.data.actors as profile (profile.did)}
				<ProfileRow {profile} />
			{/each}
		</section>
	{/if}
	{#if popular?.data?.feeds.length}
		<section>
			<Subheading class="px-4 pt-4 pb-1">Popular feeds</Subheading>
			{#each popular.data.feeds as feed (feed.uri)}
				<FeedCard {feed} />
			{/each}
		</section>
	{/if}
{/if}
