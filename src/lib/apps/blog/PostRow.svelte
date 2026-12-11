<script lang="ts">
	import { formatArticleDate } from '@atmo-dev/kit/articles-data';
	import BlogActions from './BlogActions.svelte';
	import { imageUrl } from './images.js';
	import { hostOf, publicationHref, readerHref } from './links.js';
	import { opensHere, type BlogPost, type Inline } from './records.js';
	import { blogSettings } from './settings.svelte.js';

	// A post in a list: title, opening, where it is from, and its cover beside them.
	let {
		post,
		actor = post.did,
		author,
		publication = true,
		inline,
		warning,
		covered = false
	}: {
		post: BlogPost;
		/** The author's handle, for a readable address. */
		actor?: string;
		/** Who wrote it, where the list is of many people's posts. */
		author?: string;
		/** Name its publication. Off where the list is one publication's. */
		publication?: boolean;
		/** The author's say over where their posts are shown, where the list knows it. */
		inline?: Inline;
		/** Why the post is covered, in place of its opening. */
		warning?: string;
		/** The author's or the post's pictures are covered: no cover. */
		covered?: boolean;
	} = $props();

	let here = $derived(opensHere(post, blogSettings.open, inline));
</script>

<!-- The row leads to the post (the title's link covers it); the publication's name to its page. -->
<article class="group/post relative flex items-start gap-4 border-b line px-4 py-4">
	<span class="min-w-0 flex-1">
		<a
			href={here ? readerHref(actor, post.rkey) : post.url}
			target={here ? undefined : '_blank'}
			rel={here ? undefined : 'noopener noreferrer'}
			data-sveltekit-preload-code={here ? 'hover' : undefined}
			class="block rounded-sm text-[17px] leading-snug font-semibold text-balance group-hover/post:action after:absolute after:inset-0"
		>
			{post.title}
		</a>
		{#if warning}
			<span class="mt-1 block text-sm muted">{warning}</span>
		{:else if post.description}
			<span class="mt-1 line-clamp-2 text-[15px] leading-snug muted">{post.description}</span>
		{/if}
		<span class="mt-2 flex items-center gap-x-1.5 text-[13px] whitespace-nowrap muted">
			{#if publication}
				{#if author && author !== post.publicationName}
					<span class="min-w-0 truncate">{author}</span>
					<span aria-hidden="true">·</span>
				{/if}
				<a
					href={publicationHref(actor, post.publication)}
					class="relative z-1 min-w-0 truncate hover-action"
				>
					{post.publicationName}
				</a>
				<span aria-hidden="true">·</span>
			{/if}
			<time datetime={post.publishedAt}>{formatArticleDate(post.publishedAt)}</time>
			{#if !here}
				<span aria-hidden="true">·</span>
				<span class="min-w-0 truncate">{hostOf(post.url)} ↗</span>
			{/if}
		</span>
		{#if !warning}
			<span class="mt-1 -mb-2 -ml-2 flex"><BlogActions {post} /></span>
		{/if}
	</span>
	{#if post.cover && !covered && !warning}
		<img
			src={imageUrl(post.did, post.cover, 'thumbnail')}
			alt=""
			loading="lazy"
			class="aspect-[4/3] w-24 shrink-0 rounded-ui recess object-cover sm:w-32"
		/>
	{/if}
</article>
