<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { TilePlayer, type TilePointer, type TilePresentation } from '@atmo-dev/kit/tiles';
	import { get } from '#lib/api.js';
	import { session } from '#lib/state/session.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import { chrome as bars } from '#lib/state/ui.svelte.js';
	import { profileHref } from '#lib/util/uri.js';
	import type { External } from '../external.js';
	import { tileHost } from './host.js';
	import { tilePicture, tileVerdict } from './index.js';

	let {
		pointer,
		external,
		warning,
		noOverride = false,
		presentation
	}: {
		pointer: TilePointer;
		external: External;
		/** The post's own media warning. */
		warning?: string;
		noOverride?: boolean;
		/** Where it opens; in place unless given. */
		presentation?: TilePresentation;
	} = $props();

	// The author is looked up by the DID in the pointer, which is also the only account the
	// tile is loaded from: the name shown and the moderation applied are that account's.
	let author = $derived(
		query(`tile-author:${session.did ?? ''}:${pointer.did}`, () =>
			get('app.bsky.actor.getProfile', { actor: pointer.did })
		)
	);
	// A block or mute made in this session counts at once, before the profile is read again.
	let profile = $derived.by(() => {
		const data = author.data;
		if (!data) return undefined;
		const now = profileState(data);
		return {
			...data,
			viewer: { ...data.viewer, blocking: now.blocking ?? undefined, muted: now.muted }
		};
	});
	let verdict = $derived(tileVerdict(profile, session.moderation, { warning, noOverride }));
	const small = new MediaQuery('(width < 40rem)', false);
	// The bar of a running mini-app stops under the page's own top bar, while that is shown.
	let header = $state(0);
	function measure() {
		const shown = [
			...document.querySelectorAll<HTMLElement>('[data-page-header], [data-top-bar]')
		].find((node) => node.getClientRects().length > 0);
		header = shown?.offsetHeight ?? 0;
	}
</script>

<!-- Measured again when the window changes, e.g. a phone turned on its side. -->
<svelte:window onresize={measure} />

<!-- Links in the player act on release: its bar closes a mini-app over the page before leaving. -->
<div data-slow-nav>
	<TilePlayer
		{pointer}
		{presentation}
		title={external.title}
		description={external.description}
		image={tilePicture(verdict, external.thumb)}
		author={author.data && {
			did: author.data.did,
			handle: author.data.handle,
			href: profileHref(author.data)
		}}
		playable={verdict.playable}
		reason={verdict.reason ?? (author.error ? 'The author’s account is unavailable.' : undefined)}
		warning={verdict.warning}
		chrome={small.current ? 150 : 80}
		top={bars.topHidden ? 0 : header}
		onplay={measure}
		host={tileHost}
	/>
</div>
