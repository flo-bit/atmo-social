<script lang="ts">
	import { actorToDid, getRecordByUri } from '@svelte-atproto/oauth/helper';
	import { Icon, type LinkEmbedProps } from '@atmo-dev/kit';
	import { ArrowUpRight } from '@sketchyicons/svelte';
	import { languageFromFilename } from '#lib/code/highlight.js';
	import CodeBlock from '#lib/components/CodeBlock.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import type { TangledStringRef } from './index.js';

	let { url, ref, fallback }: LinkEmbedProps<TangledStringRef> = $props();

	type Value = { contents?: string; filename?: string; description?: string };
	// The snippet is stored inline in the record, so one read is all the card needs.
	let record = $derived(
		query(`embed:tangled:${ref.actor}/${ref.rkey}`, async () => {
			const did = await actorToDid(ref.actor);
			const found = await getRecordByUri(`at://${did}/sh.tangled.string/${ref.rkey}`);
			const value = found?.value as Value | undefined;
			if (typeof value?.contents !== 'string') throw new Error('Snippet not found');
			return value;
		})
	);
</script>

{#if record.data}
	{@const value = record.data}
	<div data-no-nav class="grid grid-cols-1 gap-1.5">
		<CodeBlock
			code={value.contents ?? ''}
			language={languageFromFilename(value.filename)}
			title={value.filename || 'snippet'}
			maxLines={14}
		/>
		<a
			href={url}
			target="_blank"
			rel="noopener noreferrer"
			class="flex items-center gap-1 text-xs hover-action muted"
		>
			<span class="min-w-0 truncate">{value.description || 'View on Tangled'}</span>
			<Icon img={ArrowUpRight} size={13} class="shrink-0" />
		</a>
	</div>
{:else if record.error}
	{@render fallback()}
{:else}
	<div class="h-40 animate-pulse rounded-ui border line recess motion-reduce:animate-none"></div>
{/if}
