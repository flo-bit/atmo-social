<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setLinkEmbeds, type LinkEmbedOptions } from '@atmo-dev/kit';

	// Other link embed options for what is inside, as the layout sets them for the rest.
	let { options, children }: { options: LinkEmbedOptions; children: Snippet } = $props();
	setLinkEmbeds(() => options);
</script>

{@render children()}
