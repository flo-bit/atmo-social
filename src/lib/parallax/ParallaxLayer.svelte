<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { toast } from '#lib/state/toast.svelte.js';
	import { failed as fail, isAutomatic, parallax, ready } from './state.svelte.js';
	import { readableUrl } from './source.js';
	import { load, NoGpu } from './load.js';

	// The photo in 3D, laid exactly over the flat one it belongs to, which stays underneath: no
	// change in size, and the flat photo shows until the first 3D frame fades in.
	let {
		key,
		src,
		alt = '',
		fit = 'cover',
		large = false,
		paused = false
	}: {
		key: string;
		/** The photo as shown; read through this origin (`source.ts`). */
		src: string;
		alt?: string;
		fit?: 'cover' | 'contain';
		/** In the photo viewer: more depth, and the phone's tilt. */
		large?: boolean;
		/** Covered by something (the viewer over a post): follows nothing. */
		paused?: boolean;
	} = $props();

	const still = new MediaQuery('(prefers-reduced-motion: reduce)', false);
	let loaded = $state(false);

	$effect(() => {
		let gone = false;
		load()
			.then(() => {
				if (!gone) loaded = true;
			})
			.catch((error) => {
				if (gone) return;
				const automatic = isAutomatic();
				fail(key, true);
				if (error instanceof NoGpu) {
					parallax.works = false;
					// Nobody asked for this photo in Automatic: no note, the buttons just go.
					if (!automatic) toast('This device can’t show photos in 3D.');
				} else if (!automatic) toast('3D could not be loaded. Try again later.');
			});
		return () => (gone = true);
	});

	function failed(event: Event) {
		const { state } = (event as CustomEvent<{ state: 'unsupported' | 'error' }>).detail;
		const automatic = isAutomatic();
		// The GPU was there (`load.ts`); `unsupported` here is the model failing to load.
		fail(key, state === 'unsupported');
		if (!automatic)
			toast(
				state === 'unsupported'
					? '3D could not be loaded. Try again later.'
					: 'This photo can’t be shown in 3D.'
			);
	}

	// Pointer on a computer, tilt on a phone where it is allowed; with reduced motion only the
	// pointer, and less of it. A phone's scrolling moves photos in posts until tilt arrives.
	let trigger = $derived(
		paused ? 'manual' : still.current ? 'hover' : large ? 'hover gyro' : 'auto'
	);
	let strength = $derived((large ? 0.05 : 0.035) * (still.current ? 0.5 : 1));
</script>

{#if loaded}
	<img-auto-parallax
		src={readableUrl(src)}
		{alt}
		aria-hidden="true"
		{trigger}
		{strength}
		smoothing={still.current ? 400 : 150}
		cache-depth-map="session"
		class="pointer-events-auto absolute inset-0 block size-full {fit === 'contain'
			? 'object-contain'
			: 'object-cover'}"
		onparallax-ready={() => ready(key)}
		onparallax-error={failed}
	></img-auto-parallax>
{/if}
