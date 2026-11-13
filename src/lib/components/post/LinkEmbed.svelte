<script lang="ts">
	import type { Component } from 'svelte';
	import { ExternalEmbed, resolveExternalEmbed, safeHttpUrl } from '@atmo-dev/kit';
	import { matchEmbed } from '#lib/embeds/registry.js';
	import type { EmbedProps } from '#lib/embeds/types.js';
	import { localHref } from '#lib/util/uri.js';

	let {
		external,
		hideImage = false
	}: {
		external: { uri: string; title?: string; description?: string; thumb?: string };
		hideImage?: boolean;
	} = $props();

	let embed = $derived({
		type: 'external' as const,
		uri: external.uri,
		title: external.title ?? '',
		description: external.description,
		image: hideImage ? undefined : external.thumb
	});
	// Videos and GIFs keep Kit's players; everything else is a link card.
	let player = $derived(resolveExternalEmbed(embed));
	let url = $derived(safeHttpUrl(external.uri));
	let local = $derived(url ? localHref(url) : undefined);
	let host = $derived.by(() => {
		try {
			return new URL(external.uri).hostname.replace(/^www\./, '');
		} catch {
			return '';
		}
	});
	let failed = $state(false);

	// Links to known kinds of records get a richer embed; see lib/embeds/registry.ts.
	let unavailable = $state('');
	let custom = $derived(unavailable === external.uri ? null : matchEmbed(external));
	let Custom = $state.raw<Component<EmbedProps<any>> | null>(null);
	$effect(() => {
		const match = custom;
		Custom = null;
		if (!match) return;
		let cancelled = false;
		match.handler
			.load()
			.then((module) => !cancelled && (Custom = module.default))
			.catch(() => !cancelled && (unavailable = external.uri));
		return () => {
			cancelled = true;
		};
	});
	let image = $derived(!failed && embed.image ? safeHttpUrl(embed.image) : undefined);
</script>

{#if custom && Custom}
	<Custom ref={custom.ref} {external} onfail={() => (unavailable = external.uri)} />
{:else if custom && !unavailable}
	<!-- The embed's code is on its way; hold a place rather than flash the plain card. -->
	<div class="h-36 animate-pulse rounded-ui border line recess motion-reduce:animate-none"></div>
{:else if player}
	<div data-no-nav><ExternalEmbed {embed} /></div>
{:else if url}
	<a
		data-no-nav
		href={local ?? url}
		target={local ? undefined : '_blank'}
		rel={local ? undefined : 'noopener noreferrer nofollow ugc'}
		class="group/link relative block overflow-hidden rounded-ui border line {image
			? 'aspect-[1.91/1] bg-black'
			: 'recess'}"
	>
		{#if image}
			<img
				src={image}
				alt=""
				loading="lazy"
				decoding="async"
				class="absolute inset-0 size-full object-cover"
				onerror={() => (failed = true)}
			/>
			<span
				class="absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-linear-to-t from-black/85 via-black/55 to-transparent px-4 pt-14 pb-3.5"
			>
				<span class="truncate text-xs font-semibold text-accent-300">{host}</span>
				<span class="line-clamp-2 text-[15px] leading-snug font-semibold text-white"
					>{embed.title || host}</span
				>
			</span>
		{:else}
			<span class="flex flex-col gap-1 px-4 py-3.5">
				<span class="truncate text-xs font-semibold action">{host}</span>
				<span class="line-clamp-2 text-[15px] leading-snug font-semibold"
					>{embed.title || external.uri}</span
				>
				{#if embed.description}
					<span class="line-clamp-2 text-sm leading-snug muted">{embed.description}</span>
				{/if}
			</span>
		{/if}
		<!-- Recessed edge, drawn above the image. -->
		<span
			class="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_2px_5px_rgb(0_0_0/0.22),inset_0_0_0_1px_rgb(0_0_0/0.08)] dark:shadow-[inset_0_2px_6px_rgb(0_0_0/0.5),inset_0_0_0_1px_rgb(0_0_0/0.25)]"
			aria-hidden="true"
		></span>
	</a>
{/if}
