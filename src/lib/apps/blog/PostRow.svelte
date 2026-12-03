<script lang="ts">
	import { formatArticleDate } from '@atmo-dev/kit/articles-data';
	import { imageUrl } from './images.js';
	import { hostOf, readerHref } from './links.js';
	import { labelGate, opensHere, type BlogPost, type Inline } from './records.js';
	import { blogSettings } from './settings.svelte.js';

	// A post in a list: title, opening, where it is from, and its cover beside them.
	let {
		post,
		actor = post.did,
		author,
		publication = true,
		inline,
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
		/** The author's pictures are covered: no cover. */
		covered?: boolean;
	} = $props();

	let gate = $derived(labelGate(post.labels));
	let here = $derived(opensHere(post, blogSettings.open, inline));
</script>

{#if gate.action !== 'hide'}
	<a
		href={here ? readerHref(actor, post.rkey) : post.url}
		target={here ? undefined : '_blank'}
		rel={here ? undefined : 'noopener noreferrer'}
		data-sveltekit-preload-code={here ? 'hover' : undefined}
		class="group/post flex items-start gap-4 border-b line px-4 py-4"
	>
		<span class="min-w-0 flex-1">
			<span
				class="block text-[17px] leading-snug font-semibold text-balance group-hover/post:action"
				>{post.title}</span
			>
			{#if gate.action === 'warn'}
				<span class="mt-1 block text-sm muted">{gate.reasons.join(', ')}</span>
			{:else if post.description}
				<span class="mt-1 line-clamp-2 block text-[15px] leading-snug muted"
					>{post.description}</span
				>
			{/if}
			<span class="mt-2 flex items-center gap-x-1.5 text-[13px] whitespace-nowrap muted">
				{#if publication}
					<span class="min-w-0 truncate"
						>{author && author !== post.publicationName
							? `${author} · ${post.publicationName}`
							: post.publicationName}</span
					>
					<span aria-hidden="true">·</span>
				{/if}
				<time datetime={post.publishedAt}>{formatArticleDate(post.publishedAt)}</time>
				{#if !here}
					<span aria-hidden="true">·</span>
					<span class="min-w-0 truncate">{hostOf(post.url)} ↗</span>
				{/if}
			</span>
		</span>
		{#if post.cover && gate.action === 'allow' && !covered}
			<img
				src={imageUrl(post.did, post.cover, 'thumbnail')}
				alt=""
				loading="lazy"
				class="aspect-[4/3] w-24 shrink-0 rounded-ui recess object-cover sm:w-32"
			/>
		{/if}
	</a>
{/if}
