<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import type { TilePointer } from '@atmo-dev/kit/tiles-data';
	import { Info } from '@sketchyicons/svelte';
	import { whenNear } from '#lib/util/near.js';
	import TileDetails from './TileDetails.svelte';
	import TileIcon from './TileIcon.svelte';
	import { openTile, TileView } from './library.svelte.js';

	// One installed mini-app, as an app on a phone: its icon with its name under it. Pressing
	// it opens the mini-app on its own page; the badge on its corner says what it is. Nothing is
	// asked about it before it is near the screen, and no picture before its author may be shown.
	let { pointer }: { pointer: TilePointer } = $props();

	let near = $state(false);
	const view = new TileView({ pointer: () => pointer, active: () => near });
	let details = $state(false);
	let name = $derived(view.info ? (view.info.short ?? view.info.name) : '');
	const cell =
		'flex w-22 max-w-full flex-col items-center gap-1.5 rounded-ui py-1 outline-offset-2';
	const label = 'w-full truncate text-center text-xs leading-snug';
</script>

<li
	class="relative flex justify-center"
	data-library-tile={pointer.uri}
	{@attach whenNear(() => (near = true))}
>
	{#if view.unavailable}
		<!-- Held back, gone or unreadable: it says why, and can be uninstalled from there. -->
		<button
			type="button"
			class="{cell} cursor-pointer focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300"
			aria-label="About this mini-app: unavailable"
			onclick={() => (details = true)}
		>
			<span class="opacity-50"><TileIcon /></span>
			<span class="{label} muted">Unavailable</span>
		</button>
	{:else if !view.info || !view.href}
		<div class={cell} aria-busy="true">
			<TileIcon />
			<span class={label}>&nbsp;</span>
		</div>
	{:else}
		<!-- Followed on release, so that the page it leads to knows it was opened here. -->
		<a
			href={view.href}
			data-slow-nav
			class="{cell} focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300"
			aria-label="Open {name}"
			onclick={(event) => {
				if (!event.metaKey && !event.ctrlKey && !event.shiftKey) openTile(pointer.uri);
			}}
		>
			<TileIcon src={view.icon} />
			<span class={label}>{name}</span>
		</a>
		<button
			type="button"
			class="absolute top-0 left-1/2 ml-5 grid size-6 cursor-pointer place-items-center rounded-full border line page muted hover:text-base-950 focus-visible:outline-2 focus-visible:outline-accent-700 dark:hover:text-base-50 dark:focus-visible:outline-accent-300"
			aria-label="About {name}"
			onclick={() => (details = true)}
		>
			<Icon img={Info} size={14} />
		</button>
	{/if}
	{#if details}
		<TileDetails bind:open={details} {pointer} {view} />
	{/if}
</li>
