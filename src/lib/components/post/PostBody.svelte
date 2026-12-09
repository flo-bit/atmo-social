<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { AppBskyFeedDefs } from '@atcute/bluesky';
	import { causeLabel, postUi, type DisplayRestrictions } from '#lib/moderation.js';
	import { shownText, sourceOf } from '#lib/translation/state.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { shownEmbed } from '#lib/state/shadow.svelte.js';
	import type { ThreadNumber } from '#lib/prefetch.js';
	import Text from '../Text.svelte';
	import Embed from './Embed.svelte';
	import Translation from './Translation.svelte';
	import { tilePointer } from '#lib/apps/tiles/index.js';

	// A post's text and embed, behind its content warning when it has one.
	let {
		post,
		ui,
		thread,
		note,
		large = false,
		bleed = '0px 0px'
	}: {
		post: AppBskyFeedDefs.PostView;
		ui: DisplayRestrictions;
		/** Position in the author's own thread. */
		thread?: ThreadNumber;
		/** A quiet remark set after the last word, following the thread position. */
		note?: Snippet;
		/** Set for reading rather than for a list. */
		large?: boolean;
		/** How far a gallery may scroll past the left and right of the text column. */
		bleed?: `${number}px ${number}px`;
	} = $props();

	// The embed already shows where a closing link to it leads.
	let source = $derived(sourceOf(post.uri, post.cid, post.record, post.embed));
	let record = $derived(shownText(source));
	let media = $derived(postUi(post, 'media', session.moderation));
	let revealed = $state(false);
	let [left, right] = $derived(bleed.split(' '));
	let text = $derived(large ? 'text-lg leading-snug' : 'mt-0.5 text-[15px] leading-snug');
</script>

{#snippet number()}
	{#if thread}
		<span class="ml-1 text-[0.87em] whitespace-nowrap muted">
			<span class="sr-only">Post {thread.index} of {thread.count}</span>
			<span aria-hidden="true">{thread.index}/{thread.count}</span>
		</span>
	{/if}
{/snippet}

{#snippet remarks()}{@render number()}{@render note?.()}{/snippet}

{#if ui.blurs.length}
	<div
		data-no-nav
		class="mt-1.5 flex items-center justify-between gap-3 rounded-ui border line px-3 py-2"
	>
		<span class="text-sm muted">{causeLabel(ui.blurs[0])}</span>
		{#if !ui.noOverride}
			<button
				type="button"
				class="cursor-pointer text-sm font-medium action"
				onclick={() => (revealed = !revealed)}
			>
				{revealed ? 'Hide' : 'Show'}
			</button>
		{/if}
	</div>
{/if}

{#if !ui.blurs.length || revealed}
	{#if record.text}
		<Text
			text={record.text}
			facets={record.facets}
			markdown
			note={(thread || note) && remarks}
			class={text}
		/>
	{:else if thread || note}
		<p class={text}>{@render remarks()}</p>
	{/if}
	<Translation post={source} class={large ? 'mt-1.5' : 'mt-1'} />
	{#if post.embed}
		<div class={large ? 'mt-3' : 'mt-2'} style="--bleed-l: {left}; --bleed-r: {right}">
			<Embed
				embed={shownEmbed(post)}
				tile={tilePointer(post.record)}
				blurMedia={media.blurs.length > 0}
				blurLabel={causeLabel(media.blurs[0])}
				noOverride={media.noOverride}
			/>
		</div>
	{/if}
{/if}
