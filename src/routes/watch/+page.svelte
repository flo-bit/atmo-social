<script lang="ts">
	import { Subheading } from '@atmo-dev/kit';
	import Activity from '#lib/apps/watch/Activity.svelte';
	import { friendsReviews, recentReviews } from '#lib/apps/watch/lists.js';
	import Reviews from '#lib/apps/watch/Reviews.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { session } from '#lib/state/session.svelte.js';
</script>

<PageHeader title="Movies & TV" root />

{#if session.did}
	<Subheading class="px-4 pt-5 pb-3">New from friends</Subheading>
	<Activity viewer={session.did} />
	<Subheading class="border-t line px-4 pt-5 pb-2">Reviews from friends</Subheading>
	<Reviews pager={friendsReviews(session.did)} empty="No reviews from people you follow yet" />
{:else}
	<Reviews pager={recentReviews()} empty="No reviews yet" />
{/if}
