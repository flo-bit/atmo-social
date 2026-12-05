<script lang="ts">
	import { settings } from '#lib/state/ui.svelte.js';
	import { isAutomatic, parallax, phase as phaseOf, toggle } from './state.svelte.js';

	// The 3D switch on a photo. Shown only when 3D photos are on in Settings and the browser
	// has WebGPU. In posts it shows on hover or focus with a mouse, always on touch screens.
	let { key, large = false }: { key: string | undefined; large?: boolean } = $props();

	let phase = $derived(key ? phaseOf(key) : undefined);
	// As the photo is now. In Automatic, pressing a photo in 3D turns it off for the session,
	// and pressing a flat one asks for it (`toggle`).
	let pressed = $derived(!!phase);
	let label = $derived(pressed ? 'Show flat' : 'Show in 3D');
	let automatic = $derived(isAutomatic());
	let shown = $derived(
		settings.parallax !== 'off' && parallax.works && !(automatic && parallax.stopped)
	);
</script>

{#if key && shown}
	<button
		type="button"
		aria-label={label}
		aria-pressed={pressed}
		title={label}
		onclick={(event) => {
			event.stopPropagation();
			toggle(key);
		}}
		class={large
			? 'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ' +
				(pressed ? 'bg-white/25 hover:bg-white/35' : 'bg-black/60 hover:bg-black/80')
			: 'absolute right-1.5 bottom-1.5 z-10 inline-flex cursor-pointer items-center gap-1 rounded px-1 py-px text-[10px] font-semibold tracking-wide text-white transition-opacity after:absolute after:-inset-2 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white pointer-coarse:opacity-100 ' +
				(phase
					? 'bg-accent-600/90 opacity-100'
					: 'bg-black/65 opacity-0 group-hover/photo:opacity-100')}
	>
		{#if phase === 'loading'}
			<span
				class="size-2.5 animate-spin rounded-full border-[1.5px] border-white/30 border-t-white motion-reduce:animate-none"
				aria-hidden="true"
			></span>
		{/if}
		3D
	</button>
{/if}
