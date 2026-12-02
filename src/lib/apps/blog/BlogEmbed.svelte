<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import { PublicationIcon } from '@atmo-dev/kit/articles';
	import { formatArticleDate } from '@atmo-dev/kit/articles-data';
	import { query } from '#lib/state/query.svelte.js';
	import { getExternal } from '../external.js';
	import { findPost } from './api.js';
	import { imageUrl } from './images.js';
	import { hostOf, readerHref, type BlogLink } from './links.js';
	import { labelGate, opensHere, showsText } from './records.js';
	import { blogSettings } from './settings.svelte.js';

	// A link to a post, shown as the post: cover, publication, title and opening. It opens in
	// the reader or on the post's own site, as the reader chose and its author allows.
	let { ref, fallback }: LinkEmbedProps<BlogLink> = $props();
	const external = getExternal();

	let key = $derived(ref.site ? `${ref.site}${ref.path}` : `${ref.actor}/${ref.rkey}`);
	let found = $derived(query(`blog:link:${key}`, () => findPost(ref)));
	let data = $derived(found.data);
	let post = $derived(data?.post);
	let gate = $derived(post ? labelGate(post.labels) : undefined);
	let here = $derived(
		!!data &&
			opensHere(data.post, blogSettings.open) &&
			showsText(data.post, !!data.publication.url, data.inline)
	);
	// In a post, the picture is the card's own: what the person sharing it chose, and what the
	// post's moderation covers. Elsewhere, the post's cover.
	let cover = $derived(
		external
			? external().thumb
			: post?.cover
				? imageUrl(post.did, post.cover, 'thumbnail')
				: undefined
	);
</script>

{#if data && post && gate?.action !== 'hide'}
	<a
		href={here ? readerHref(data.account.handle ?? post.did, post.rkey) : post.url}
		target={here ? undefined : '_blank'}
		rel={here ? undefined : 'noopener noreferrer'}
		data-no-nav
		data-sveltekit-preload-code={here ? 'hover' : undefined}
		class="group/post block overflow-hidden rounded-ui border line"
	>
		{#if cover && gate?.action === 'allow'}
			<img src={cover} alt="" class="aspect-[1.91/1] w-full border-b line recess object-cover" />
		{/if}
		<span class="block p-3">
			<span class="flex items-center gap-1.5 text-xs font-medium muted">
				<PublicationIcon
					name={post.publicationName}
					src={post.publicationIcon ? imageUrl(post.did, post.publicationIcon, 'icon') : undefined}
					size={16}
				/>
				<span class="truncate">{post.publicationName}</span>
			</span>
			<span
				class="mt-1 line-clamp-2 block text-[15px] leading-snug font-semibold group-hover/post:action"
				>{post.title}</span
			>
			{#if gate?.action === 'warn'}
				<span class="mt-0.5 block text-sm muted">{gate.reasons.join(', ')}</span>
			{:else if post.description}
				<span class="mt-0.5 line-clamp-2 block text-sm leading-snug muted">{post.description}</span>
			{/if}
			<span class="mt-1.5 flex items-center gap-x-1.5 text-xs muted">
				<time datetime={post.publishedAt}>{formatArticleDate(post.publishedAt)}</time>
				{#if !here}<span aria-hidden="true">·</span><span class="truncate"
						>{hostOf(post.url)} ↗</span
					>{/if}
			</span>
		</span>
	</a>
{:else}
	<!-- The ordinary card while it loads, and when the link is not a post after all. -->
	{@render fallback()}
{/if}
