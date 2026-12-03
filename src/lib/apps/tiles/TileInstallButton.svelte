<script lang="ts">
	import { untrack } from 'svelte';
	import { Icon } from '@atmo-dev/kit';
	import type { TilePointer } from '@atmo-dev/kit/tiles-data';
	import { CircleCheck, Download } from '@sketchyicons/svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { installs } from './library.svelte.js';

	// Installs a mini-app, or uninstalls it: one button wherever a mini-app shows, all of them
	// reading the same list. It is the mini-app that is installed, not what carries it.
	let {
		pointer,
		size = 17,
		class: className = ''
	}: {
		/** Which mini-app: `parseTilePointer()` of what was found. */
		pointer: TilePointer;
		/** The icon's size in pixels. */
		size?: number;
		class?: string;
	} = $props();

	// The list is read when the first of these is shown to a signed-in reader, once.
	$effect(() => {
		if (session.did) untrack(() => void installs.load());
	});
	let installed = $derived(!!session.did && !!installs.installed(pointer.uri));

	function toggle(event: MouseEvent) {
		// The second press of a double click is not a change of mind.
		if (event.detail > 1) return;
		// Signed out, the press asks for sign-in and does nothing else.
		if (!session.require()) return;
		void (installed ? installs.uninstall(pointer.uri) : installs.install(pointer));
	}
</script>

<button
	type="button"
	data-tile-install={installed ? 'installed' : 'install'}
	aria-label={installed ? 'Uninstall mini-app' : 'Install mini-app'}
	title={installed ? 'Installed' : 'Install'}
	aria-pressed={installed}
	onclick={toggle}
	class="inline-grid size-8 shrink-0 cursor-pointer place-items-center rounded-full transition-transform duration-75 hover:text-base-950 focus-visible:outline-2 focus-visible:outline-accent-700 active:scale-90 motion-reduce:transition-none dark:hover:text-base-50 dark:focus-visible:outline-accent-300 {installed
		? 'action'
		: 'muted'} {className}"
>
	<Icon img={installed ? CircleCheck : Download} {size} />
</button>
