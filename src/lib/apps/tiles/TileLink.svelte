<script module lang="ts">
	import type { Component } from 'svelte';
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import type { TileLinkEmbedRef } from '@atmo-dev/kit/tiles';
	import type { TileCard } from '@atmo-dev/kit/tiles-data';

	export type TileLinkProps = LinkEmbedProps<TileLinkEmbedRef, TileCard>;
	/** Kit's card for a mini-app link, put here by the embed's `load` before this is shown. */
	export const kit: { Card?: Component<TileLinkProps> } = {};
</script>

<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { chrome as bars, settings } from '#lib/state/ui.svelte.js';
	import { whenNear } from '#lib/util/near.js';
	import { isAppOn } from '../enabled.js';
	import { accountOf, standing } from './accounts.svelte.js';
	import { tileHost } from './host.js';
	import { tiles } from './index.js';
	import { headerHeight, installTop } from './place.js';
	import TileInstallButton from './TileInstallButton.svelte';

	// Kit's card (`tileLinkEmbed`) in the app's frame: the app's host for running mini-apps, the
	// page's own top bar, and on a full-size card the install button. Kit decides what is shown:
	// nothing of the mini-app before the verdict is known, the link as written when it is hidden,
	// when the card cannot be had or there is no such mini-app.
	let props: TileLinkProps = $props();
	const Card = kit.Card!;

	// Small in a chat, which asks for it, and where the app chose it (descriptions).
	let compact = $derived(!!(props.compact || props.ref.options.compact));
	// A line of an article asks for nothing before it is near the window: the author, then the
	// card. A small card is in view where it is used: a chat, a description.
	let near = $state(false);
	let seen = $derived(compact || near);

	// A full-size card shows the mini-app's own words beside its picture, and Kit covers only the
	// picture under a warning. Here the whole card is covered, and nothing of it asked for, until
	// Show; then it is the card, uncovered.
	let revealed = $state(false);
	// Another mini-app in the same place starts covered again.
	let revealedFor = $state<string>();
	$effect.pre(() => {
		const uri = props.ref.pointer.uri;
		if (revealedFor !== undefined && revealedFor !== uri) revealed = false;
		revealedFor = uri;
	});
	// Past the warning, the keyboard goes on to the card's Play button once it is there.
	let focusPlay = false;
	let warning = $derived.by(() => {
		if (compact || !seen || revealed) return undefined;
		const { verdict } = props.ref.options;
		return verdict?.(props.ref.pointer, undefined, { by: props.by })?.warning;
	});

	const small = new MediaQuery('(width < 40rem)', false);
	let header = $state(0);
	const measure = () => (header = headerHeight());
	let ref = $derived.by(() => {
		const { verdict } = props.ref.options;
		return {
			...props.ref,
			options: {
				...props.ref.options,
				verdict:
					revealed && verdict
						? (...args: Parameters<typeof verdict>) => ({ ...verdict(...args), warning: undefined })
						: verdict,
				host: tileHost,
				chrome: small.current ? 150 : 80,
				top: bars.topHidden ? 0 : header
			}
		};
	});

	// The install button, on a full-size card that is shown (Kit may show the link instead) and
	// whose author's mini-app may run; under the mini-app while it runs in place. Not with the
	// Mini-apps app switched off, when there is no library to find it in.
	let frame = $state<HTMLElement>();
	let shown = $state(false);
	let running = $state(false);
	let top = $state<number>();
	let author = $derived(seen && !compact ? standing(accountOf(props.ref.pointer.did)) : undefined);
	let installable = $derived(
		!!author && !author.hidden && shown && isAppOn(settings.appsOff, tiles)
	);
	$effect(() => {
		const node = frame;
		if (!node || compact || !seen) return;
		const look = () => {
			shown = !!node.querySelector('[data-tile]');
			running = !!node.querySelector('[data-tile] > dialog');
			top = installTop(node);
			const play = node.querySelector<HTMLElement>('[data-tile] button[aria-label^="Play"]');
			if (focusPlay && play) {
				focusPlay = false;
				play.focus({ preventScroll: true });
			}
		};
		const changes = new MutationObserver(look);
		changes.observe(node, { childList: true, subtree: true });
		const sizes = new ResizeObserver(look);
		sizes.observe(node);
		measure();
		look();
		return () => {
			changes.disconnect();
			sizes.disconnect();
		};
	});
</script>

<svelte:window onresize={measure} />

<!-- Links in the player act on release: its bar closes a mini-app over the page before leaving. -->
<div
	bind:this={frame}
	{@attach !compact && whenNear(() => (near = true))}
	data-tile-line={props.ref.pointer.uri}
	data-slow-nav
	class="relative"
	class:my-6={!compact && shown}
	class:installable={installable && !running}
>
	{#if warning}
		<div class="my-6 flex items-center gap-3 rounded-ui border line px-4 py-2.5 text-sm">
			<span class="min-w-0 flex-1 muted">{warning}</span>
			<button
				type="button"
				class="cursor-pointer font-medium action"
				onclick={() => {
					revealed = focusPlay = true;
				}}
			>
				Show
			</button>
		</div>
	{:else if seen}
		<Card {...props} {ref} />
	{:else}
		{@render props.fallback()}
	{/if}
	{#if installable}
		<div
			class={running ? 'mt-1 flex justify-end' : 'absolute right-2'}
			style:top={running || top === undefined ? undefined : `${top}px`}
			style:bottom={running || top !== undefined ? undefined : '0.25rem'}
		>
			<TileInstallButton pointer={props.ref.pointer} />
		</div>
	{/if}
</div>

<style>
	/* The card's line that names the author ends before the install button. */
	.installable :global([data-tile] > div > div:last-child > span.border-t) {
		padding-right: 2.25rem;
	}
</style>
