<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import { PublicationIcon } from '@atmo-dev/kit/articles';
	import { formatArticleDate } from '@atmo-dev/kit/articles-data';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { getExternal } from '../external.js';
	import { findPost, type LoadedPost } from './api.js';
	import { authorOf, authorQuery } from './author.js';
	import { imageUrl } from './images.js';
	import { hostOf, readerHref, type BlogLink } from './links.js';
	import { blogCard, blogVerdict } from './moderation.js';
	import { opensHere } from './records.js';
	import { blogSettings } from './settings.svelte.js';

	// A link to a post, shown as the post: cover, publication, title and opening. It opens in
	// the reader or on the post's own site, as the reader chose and its author allows. Until
	// the post is found and its author's moderation known, and whenever they cannot be, it is
	// the ordinary link card.
	let { ref, fallback }: LinkEmbedProps<BlogLink> = $props();
	const external = getExternal();

	// Nothing is asked of anyone until the card comes near the screen: feeds render rows far
	// ahead, and the servers asked are ones the linked account chose.
	let seen = $state(false);
	function inView(node: HTMLElement) {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				seen = true;
				observer.disconnect();
			},
			{ rootMargin: '200px 0px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}

	let found = $state.raw<{ ref: BlogLink; data: LoadedPost | null }>();
	$effect(() => {
		if (!seen) return;
		const link = ref;
		let alive = true;
		// Kept for the session (`findPost`): a card scrolled past again asks nothing.
		findPost(link).then(
			(data) => alive && (found = { ref: link, data }),
			() => alive && (found = { ref: link, data: null })
		);
		return () => (alive = false);
	});
	let data = $derived(found?.ref === ref ? found.data : undefined);
	let post = $derived(data?.post);

	// The post's author, who is often not the account that shared the link.
	let lookup = $derived(post ? query(...authorQuery(post.did)) : undefined);
	let verdict = $derived(
		blogVerdict(lookup ? authorOf(lookup) : undefined, session.moderation, post?.labels, post?.did)
	);
	// The sharing post's own media gate counts as much as the author's.
	let form = $derived(blogCard(verdict, !!external?.().covered));
	let here = $derived(!!data && opensHere(data.post, blogSettings.open, data.inline));
	// In a post, the picture is the card's own: what the person sharing it chose, and what the
	// post's moderation covers. Elsewhere, the post's cover.
	let cover = $derived(
		form !== 'card'
			? undefined
			: external
				? external().thumb
				: post?.cover
					? imageUrl(post.did, post.cover, 'thumbnail')
					: undefined
	);
</script>

<div data-blog-link data-blog-embed={data && post ? form : undefined} {@attach inView}>
	{#if data && post && form !== 'link'}
		<a
			href={here ? readerHref(data.account.handle ?? post.did, post.rkey) : post.url}
			target={here ? undefined : '_blank'}
			rel={here ? undefined : 'noopener noreferrer'}
			data-no-nav
			data-sveltekit-preload-code={here ? 'hover' : undefined}
			class="group/post block overflow-hidden rounded-ui border line"
		>
			{#if cover}
				<img src={cover} alt="" class="aspect-[1.91/1] w-full border-b line recess object-cover" />
			{/if}
			<span class="block p-3">
				<span class="flex items-center gap-1.5 text-xs font-medium muted">
					{#if form === 'card'}
						<PublicationIcon
							name={post.publicationName}
							src={post.publicationIcon
								? imageUrl(post.did, post.publicationIcon, 'icon')
								: undefined}
							size={16}
						/>
					{/if}
					<span class="truncate">{post.publicationName}</span>
				</span>
				<span
					class="mt-1 line-clamp-2 block text-[15px] leading-snug font-semibold group-hover/post:action"
					>{post.title}</span
				>
				{#if verdict.state === 'shown' && verdict.warning}
					<span class="mt-0.5 block text-sm muted">{verdict.warning}</span>
				{:else if post.description}
					<span class="mt-0.5 line-clamp-2 block text-sm leading-snug muted"
						>{post.description}</span
					>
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
		{@render fallback()}
	{/if}
</div>
