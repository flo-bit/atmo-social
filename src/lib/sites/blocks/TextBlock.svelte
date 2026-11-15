<script lang="ts">
	import { RichText } from '@atmo-dev/kit';
	import { parseMarkdown } from '@atmo-dev/kit/richtext';

	let { markdown }: { markdown: string } = $props();
	let content = $derived(parseMarkdown(markdown));
</script>

<RichText {content} headingOffset={1} class="max-w-2xl text-[15px] leading-relaxed" />
