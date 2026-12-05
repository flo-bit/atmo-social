<script lang="ts">
	import type { Component } from 'svelte';
	import { lightbox } from '#lib/state/ui.svelte.js';
	import { isAutomatic, phase, watch } from './state.svelte.js';

	// A photo's 3D layer, put over it when it is in 3D: by its button, or in Automatic by itself
	// while it is in view (`state.svelte.ts`). The layer's code is loaded only then, so posts
	// carry nothing of it otherwise.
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

	let anchor = $state<HTMLElement>();
	// In Automatic the photo is followed while it is on the page; the viewer's photo comes first.
	$effect(() => {
		const node = anchor?.parentElement;
		if (!key || !node || !isAutomatic()) return;
		return watch(key, node, large);
	});

	let on = $derived(!!key && !!phase(key));
	let Layer = $state<Component<Record<string, unknown>>>();
	$effect(() => {
		if (on && !Layer)
			import('./ParallaxLayer.svelte').then((module) => (Layer = module.default as never));
	});
</script>

<span bind:this={anchor} hidden></span>
{#if on && Layer && key}
	<Layer {key} {src} {alt} {fit} {large} paused={!large && lightbox.open} />
{/if}
