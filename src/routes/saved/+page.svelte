<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Tabs } from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostFeed from '#lib/components/post/PostFeed.svelte';
	import SearchBox from '#lib/components/SearchBox.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { SOURCES, type Source } from '#lib/library/doc.js';
	import { library, wakeLibrary } from '#lib/state/library.svelte.js';
	import { session } from '#lib/state/session.svelte.js';

	// The account's own saved, liked, written and reposted posts, searched on this device.
	const LABELS: Record<Source, string> = {
		bookmarks: 'Saved',
		likes: 'Likes',
		posts: 'Posts',
		reposts: 'Reposts'
	};
	const EMPTY: Record<Source, string> = {
		bookmarks: 'Posts you save appear here',
		likes: 'Posts you like appear here',
		posts: 'Your posts appear here',
		reposts: 'Posts you repost appear here'
	};

	let q = $derived(page.url.searchParams.get('q') ?? '');
	let chosen = $derived(page.url.searchParams.get('in') as Source | null);
	let tab = $derived<Source>(chosen && SOURCES.includes(chosen) ? chosen : 'bookmarks');
	let counts = $derived(library.counts[tab]);

	function show(next: { q?: string; tab?: string }) {
		const params = new URLSearchParams();
		const source = next.tab ?? tab;
		const query = next.q ?? q;
		if (source !== 'bookmarks') params.set('in', source);
		if (query) params.set('q', query);
		const search = params.toString();
		// Typing and switching refine one screen; Back leaves it.
		void goto(search ? `/saved?${search}` : '/saved', { replace: true, reset: false });
	}

	$effect(() => {
		if (session.signedIn) wakeLibrary();
	});
</script>

<svelte:head><title>Saved · Atmo Social</title></svelte:head>

{#if session.signedIn}
	<PageHeader root>
		<SearchBox
			value={q}
			local
			placeholder="Search {LABELS[tab].toLowerCase()}"
			onsearch={(value) => show({ q: value })}
		/>
	</PageHeader>
	<Tabs
		items={SOURCES.map((source) => ({ value: source, label: LABELS[source] }))}
		bind:value={() => tab, (value) => show({ tab: value })}
		label="Collection"
		class="tabs-bar"
	>
		{#snippet children(value)}
			{#if value === tab}
				{#if counts.total}
					<p class="border-b line px-4 py-2 text-xs muted" role="status">
						{counts.indexed.toLocaleString()} of {counts.total.toLocaleString()} indexed
					</p>
				{/if}
				<PostFeed
					source={{ type: 'library', source: tab, q: q.trim() }}
					empty={q.trim() ? 'No posts found' : EMPTY[tab]}
				/>
			{/if}
		{/snippet}
	</Tabs>
{:else}
	<PageHeader title="Saved" root />
	<SignedOut text="Sign in to see your saved posts" />
{/if}
