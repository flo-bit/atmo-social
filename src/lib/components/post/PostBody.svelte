<script lang="ts">
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { causeLabel, postUi, type DisplayRestrictions } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { ThreadNumber } from '#lib/prefetch.js';
	import Text from '../Text.svelte';
	import Embed from './Embed.svelte';

	// A post's text and embed, behind its content warning when it has one.
	let {
		post,
		ui,
		thread,
		bleed = '0px 0px'
	}: {
		post: AppBskyFeedDefs.PostView;
		ui: DisplayRestrictions;
		/** Position in the author's own thread. */
		thread?: ThreadNumber;
		/** How far a gallery may scroll past the left and right of the text column. */
		bleed?: `${number}px ${number}px`;
	} = $props();

	let record = $derived(post.record as { text?: string; facets?: unknown });
	let media = $derived(postUi(post, 'media', session.moderation));
	let revealed = $state(false);
	let [left, right] = $derived(bleed.split(' '));
</script>

{#snippet number()}
	{#if thread}
		<span class="ml-1 text-[0.87em] whitespace-nowrap muted">
			<span class="sr-only">Post {thread.index} of {thread.count}</span>
			<span aria-hidden="true">{thread.index}/{thread.count}</span>
		</span>
	{/if}
{/snippet}

{#if ui.blurs.length}
	<div
		data-no-nav
		class="mt-1.5 flex items-center justify-between gap-3 rounded-ui border line px-3 py-2"
	>
		<span class="text-sm muted">{causeLabel(ui.blurs[0])}</span>
		{#if !ui.noOverride}
			<button
				type="button"
				class="cursor-pointer text-sm font-medium action hover:underline"
				onclick={() => (revealed = !revealed)}>{revealed ? 'Hide' : 'Show'}</button
			>
		{/if}
	</div>
{/if}

{#if !ui.blurs.length || revealed}
	{#if record.text}
		<Text
			text={record.text}
			facets={record.facets}
			note={thread && number}
			class="mt-0.5 text-[15px] leading-snug"
		/>
	{:else if thread}
		<p class="mt-0.5 text-[15px] leading-snug">{@render number()}</p>
	{/if}
	{#if post.embed}
		<div class="mt-2" style="--bleed-l: {left}; --bleed-r: {right}">
			<Embed
				embed={post.embed}
				blurMedia={media.blurs.length > 0}
				blurLabel={causeLabel(media.blurs[0])}
				noOverride={media.noOverride}
			/>
		</div>
	{/if}
{/if}
