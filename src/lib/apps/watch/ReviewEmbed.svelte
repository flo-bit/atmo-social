<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import {
		watchReviewLinkEmbed,
		type ReviewCardModel,
		type ReviewLinkEmbedRef
	} from '@atmo-dev/kit/watch';
	import { whenNear } from '#lib/util/near.js';
	import { getExternal } from '../external.js';

	// Kit's review card. Nothing is asked for until it comes near the screen: feeds render rows
	// far ahead. In a post whose media is covered the link stays a link card, with no poster.
	let props: LinkEmbedProps<ReviewLinkEmbedRef, ReviewCardModel> = $props();
	const external = getExternal();
	const card = watchReviewLinkEmbed().load();

	let seen = $state(false);
</script>

<div data-watch-review {@attach whenNear(() => (seen = true))}>
	{#if seen && !external?.().covered}
		{#await card}
			{@render props.fallback()}
		{:then { default: Card }}
			<Card {...props} />
		{:catch}
			{@render props.fallback()}
		{/await}
	{:else}
		{@render props.fallback()}
	{/if}
</div>
