<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { Play } from '@sketchyicons/svelte';

	/** A stopped player: its picture and a round play button, as on the cards in posts. */
	let { poster, label, onplay }: { poster?: string; label: string; onplay: () => void } = $props();
</script>

<button
	type="button"
	class="group/play relative grid size-full cursor-pointer place-items-center"
	aria-label={label}
	onclick={onplay}
>
	{#if poster}<img src={poster} alt="" class="absolute inset-0 size-full object-cover" />{/if}
	<span
		class="relative grid size-12 place-items-center rounded-full bg-black/60 text-white transition group-hover/play:bg-black/75"
	>
		<Icon img={Play} size={22} />
	</span>
</button>
