<script lang="ts">
	import { Icon, IconButton, Popover } from '@atmo-dev/kit';
	import { Smile } from '@sketchyicons/svelte';

	let { onselect, disabled = false }: { onselect: (emoji: string) => void; disabled?: boolean } =
		$props();

	let open = $state(false);
	let ready = $state(false);
	// The picker and its emoji data are only fetched when first opened.
	$effect(() => {
		if (open && !ready) void import('emoji-picker-element').then(() => (ready = true));
	});

	function attach(node: HTMLElement) {
		const pick = (event: Event) => {
			const detail = (event as CustomEvent<{ unicode?: string }>).detail;
			if (detail.unicode) onselect(detail.unicode);
		};
		node.addEventListener('emoji-click', pick);
		return () => node.removeEventListener('emoji-click', pick);
	}
</script>

<Popover bind:open class="overflow-hidden p-0" align="start">
	{#snippet trigger({ props })}
		<IconButton {...props} label="Emoji" {disabled}><Icon img={Smile} /></IconButton>
	{/snippet}
	{#if ready}
		<emoji-picker {@attach attach} class="emoji"></emoji-picker>
	{:else}
		<div class="grid h-80 w-80 place-items-center text-sm muted">Loading…</div>
	{/if}
</Popover>

<style>
	.emoji {
		--background: transparent;
		--border-size: 0;
		--border-color: transparent;
		--indicator-color: var(--accent-500);
		--input-border-color: light-dark(var(--base-300), var(--base-800));
		--input-font-color: light-dark(var(--base-950), var(--base-50));
		--input-placeholder-color: light-dark(var(--base-600), var(--base-400));
		--outline-color: var(--accent-500);
		--button-hover-background: light-dark(var(--base-200), var(--base-800));
		--button-active-background: light-dark(var(--base-300), var(--base-700));
		--num-columns: 8;
		--emoji-size: 1.35rem;
		width: 21rem;
		height: 22rem;
		max-width: calc(100vw - 2rem);
	}
</style>
