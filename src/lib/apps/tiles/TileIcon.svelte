<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { Blocks } from '@sketchyicons/svelte';

	// A mini-app's icon, as an app icon: a rounded square. Without a picture (none declared,
	// not known yet, or held back by moderation) a plain square with the mini-app mark.
	let { src, size = 64 }: { src?: string; size?: number } = $props();
	let failed = $state<string>();
</script>

<span
	class="grid shrink-0 place-items-center overflow-hidden border line recess"
	style:width="{size}px"
	style:height="{size}px"
	style:border-radius="{Math.round(size * 0.22)}px"
>
	{#if src && failed !== src}
		<img
			{src}
			alt=""
			width={size}
			height={size}
			decoding="async"
			class="size-full object-cover"
			onerror={() => (failed = src)}
		/>
	{:else}
		<Icon img={Blocks} size={Math.round(size * 0.4)} class="muted" />
	{/if}
</span>
