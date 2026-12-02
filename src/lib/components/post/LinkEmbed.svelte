<script lang="ts">
	import { ExternalEmbed, LinkCard, LinkEmbed, resolveExternalEmbed } from '@atmo-dev/kit';
	import { linkEmbeds } from '#lib/apps/index.js';
	import { namedPost } from '#lib/apps/blog/index.js';
	import { setExternal, type External } from '#lib/apps/external.js';
	import { localHref } from '#lib/util/uri.js';

	let { external, hideImage = false }: { external: External; hideImage?: boolean } = $props();

	let embed = $derived({
		type: 'external' as const,
		uri: external.uri,
		title: external.title ?? '',
		description: external.description,
		image: hideImage ? undefined : external.thumb
	});
	// Videos and GIFs play in place; links to known kinds of records get a richer embed
	// (see lib/apps); everything else is a link card.
	let player = $derived(resolveExternalEmbed(embed));
	let local = $derived(localHref(external.uri));
	// A card that names a blog post is that post, whatever site it is on.
	let named = $derived(namedPost(external));
	let embeds = $derived(named ? [named, ...linkEmbeds] : linkEmbeds);
	setExternal(() => ({ ...external, thumb: embed.image, covered: hideImage }));

	// Kit's cards load their images lazily, which shows them arriving while scrolling a feed.
	// Rows are rendered well ahead of the reader, so load and decode them up front.
	function eager(node: HTMLElement) {
		const apply = () => {
			for (const image of node.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')) {
				image.loading = 'eager';
				image.decoding = 'sync';
			}
		};
		apply();
		const observer = new MutationObserver(apply);
		observer.observe(node, { childList: true, subtree: true });
		return () => observer.disconnect();
	}
</script>

<div data-no-nav {@attach eager}>
	{#if player}
		<ExternalEmbed {embed} />
	{:else}
		<LinkEmbed url={external.uri} {embeds} fallback={card} />
	{/if}
</div>

{#snippet card()}
	<LinkCard
		href={external.uri}
		localHref={local}
		rel={local ? undefined : 'noopener noreferrer nofollow ugc'}
		meta={embed}
	/>
{/snippet}
