<script module lang="ts">
	import type { Component } from 'svelte';
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import type { TangledLinkEmbedRef } from '@atmo-dev/kit/tangled';

	export type TangledLinkProps = LinkEmbedProps<TangledLinkEmbedRef>;
	/** Kit's card for each embed, by its id, put here by the embed's `load` before this is shown. */
	export const cards: Record<string, Component<TangledLinkProps>> = {};
</script>

<script lang="ts">
	import { readTangledLink } from '@atmo-dev/kit/tangled-data';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { whenNear } from '#lib/util/near.js';
	import { authorOf, authorQuery } from '../blog/author.js';
	import { getExternal } from '../external.js';
	import { accountsIn, linkedAccount, tangledForm, withoutPictures } from './moderation.js';

	// Kit's card for a Tangled link in the app's frame: the link as written until the accounts
	// it shows are known, and for good when one of them is hidden, blocked, muted or cannot be
	// looked up; without pictures when their media or the sharing post's is covered.
	let props: TangledLinkProps = $props();
	const external = getExternal();

	// Nothing is asked of anyone until the card comes near the screen.
	let near = $state(false);
	let Card = $derived(cards[`tangled-${props.ref.link.kind}`]);

	// The account the link names (the repository's owner, the snippet's author) is looked up
	// first: Tangled, the knot and the account's server are asked nothing for one not shown.
	let lookup = $derived(near ? query(...authorQuery(linkedAccount(props.ref.link))) : undefined);
	let gate = $derived(
		lookup ? tangledForm([{ author: authorOf(lookup) }], session.moderation, false) : 'pending'
	);
	let read = $derived(
		gate === 'card' || gate === 'plain'
			? query(`tangled:${props.url}`, () => readTangledLink(props.ref.link))
			: undefined
	);
	let data = $derived(read?.data);
	// Then everyone else the card shows: an issue's or a commit's author, the owner by DID.
	let named = $derived(lookup?.data?.did);
	let others = $derived(data ? accountsIn(data).filter((did) => did !== named) : []);
	let lookups = $derived(others.map((did) => query(...authorQuery(did))));
	let form = $derived(
		lookup
			? tangledForm(
					[
						{ author: authorOf(lookup) },
						...lookups.map((other, index) => ({ author: authorOf(other), did: others[index] }))
					],
					session.moderation,
					!!external?.().covered
				)
			: 'pending'
	);
	let shown = $derived(
		data && (form === 'card' ? data : form === 'plain' ? withoutPictures(data) : undefined)
	);
	// For tests: how it shows now.
	let showing = $derived(
		shown ? form : form === 'link' || read?.error || data === null ? 'link' : 'pending'
	);
</script>

<div {@attach whenNear(() => (near = true))} data-tangled-embed={showing}>
	{#if shown && Card}
		<Card {...props} data={shown} />
	{:else}
		{@render props.fallback()}
	{/if}
</div>
