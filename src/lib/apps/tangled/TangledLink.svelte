<script module lang="ts">
	import type { Component } from 'svelte';
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import type { TangledLinkEmbedRef } from '@atmo-dev/kit/tangled';

	export type TangledLinkProps = LinkEmbedProps<TangledLinkEmbedRef>;
	/**
	 * Kit's card for each embed, by its id, with what it is called ("Load commit"), put here by
	 * the embed's `load` before this is shown.
	 */
	export const cards: Record<string, { Card: Component<TangledLinkProps>; label: string }> = {};
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import { Button } from '@atmo-dev/kit';
	import { readTangledLink, TangledHostError } from '@atmo-dev/kit/tangled-data';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { whenNear } from '#lib/util/near.js';
	import { authorOf } from '../blog/author.js';
	import { tangledAuthor, tangledFetch } from './reader.js';
	import { getExternal } from '../external.js';
	import {
		accountsIn,
		linkedAccount,
		mayName,
		sourceOwnerOf,
		tangledForm,
		withoutPictures,
		withoutSourceName
	} from './moderation.js';

	// Kit's card for a Tangled link in the app's frame: the link as written until the accounts
	// it shows are known, and for good when one of them is hidden, blocked, muted, warned about
	// or cannot be looked up; without pictures when the sharing post's media is covered.
	let props: TangledLinkProps = $props();
	const external = getExternal();

	// Nothing is asked of anyone until the card comes near the screen.
	let near = $state(false);
	let kind = $derived(cards[`tangled-${props.ref.link.kind}`]);

	// The account the link names (the repository's owner, the snippet's author) is looked up
	// first: Tangled, the knot and the account's server are asked nothing for one not shown.
	let lookup = $derived(
		near && session.moderationContext ? tangledAuthor(linkedAccount(props.ref.link)) : undefined
	);
	let gate = $derived(
		lookup ? tangledForm([{ author: authorOf(lookup) }], session.moderation, false) : 'pending'
	);

	// A commit by a short hash needs its repository's knot, a snippet its author's server. Kit
	// reads only those Tangled and Bluesky run; another waits for a click on Load, as whoever
	// runs it sees who reads. Behind the app's own load button, that click was given already.
	let allowed = $state<string>();
	let any = $derived(!!props.clickToLoad || allowed === props.url);
	let read = $derived.by(() => {
		if ((gate !== 'card' && gate !== 'plain') || !lookup?.data) return undefined;
		const { link, options } = props.ref;
		// Bind the read to the approved DID instead of resolving a handle twice.
		const did = lookup.data.did;
		const target = link.kind === 'snippet' ? { ...link, actor: did } : { ...link, owner: did };
		const hosts = any ? 'any' : options.hosts;
		const fetch = tangledFetch(options.fetch);
		return query(null, () =>
			readTangledLink(target, {
				fetch,
				timeout: options.timeout,
				hosts
			}).catch((error) => {
				if (error instanceof TangledHostError) return { elsewhere: error.origin };
				throw error;
			})
		);
	});
	let answer = $derived(read?.data);
	let elsewhere = $derived(!!answer && 'elsewhere' in answer);
	let found = $derived(
		answer && !('elsewhere' in answer) ? answer : answer === null ? null : undefined
	);

	// Then everyone else the card shows: an issue's or a commit's author, the owner by DID.
	let named = $derived(lookup?.data?.did);
	let others = $derived(found ? accountsIn(found).filter((did) => did !== named) : []);
	let lookups = $derived(others.map(tangledAuthor));
	// A fork names the account it came from: that name is left out, not the card, when the
	// account may not be shown.
	let source = $derived(found ? sourceOwnerOf(found) : undefined);
	let sourceLookup = $derived(
		session.moderationContext && source ? tangledAuthor(source) : undefined
	);
	let nameSource = $derived(
		sourceLookup && source
			? mayName({ author: authorOf(sourceLookup), did: source }, session.moderation)
			: true
	);
	let form = $derived(
		nameSource === undefined
			? 'pending'
			: lookup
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
	let shown = $derived.by(() => {
		if (!found || (form !== 'card' && form !== 'plain')) return undefined;
		const kept = nameSource ? found : withoutSourceName(found);
		return form === 'plain' ? withoutPictures(kept) : kept;
	});
	// For tests: how it shows now.
	let showing = $derived(
		shown
			? form
			: form === 'link' || read?.error || found === null
				? 'link'
				: elsewhere
					? 'load'
					: 'pending'
	);

	let box = $state<HTMLElement>();
	async function load() {
		allowed = props.url;
		// The button goes; the card that takes its place keeps the focus.
		await tick();
		box?.focus();
	}
</script>

<div
	bind:this={box}
	tabindex="-1"
	class="min-w-0 outline-none"
	{@attach whenNear(() => (near = true))}
	data-tangled-embed={showing}
>
	{#if shown && kind}
		<kind.Card {...props} data={shown} />
	{:else}
		{@render props.fallback()}
		{#if elsewhere && !any && kind}
			<Button variant="secondary" size="sm" onclick={load}>Load {kind.label}</Button>
		{/if}
	{/if}
</div>
