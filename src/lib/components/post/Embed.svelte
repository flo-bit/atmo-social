<script lang="ts">
	import Embed from './Embed.svelte';
	import Gallery from './Gallery.svelte';
	import Images from './Images.svelte';
	import LinkEmbed from './LinkEmbed.svelte';
	import Video from './Video.svelte';
	import QuoteCard from './QuoteCard.svelte';
	import RecordCard from './RecordCard.svelte';
	import type { TilePointer } from '@atmo-dev/kit/tiles-data';

	let {
		embed,
		blurMedia = false,
		blurLabel = 'Content warning',
		noOverride = false,
		nested = false,
		tile = null
	}: {
		embed: any;
		/** The mini-app the post's link card points at (see lib/apps/tiles). */
		tile?: TilePointer | null;
		/** Media is hidden behind a gate until revealed. */
		blurMedia?: boolean;
		blurLabel?: string;
		noOverride?: boolean;
		/** Inside a quote: nested quotes are not rendered again. */
		nested?: boolean;
	} = $props();

	let revealed = $state(false);
	let type = $derived(String(embed?.$type ?? ''));
	let gated = $derived(blurMedia && !revealed);
</script>

{#snippet gate()}
	<div
		data-no-nav
		class="flex items-center justify-between gap-3 rounded-ui border line px-3 py-2.5"
	>
		<span class="text-sm muted">{blurLabel}</span>
		{#if !noOverride}
			<button
				type="button"
				class="cursor-pointer text-sm font-medium action"
				onclick={() => (revealed = !revealed)}
			>
				{revealed ? 'Hide' : 'Show'}
			</button>
		{/if}
	</div>
{/snippet}

{#if type === 'app.bsky.embed.images#view'}
	{#if blurMedia}{@render gate()}{/if}
	{#if !gated}<div class={blurMedia ? 'mt-2' : ''}><Images images={embed.images} /></div>{/if}
{:else if type === 'app.bsky.embed.gallery#view'}
	{#if blurMedia}{@render gate()}{/if}
	{#if !gated}
		<div class={blurMedia ? 'mt-2' : ''}>
			<Gallery
				images={embed.items.map((item: any) => ({
					thumb: item.thumbnail,
					fullsize: item.fullsize,
					alt: item.alt,
					aspectRatio: item.aspectRatio
				}))}
			/>
		</div>
	{/if}
{:else if type === 'app.bsky.embed.video#view'}
	{#if blurMedia}{@render gate()}{/if}
	{#if !gated}
		<div class={blurMedia ? 'mt-2' : ''}>
			<Video
				playlist={embed.playlist}
				poster={embed.thumbnail}
				alt={embed.alt}
				aspectRatio={embed.aspectRatio}
				gif={embed.presentation === 'gif'}
			/>
		</div>
	{/if}
{:else if type === 'app.bsky.embed.external#view'}
	{#if tile}
		<div data-no-nav>
			{#await import('#lib/apps/tiles/TileEmbed.svelte') then { default: TileEmbed }}
				<TileEmbed
					pointer={tile}
					external={embed.external}
					warning={blurMedia ? blurLabel : undefined}
					{noOverride}
				/>
			{:catch}
				<LinkEmbed external={embed.external} hideImage={gated} />
			{/await}
		</div>
	{:else}
		<LinkEmbed external={embed.external} hideImage={gated} />
	{/if}
{:else if type === 'app.bsky.embed.record#view'}
	{#if embed.record?.$type === 'app.bsky.embed.record#viewRecord'}
		{#if !nested}<QuoteCard record={embed.record} />{/if}
	{:else if ['app.bsky.embed.record#viewNotFound', 'app.bsky.embed.record#viewBlocked', 'app.bsky.embed.record#viewDetached'].includes(embed.record?.$type)}
		{#if !nested}
			<p class="rounded-ui border line px-3 py-2.5 text-sm muted">
				{embed.record.$type.endsWith('viewBlocked')
					? 'Blocked post'
					: embed.record.$type.endsWith('viewDetached')
						? 'Removed by author'
						: 'Deleted post'}
			</p>
		{/if}
	{:else}
		<RecordCard record={embed.record} />
	{/if}
{:else if type === 'app.bsky.embed.recordWithMedia#view'}
	<div class="grid grid-cols-1 gap-2">
		<Embed embed={embed.media} {blurMedia} {blurLabel} {noOverride} {nested} {tile} />
		<!-- `record` is a plain ref in the lexicon, so it arrives without a $type. -->
		<Embed embed={{ ...embed.record, $type: 'app.bsky.embed.record#view' }} {nested} />
	</div>
{/if}
