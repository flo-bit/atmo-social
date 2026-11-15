<script lang="ts">
	import PostItem from '#lib/components/post/PostItem.svelte';
	import type { FeedItem } from '#lib/feeds.js';
	import { rowKey } from '#lib/feeds.js';
	import { postHref } from '#lib/util/uri.js';

	let { items, view }: { items: FeedItem[]; view: 'list' | 'grid' | 'gallery' } = $props();

	type Shot = { key: string; src: string; alt: string; href: string };
	// Every picture of every post, each leading to its post.
	let shots = $derived(
		items.flatMap((item): Shot[] => {
			const embed = (item.post.embed ?? {}) as {
				images?: { thumb: string; alt?: string }[];
				media?: { images?: { thumb: string; alt?: string }[] };
			};
			return (embed.images ?? embed.media?.images ?? []).map((image, index) => ({
				key: `${item.post.uri}|${index}`,
				src: image.thumb,
				alt: image.alt ?? '',
				href: postHref(item.post)
			}));
		})
	);
</script>

{#if view === 'gallery'}
	<div class="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
		{#each shots as shot (shot.key)}
			<a href={shot.href} class="block overflow-hidden rounded-ui border line">
				<img
					src={shot.src}
					alt={shot.alt}
					loading="lazy"
					class="aspect-square w-full object-cover"
				/>
			</a>
		{/each}
	</div>
{:else if view === 'grid'}
	<!-- Cards in two columns, each as tall as its post. -->
	<div class="gap-3 sm:columns-2">
		{#each items as item (rowKey(item))}
			<div class="mb-3 break-inside-avoid overflow-hidden rounded-panel border line">
				<PostItem post={item.post} reason={item.reason} border={false} />
			</div>
		{/each}
	</div>
{:else}
	<div class="-mx-4 overflow-hidden rounded-panel border line">
		{#each items as item (rowKey(item))}
			<PostItem post={item.post} reason={item.reason} />
		{/each}
	</div>
{/if}
