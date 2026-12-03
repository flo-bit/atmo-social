<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import type { TileCard, TilePointer } from '@atmo-dev/kit/tiles-data';
	import { get } from '#lib/api.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import TileEmbed from './TileEmbed.svelte';
	import { tileVerdict } from './index.js';
	import { tileCard } from './line.js';

	// A mini-app named by a line of an article. In this order, and nothing before the line is
	// near the screen: the author as the app view answers for this reader, and only if their
	// mini-app may be shown, the card from the author's own server. A blocked, muted, hidden or
	// labelled author's server is never asked, nor one whose account could not be looked up.
	let { ref: pointer, fallback }: LinkEmbedProps<TilePointer> = $props();

	let seen = $state(false);
	function inView(node: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				seen = true;
				observer.disconnect();
			},
			{ rootMargin: '200px 0px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}

	// The same lookup, under the same key, as a mini-app card in a post makes.
	let lookup = $derived(
		seen
			? query(`tile-author:${session.did ?? ''}:${pointer.did}`, () =>
					get('app.bsky.actor.getProfile', { actor: pointer.did })
				)
			: undefined
	);
	// Under a warning the card is the author's name and the warning: their words and picture
	// are not fetched to sit beside it.
	let allowed = $derived.by(() => {
		const data = lookup?.data;
		if (!data) return false;
		const now = profileState(data);
		const viewer = { ...data.viewer, blocking: now.blocking ?? undefined, muted: now.muted };
		const verdict = tileVerdict({ ...data, viewer }, session.moderation);
		return verdict.playable && !verdict.warning;
	});

	let found = $state.raw<{ uri: string; card: TileCard | null }>();
	let card = $derived(found?.uri === pointer.uri ? found.card : undefined);
	$effect(() => {
		if (!allowed) return;
		const { uri } = pointer;
		let alive = true;
		tileCard(pointer).then(
			(card) => alive && (found = { uri, card }),
			// Unreadable just now: the line stays as written.
			() => alive && (found = { uri, card: null })
		);
		return () => (alive = false);
	});
	let settled = $derived(!!lookup && (!!lookup.data || !!lookup.error));
</script>

<div {@attach inView} data-tile-line={pointer.uri}>
	{#if !settled || (allowed && !card)}
		<!-- Not known yet, or no such mini-app: the line as it was written. -->
		{@render fallback()}
	{:else}
		<!-- Held back, the card names the author and the reason, and nothing of theirs. -->
		<div class="not-prose my-6">
			<TileEmbed
				{pointer}
				external={{
					uri: pointer.uri,
					title: card?.title,
					description: card?.description,
					thumb: card?.image
				}}
				looked={{ data: lookup?.data, error: lookup?.error }}
			/>
		</div>
	{/if}
</div>
