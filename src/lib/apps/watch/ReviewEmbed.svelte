<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import type { ReviewCardModel, ReviewLinkEmbedRef } from '@atmo-dev/kit/watch';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { whenNear } from '#lib/util/near.js';
	import { authorQuery, current } from '../blog/author.js';
	import { getExternal } from '../external.js';
	import { indexedReview } from './embed.js';
	import { kitEmbed } from './index.js';
	import { links } from './links.js';
	import WatchReview from './WatchReview.svelte';
	import { actorOf, listable } from './moderation.js';

	// Kit's review card, given the review to show. Nothing is asked for until it comes near the
	// screen: feeds render rows far ahead. In a post whose media is covered the link stays a link
	// card, with no poster. Until the author is known to be one the reader may be shown, and the
	// moment that changes (a block, a mute), it is the link card too.
	let props: LinkEmbedProps<ReviewLinkEmbedRef, ReviewCardModel> = $props();
	const external = getExternal();
	let card = $derived(kitEmbed.load());

	let seen = $state(false);
	let covered = $derived(!!external?.().covered);
	// As Blog's cards look authors up: shared between cards, refreshed, and per reader.
	let lookup = $derived(seen && !covered ? query(...authorQuery(props.ref.actor)) : undefined);
	// A block or mute made in this session counts at once.
	let author = $derived(lookup?.data ? current(lookup.data) : undefined);
	let named = $derived(!props.ref.actor.startsWith('did:') || author?.did === props.ref.actor);
	let did = $derived(
		author && named && listable(author, session.moderation) ? author.did : undefined
	);

	let found = $state.raw<{ key: string; review: ReviewCardModel | null }>();
	let key = $derived(did && `${did}/${props.ref.rkey}`);
	$effect(() => {
		if (!did || !key) return;
		const wanted = key;
		let alive = true;
		indexedReview(did, props.ref.rkey).then(
			(review) => alive && (found = { key: wanted, review }),
			() => alive && (found = { key: wanted, review: null })
		);
		return () => (alive = false);
	});
	let data = $derived(
		author && did && found && found.key === key && found.review
			? { ...found.review, author: actorOf(author, session.moderation) }
			: undefined
	);
</script>

<div data-watch-review {@attach whenNear(() => (seen = true))}>
	{#if data && session.did && data.text.trim()}
		<WatchReview
			review={data}
			compact
			links={{ ...links, review: () => props.ref.href }}
			class="max-w-md rounded-lg border line p-2"
		/>
	{:else if data}
		{#await card}
			{@render props.fallback()}
		{:then { default: Card }}
			<Card {...props} {data} />
		{:catch}
			{@render props.fallback()}
		{/await}
	{:else}
		{@render props.fallback()}
	{/if}
</div>
