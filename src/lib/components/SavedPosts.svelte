<script lang="ts">
	import { ToggleGroup, ToggleGroupItem } from '@atmo-dev/kit';
	import { SOURCES, type Source } from '#lib/library/doc.js';
	import { library, wakeLibrary } from '#lib/state/library.svelte.js';
	import { savedSearch, setSavedSearch } from '#lib/state/saved.svelte.js';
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
	let search = $derived(savedSearch(did));
	let q = $derived(search.q.trim());
	// Without a search this is the list of saved posts; the others have tabs of their own.
	let source = $derived<Source>(q ? search.source : 'bookmarks');
	let counts = $derived(library.counts[source]);

	$effect(() => wakeLibrary());
</script>

<div class="flex border-b line px-2 py-2">
	<SearchBox
		value={search.q}
		local
		placeholder="Search saved"
		onsearch={(value) => setSavedSearch(did, { q: value })}
	/>
</div>
{#if q}
	<ToggleGroup
		size="xs"
		aria-label="Search in"
		class="mx-3 my-2.5"
		bind:value={() => source, (value) => setSavedSearch(did, { source: value })}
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
