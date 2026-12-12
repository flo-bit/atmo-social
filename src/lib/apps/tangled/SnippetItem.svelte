<script lang="ts">
	import { Button, Icon } from '@atmo-dev/kit';
	import { TangledCode } from '@atmo-dev/kit/tangled';
	import { getSnippet } from '@atmo-dev/kit/tangled-data';
	import { ArrowUpRight } from '@sketchyicons/svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { ago, fullDate } from '#lib/util/format.js';
	import { whenNear } from '#lib/util/near.js';
	import type { ListedSnippet } from './api.js';
	import { tangledFetch } from './reader.js';

	// One snippet in an account's list: its code, as a link to it shows, read when it comes near
	// the screen, and a line that opens it on Tangled.
	let { item, did }: { item: ListedSnippet; did: string } = $props();

	let near = $state(false);
	// The text is on the account's own server, which the profile has asked already (for the
	// apps it has records in): reading it there tells that server nothing new.
	let snippet = $derived.by(() => {
		if (!near) return undefined;
		const fetch = tangledFetch();
		return query(null, () => getSnippet(did, item.rkey, { hosts: 'any', timeout: 10_000, fetch }));
	});
	// A long snippet is cut short (Kit keeps 400 lines and 64 KB): say which lines show.
	let cut = $derived.by(() => {
		const data = snippet?.data;
		if (!data?.truncated) return '';
		return `lines 1–${data.text.split('\n').length} of ${data.lines}`;
	});
	let loading = $derived(!snippet || (snippet.data === undefined && !snippet.error));
</script>

<li
	{@attach whenNear(() => (near = true))}
	class="grid min-w-0 grid-cols-1 gap-1.5"
	aria-busy={loading}
>
	{#if snippet?.data}
		<TangledCode code={snippet.data.text} path={snippet.data.name} maxLines={12} />
	{:else if snippet?.error || snippet?.data === null}
		<div class="flex items-center gap-3 rounded-ui border line recess px-3 py-2 text-sm">
			<p class="min-w-0 flex-1 truncate">
				<span class="font-medium">{item.name}</span>
				<span class="muted">· {snippet.error ? 'Could not load' : 'Not available'}</span>
			</p>
			{#if snippet.error}
				<Button variant="secondary" size="sm" onclick={() => snippet?.reload()}>Try again</Button>
			{/if}
		</div>
	{:else}
		<div class="h-24 animate-pulse rounded-ui border line recess motion-reduce:animate-none"></div>
	{/if}
	<a
		href={item.url}
		target="_blank"
		rel="noopener noreferrer"
		class="flex w-fit max-w-full items-center gap-1 text-xs hover-action muted"
	>
		<span class="min-w-0 truncate">{item.description || 'View on Tangled'}</span>
		{#if cut}<span aria-hidden="true">·</span><span class="shrink-0">{cut}</span>{/if}
		{#if item.createdAt}
			<span aria-hidden="true">·</span>
			<time datetime={item.createdAt} title={fullDate(item.createdAt)} class="shrink-0">
				{ago(item.createdAt)}
			</time>
		{/if}
		<Icon img={ArrowUpRight} size={13} class="shrink-0" />
	</a>
</li>
