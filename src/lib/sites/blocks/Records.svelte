<script lang="ts">
	import { field, type AnyRecord } from '../sources.js';
	import { ago } from '#lib/util/format.js';
	import { safeHttpUrl } from '@atmo-dev/kit/urls';

	let {
		records,
		fields
	}: {
		records: AnyRecord[];
		fields: { title: string; text?: string; url?: string; date?: string };
	} = $props();
</script>

<ul class="grid gap-2 sm:grid-cols-2">
	{#each records as record (record.uri)}
		{@const url = safeHttpUrl(field(record, fields.url) ?? '')}
		{@const date = field(record, fields.date)}
		<li class="rounded-ui border line px-4 py-3">
			<svelte:element this={url ? 'a' : 'div'} href={url || undefined} class="block">
				<span class="block font-medium {url ? 'hover:underline' : ''}">
					{field(record, fields.title) ?? 'Untitled'}
				</span>
				{#if field(record, fields.text)}
					<span class="mt-0.5 line-clamp-3 block text-sm muted">{field(record, fields.text)}</span>
				{/if}
				{#if date && !Number.isNaN(Date.parse(date))}
					<span class="mt-1 block text-xs muted">{ago(date)}</span>
				{/if}
			</svelte:element>
		</li>
	{/each}
</ul>
