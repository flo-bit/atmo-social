<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { ToggleGroup, ToggleGroupItem } from '@atmo-dev/kit';
	import { SOURCES, type Source } from '#lib/library/doc.js';
	import { library, wakeLibrary } from '#lib/state/library.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import {
		savedSearch,
		savedSearchIn,
		setSavedSearch,
		withSavedSearch
	} from '#lib/state/saved.svelte.js';
	import PostFeed from './post/PostFeed.svelte';
	import SearchBox from './SearchBox.svelte';

	// The reader's saved posts, on their own profile. They are kept on this device, so they can
	// be searched at once; a search can also look through their likes, posts and reposts.
	let { did }: { did: string } = $props();

	const LABELS: Record<Source, string> = {
		bookmarks: 'Saved',
		likes: 'Likes',
		posts: 'Posts',
		reposts: 'Reposts'
	};
	// The search is in the address too, as it was on the old Saved page: a reload or a link
	// keeps it. Without one there, the search the tab was left with.
	let search = $derived(savedSearchIn(page.url.searchParams) ?? savedSearch(did));
	let q = $derived(search.q.trim());
	// Without a search this is the list of saved posts, the others having tabs of their own;
	// unless a link asked for one of them (`/saved?in=likes`).
	let choosing = $derived(!!q || search.source !== 'bookmarks');
	let source = $derived(search.source);
	let counts = $derived(library.counts[source]);

	// Typing and choosing refine one screen; Back leaves it.
	const write = (url: URL) =>
		url.search !== page.url.search && void goto(url, { replace: true, reset: false });
	function show(next: { q?: string; source?: Source }) {
		setSavedSearch(did, next);
		write(withSavedSearch(page.url, savedSearch(did)));
	}
	// What the address says is remembered; what is remembered goes into the address. Not while
	// the router is on its way somewhere: that would take the navigation's place.
	$effect(() => {
		if (navigating.type !== null) return;
		const url = page.url;
		untrack(() => {
			const given = savedSearchIn(url.searchParams);
			if (given) setSavedSearch(did, given);
			write(withSavedSearch(url, savedSearch(did)));
		});
	});
	// Another tab of the profile has no search in its address. Another page, or another
	// account, sees to its own.
	$effect(
		() => () =>
			navigating.type === null &&
			session.did === did &&
			write(withSavedSearch(page.url, { q: '', source: 'bookmarks' }))
	);

	$effect(() => wakeLibrary());
</script>

<div class="flex border-b line px-2 py-2">
	<SearchBox
		value={search.q}
		local
		placeholder="Search saved"
		onsearch={(value) =>
			// A search that is cleared leaves the saved posts.
			show(value.trim() ? { q: value } : { q: value, source: 'bookmarks' })}
	/>
</div>
{#if choosing}
	<ToggleGroup
		size="xs"
		aria-label="Search in"
		class="mx-3 my-2.5"
		bind:value={() => source, (value) => value && show({ source: value as Source })}
	>
		{#each SOURCES as each (each)}
			<ToggleGroupItem size="xs" value={each}>{LABELS[each]}</ToggleGroupItem>
		{/each}
	</ToggleGroup>
{/if}
{#if counts.total && counts.indexed < counts.total}
	<p class="border-b line px-4 py-2 text-xs muted" role="status">
		{counts.indexed.toLocaleString()} of {counts.total.toLocaleString()} indexed
	</p>
{/if}
<PostFeed
	source={{ type: 'library', source, q }}
	empty={q ? 'No posts found' : 'No saved posts yet'}
/>
