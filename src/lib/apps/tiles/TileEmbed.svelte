<script lang="ts">
	import type { AppBskyActorDefs } from '@atcute/bluesky';
	import { MediaQuery } from 'svelte/reactivity';
	import { TilePlayer, type TilePointer, type TilePresentation } from '@atmo-dev/kit/tiles';
	import { get } from '#lib/api.js';
	import { session } from '#lib/state/session.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import { chrome as bars, settings } from '#lib/state/ui.svelte.js';
	import { profileHref } from '#lib/util/uri.js';
	import { isAppOn } from '../enabled.js';
	import type { External } from '../external.js';
	import { tileHost } from './host.js';
	import TileInstallButton from './TileInstallButton.svelte';
	import { tilePicture, tiles, tileVerdict } from './index.js';

	let {
		pointer,
		external,
		warning,
		install = true,
		noOverride = false,
		presentation,
		known,
		looked
	}: {
		pointer: TilePointer;
		external: External;
		/** The post's own media warning. */
		warning?: string;
		/** Whether the card has the install button; not where the page has one of its own. */
		install?: boolean;
		noOverride?: boolean;
		/** Where it opens; in place unless given. */
		presentation?: TilePresentation;
		/**
		 * The author's profile where the page already has it (their own profile page), read as
		 * the viewer. Ignored unless it is the account in the pointer. With it the author is not
		 * looked up again, and the card is never shown before its moderation is known.
		 */
		known?: AppBskyActorDefs.ProfileViewDetailed;
		/**
		 * The author's lookup where the caller has made it itself (a line of an article, which
		 * waits for it before asking for the card). Not made again here.
		 */
		looked?: { data?: AppBskyActorDefs.ProfileViewDetailed; error?: string | null };
	} = $props();

	// The author is looked up by the DID in the pointer, which is also the only account the
	// tile is loaded from: the name shown and the moderation applied are that account's.
	let given = $derived(known?.did === pointer.did ? known : undefined);
	let lookup = $derived(
		given || looked
			? undefined
			: query(`tile-author:${session.did ?? ''}:${pointer.did}`, () =>
					get('app.bsky.actor.getProfile', { actor: pointer.did })
				)
	);
	let author = $derived(
		given
			? { data: given, error: undefined }
			: looked
				? { data: looked.data?.did === pointer.did ? looked.data : undefined, error: looked.error }
				: { data: lookup?.data, error: lookup?.error }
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
	// While the author is being looked up no picture is asked for, but one is likely to come:
	// its room is kept, so that the card does not grow and push the page down when it does.
	// When the answer is that there is no picture (the lookup failed, the author's pictures
	// are covered) the card takes its smaller size. Under a post warning Kit shows a bar in
	// place of the picture, before and after, so there is nothing to hold.
	let holding = $derived(!!external.thumb && !author.data && !author.error && !warning);
	// Kit's player has no place for a button of the app's. Until it has, the install button sits
	// on the card's last line, and under a mini-app running in place. One over the page covers
	// it: the button is back when that is closed. Not offered for a mini-app that may not run,
	// nor with the Mini-apps app switched off, when there is no library to find it in.
	let installable = $derived(install && verdict.playable && isAppOn(settings.appsOff, tiles));
	let running = $state(false);
	// The button sits on the line that names the author, wherever that is in the card: Kit
	// may add a line under it (why the mini-app could not start). At the card's foot if the line
	// cannot be found. Centred on the line's text, which ends the line: 7px above its bottom.
	let frame = $state<HTMLElement>();
	let top = $state<number>();
	$effect(() => {
		const node = frame;
		if (!node || !installable || running) return;
		const place = () => {
			const credit = node.querySelector<HTMLElement>('[data-tile] span.border-t');
			top = credit
				? credit.getBoundingClientRect().bottom - node.getBoundingClientRect().top - 7 - 16
				: undefined;
		};
		const observer = new ResizeObserver(place);
		observer.observe(node);
		place();
		return () => observer.disconnect();
	});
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
<div
	bind:this={frame}
	data-slow-nav
	class="relative"
	class:holding
	class:installable={installable && !running}
	data-tile-holding={holding || undefined}
>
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
		onplay={() => {
			measure();
			running = true;
		}}
		onstop={() => (running = false)}
		host={tileHost}
	/>
	{#if installable}
		<div
			class={running ? 'mt-1 flex justify-end' : 'absolute right-2'}
			style:top={running || top === undefined ? undefined : `${top}px`}
			style:bottom={running || top !== undefined ? undefined : '0.25rem'}
		>
			<TileInstallButton {pointer} />
		</div>
	{/if}
</div>

<style>
	/* The size of Kit's picture box, on its box without a picture. */
	.holding :global([data-tile] button[aria-label^='Play mini-app']) {
		height: auto;
		aspect-ratio: 1.91 / 1;
	}
	/* The card's line that names the author ends before the install button; a line Kit adds
	   under it (why a mini-app cannot run) is below the button. */
	.installable :global([data-tile] > div > div:last-child > span.border-t) {
		padding-right: 2.25rem;
	}
</style>
