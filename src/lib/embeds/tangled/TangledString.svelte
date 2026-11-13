<script lang="ts">
	import { actorToDid, getRecordByUri } from '@svelte-atproto/oauth/helper';
	import { Icon } from '@atmo-dev/kit';
	import { ArrowUpRight } from '@sketchyicons/svelte';
	import { languageFromFilename } from '#lib/code/highlight.js';
	import CodeBlock from '#lib/components/CodeBlock.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import type { EmbedProps } from '../types.js';
	import type { TangledStringRef } from './index.js';

	let { ref, external, onfail }: EmbedProps<TangledStringRef> = $props();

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
	$effect(() => {
		if (record.error && !record.data) onfail();
	});
</script>

{#if record.data}
	{@const value = record.data}
	<div data-no-nav class="grid gap-1.5">
		<CodeBlock
			code={value.contents ?? ''}
			language={languageFromFilename(value.filename)}
			title={value.filename || 'snippet'}
			maxLines={14}
		/>
		<a
			href={external.uri}
			target="_blank"
			rel="noopener noreferrer"
			class="flex items-center gap-1 text-xs muted hover:underline"
		>
			<span class="min-w-0 truncate">{value.description || 'View on Tangled'}</span>
			<Icon img={ArrowUpRight} size={13} class="shrink-0" />
		</a>
	</div>
{:else if !record.error}
	<div class="h-40 animate-pulse rounded-ui border line recess motion-reduce:animate-none"></div>
{/if}
