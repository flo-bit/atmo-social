<script lang="ts">
	import { ReviewCard, type ReviewCardProps } from '@atmo-dev/kit/watch';
	import { session } from '#lib/state/session.svelte.js';
	import { likesFor } from './likes.svelte.js';
	import { links } from './links.js';
	import WatchActions from './WatchActions.svelte';
	import { actionable } from './records.js';

	// The caller supplies an already moderated review. Never use viewer state from the index.
	let { review, ...props }: Omit<ReviewCardProps, 'viewerDid' | 'likes' | 'onsignin'> = $props();
	let viewer = $derived(session.did ? likesFor(session.did) : null);
	$effect(() => {
		if (review.text.trim()) void viewer?.load();
	});
</script>

{#key JSON.stringify( [session.generation, session.did, review.uri, review.media.creativeWorkType, review.media.tmdbId, review.media.title, review.media.year] )}
	<ReviewCard
		{links}
		{...props}
		review={viewer?.view(review) ?? review}
		viewerDid={session.did}
		likes={viewer?.available(review) ? viewer : undefined}
	>
		{#snippet posterActions(poster, media)}
			{@render poster()}
			{#if session.did && actionable(media)}
				<WatchActions did={session.did} {media} />
			{/if}
		{/snippet}
	</ReviewCard>
{/key}
