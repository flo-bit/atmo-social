<script lang="ts">
	import { ReviewCard, type ReviewCardModel, type WatchActor } from '@atmo-dev/kit/watch';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import type { Pager } from '#lib/state/pager.svelte.js';
	import { shutNow } from '#lib/state/shadow.svelte.js';
	import Empty from './Empty.svelte';
	import { links } from './links.js';
	import { withoutOwnPicture } from './moderation.js';

	/**
	 * Written reviews. Their titles and the reviews themselves are on atmo.watch; their authors'
	 * names lead to their profiles here. Likes are counted, not given: that is done on atmo.watch.
	 */
	let {
		pager,
		empty,
		author,
		mine = false,
		covered = false
	}: {
		pager: Pager<ReviewCardModel>;
		empty: string;
		/** One account's reviews, on its profile: named as the profile names it. */
		author?: WatchActor;
		mine?: boolean;
		/** The account's pictures are covered, and posters from its repository with them. */
		covered?: boolean;
	} = $props();
	const shown = (review: ReviewCardModel): ReviewCardModel => ({
		...review,
		...(author ? { author } : {}),
		...(covered
			? { media: withoutOwnPicture(review.media) ?? { ...review.media, poster: null } }
			: {})
	});
</script>

<InfiniteList {pager} key={(review) => review.uri} empty="">
	{#snippet item(review)}
		<!-- An author muted or blocked since the list was read is left out at once. -->
		{#if author || !shutNow(review.author.did)}
			<div class="border-b line px-4" data-watch-review-row>
				<ReviewCard review={shown(review)} {links} class="px-0 sm:px-0" />
			</div>
		{/if}
	{/snippet}
</InfiniteList>
{#if pager.empty && pager.done}
	<Empty text={empty} {mine} />
{/if}
