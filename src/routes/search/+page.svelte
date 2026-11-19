<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Subheading, Tabs } from '@atmo-dev/kit';
	import { get } from '#lib/api.js';
	import FeedCard from '#lib/components/FeedCard.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import ProfileList from '#lib/components/ProfileList.svelte';
	import RecentSearches from '#lib/components/RecentSearches.svelte';
	import SearchBox from '#lib/components/SearchBox.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import ProfileRow from '#lib/components/ProfileRow.svelte';
	import { exploreQueries } from '#lib/prefetch.js';
	import { readQuery } from '#lib/search-query.js';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { rememberPerson, rememberQuery } from '#lib/state/recent-searches.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { compact } from '#lib/util/format.js';

	let q = $derived(page.url.searchParams.get('q')?.trim() ?? '');
	// Post search needs an account; signed-out visitors start with people.
	let tab = $state(session.signedIn ? 'top' : 'people');
	// Filters narrow posts; accounts and feeds are found by the query's words alone.
	let words = $derived(readQuery(q, session.did ?? undefined).query ?? '');

	let people = $derived(
		pager(
			`search-people:${words}`,
			() =>
				new Pager<Profile>(async (cursor) => {
					const r = await get('app.bsky.actor.searchActors', { q: words, cursor, limit: 30 });
					return { items: r.actors, cursor: r.cursor };
				})
		)
	);
	let feeds = $derived(
		pager(
			`search-feeds:${words}`,
			() =>
				new Pager<AppBskyFeedDefs.GeneratorView>(async (cursor) => {
					const r = await get('app.bsky.unspecced.getPopularFeedGenerators', {
						query: words,
						cursor,
						limit: 30
					});
					return { items: r.feeds, cursor: r.cursor };
				})
		)
	);

	// Explore content for an empty query.
	let trends = $derived(q ? undefined : query(...exploreQueries.trends));
	let suggestions = $derived(
		q || !session.signedIn ? undefined : query(...exploreQueries.suggestions)
	);
	let popular = $derived(q ? undefined : query(...exploreQueries.feeds));
</script>

<svelte:head><title>{q ? `${q} · ` : ''}Search · Atmo Social</title></svelte:head>

<PageHeader root>
	<SearchBox
		value={q}
		onsearch={(value) => {
			rememberQuery(value);
			void goto(value ? `/search?q=${encodeURIComponent(value)}` : '/search');
		}}
	/>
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
				{#if (value === 'people' || value === 'feeds') && !words}
					<p class="px-4 py-10 text-center text-sm muted">
						Filters apply to posts. Add a word to search {value}.
					</p>
				{:else if value === 'people'}
					<ProfileList pager={people} filter empty="No accounts found" onopen={rememberPerson} />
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
	<RecentSearches />
	{#if trends?.data?.trends.length}
		<section class="border-b line py-4">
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
