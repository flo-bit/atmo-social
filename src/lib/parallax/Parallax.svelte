<script lang="ts">
	import type { Component } from 'svelte';
	import { lightbox } from '#lib/state/ui.svelte.js';
	import { turnedOn } from './state.svelte.js';

	// A photo's 3D layer, put over it when its 3D button is on. The layer's code is loaded only
	// then, so posts carry nothing of it otherwise.
	let {
		key,
		src,
		alt,
		fit = 'cover',
		large = false
	}: {
		key: string | undefined;
		src: string;
		alt?: string;
		fit?: 'cover' | 'contain';
		large?: boolean;
	} = $props();

	let on = $derived(!!key && turnedOn.has(key));
	let Layer = $state<Component<Record<string, unknown>>>();
	$effect(() => {
		if (on && !Layer)
			import('./ParallaxLayer.svelte').then((module) => (Layer = module.default as never));
	});
</script>

{#if on && Layer && key}
	<Layer {key} {src} {alt} {fit} {large} paused={!large && lightbox.open} />
{/if}
