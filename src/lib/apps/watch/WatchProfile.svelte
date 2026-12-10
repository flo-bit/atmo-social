<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { current } from '../blog/author.js';
	import { streamVerdict } from '../streamplace/moderation.js';
	import type { ProfileSectionProps } from '../types.js';
	import Favorites from './Favorites.svelte';
	import { accountReviews, watchedList, watchlistList } from './lists.js';
	import { actorOf, decided } from './moderation.js';
	import Posters from './Posters.svelte';
	import Reviews from './Reviews.svelte';

	let { did, mine, section, profile }: ProfileSectionProps = $props();

	// The account as the profile page has already read it; looked up only without that.
	let given = $derived(profile?.did === did ? profile : undefined);
	let lookup = $derived(given ? undefined : query(...profileQuery(did)));
	let account = $derived(given ?? lookup?.data);
	// Its own profile keeps a muted or covered account's titles and reviews, without the
	// pictures it chose; a hidden one shows none.
	let verdict = $derived(account && streamVerdict(current(account), session.moderation));
	let covered = $derived(!!(verdict?.cover || verdict?.muted));
	let author = $derived(account && actorOf(current(account), session.moderation));
</script>

{#if verdict?.hidden}
	<p class="px-6 py-14 text-center text-sm muted" data-watch-gate="hidden">{verdict.hidden}</p>
{:else if verdict && !decided(verdict)}
	<!-- Moderation that could not be worked out is not a pass. -->
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center" data-watch-gate="unknown">
		<p class="text-sm muted">Could not load this</p>
		<Button variant="secondary" size="sm" onclick={() => lookup?.reload()}>Try again</Button>
	</div>
{:else if verdict && author}
	<Favorites {did} {mine} {covered} />
	{#if section === 'reviews'}
		<Reviews pager={accountReviews(did)} {author} {mine} {covered} empty="No reviews yet" />
	{:else if section === 'watchlist'}
		<Posters pager={watchlistList(did)} {mine} {covered} empty="Nothing on the watchlist" />
	{:else}
		<Posters pager={watchedList(did)} {mine} {covered} empty="Nothing watched yet" />
	{/if}
{:else if lookup?.error}
	<!-- Without the account's moderation nothing is shown. -->
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center">
		<p class="text-sm muted">{lookup.error}</p>
		<Button variant="secondary" size="sm" onclick={() => lookup?.reload()}>Try again</Button>
	</div>
{:else}
	<Spinner />
{/if}
