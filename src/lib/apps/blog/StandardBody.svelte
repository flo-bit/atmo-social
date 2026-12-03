<script lang="ts">
	import { Button, LinkEmbed, safeHttpUrl, type LinkEmbedDefinition } from '@atmo-dev/kit';
	import { ArticleCodeBlock, articleClass, articleCodeKey } from '@atmo-dev/kit/articles';
	import { socialPostUrl } from '@atmo-dev/kit/social';
	import { StandardDocument } from '@standard-reader/renderer-svelte';
	import type { SvelteComponents } from '@standard-reader/renderer-svelte';
	import type { StandardSiteDocument } from '@standard-reader/renderer-core';
	import type { Snippet } from 'svelte';
	import { leftOut } from './left-out.js';
	import { resolveExternalHref } from './links.js';
	import {
		COLUMN_SIZES,
		HALF_COLUMN_SIZES,
		externalImage,
		imageKey,
		type Dimensions
	} from './images.js';

	// The text of a post made elsewhere (Leaflet, pckt, Offprint, …), in the article typography
	// shared with atmo.blog, whose component this is (`StandardBody.svelte` there). Blocks that only work on the post's own site are left out: the page says so.
	let {
		document,
		baseUrl,
		math = {},
		code: highlighted = {},
		sizes: known = {},
		lead,
		embeds
	}: {
		document: StandardSiteDocument;
		/** Original URL of the external post, for resolving relative links inside it. */
		baseUrl?: string;
		/** Formulas as KaTeX markup, by their source; inserted as is. */
		math?: Record<string, string>;
		/** Code blocks as highlight.js markup, by `articleCodeKey`; inserted as is. */
		code?: Record<string, string>;
		/** The size of its images, by `imageKey`. */
		sizes?: Record<string, Dimensions>;
		/** The address of an image that is among the first things seen: it loads first. */
		lead?: string;
		/** Links on their own shown as what they point to. */
		embeds?: readonly LinkEmbedDefinition[];
	} = $props();

	const sized = (src: string, layout: string) =>
		externalImage(src, known[imageKey(src)], {
			sizes: layout,
			...(src === lead ? { loading: 'eager' as const, fetchpriority: 'high' as const } : {})
		});

	type Shared = NonNullable<SvelteComponents['shared']>;
	type Leaflet = NonNullable<SvelteComponents['leaflet']>;
	/** What the renderer hands the snippet for a block or mark. */
	type Of<T> = NonNullable<T> extends Snippet<[infer P]> ? P : never;
	type Image = { src: string; alt: string };

	const line =
		'border-base-300 dark:border-[color-mix(in_srgb,var(--base-800)_80%,var(--base-950))]';
	const linkClass =
		'text-accent-700 dark:text-accent-300 underline decoration-accent-700/40 dark:decoration-accent-300/40 underline-offset-2 hover:decoration-accent-700 dark:hover:decoration-accent-300';
	const recess = 'bg-[color-mix(in_srgb,var(--base-100)_75%,var(--base-200))] dark:bg-base-950';
	const captionClass = 'mt-2 text-center text-sm text-base-500';
	// Tables are the renderer's own markup, so they are styled from here.
	const tableClass = `[&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:text-left [&_:is(td,th)]:border [&_:is(td,th)]:px-3 [&_:is(td,th)]:py-1.5 [&_:is(td,th)]:align-top [&_th]:font-semibold [&_:is(td,th)]:border-base-300 dark:[&_:is(td,th)]:border-base-800`;
</script>

<!-- With its size, so that its space is kept while it loads; loaded when it comes close. -->
{#snippet picture(image: Image, className: string, layout = COLUMN_SIZES)}
	{@const source = safeHttpUrl(image.src) ? sized(image.src, layout) : undefined}
	{#if source}
		<img
			src={source.src}
			srcset={source.srcset}
			sizes={source.srcset ? source.sizes : undefined}
			width={source.width}
			height={source.height}
			alt={image.alt}
			loading={source.loading ?? (source.fetchpriority === 'high' ? undefined : 'lazy')}
			fetchpriority={source.fetchpriority}
			decoding="async"
			referrerpolicy="no-referrer"
			style:--atmo-image-ratio={source.width && source.height
				? source.width / source.height
				: undefined}
			class={className}
		/>
	{/if}
{/snippet}

<!-- A link shown as what it points to where the site knows how, and as a link otherwise. -->
{#snippet embed(url: string | null | undefined, label?: string)}
	{@const href = safeHttpUrl(url)}
	{#if href}
		<div data-link-embed>
			<LinkEmbed url={href} {embeds}>
				{#snippet fallback()}
					<p>
						<a {href} target="_blank" rel="noopener noreferrer nofollow ugc" class={linkClass}
							>{label || href}</a
						>
					</p>
				{/snippet}
			</LinkEmbed>
		</div>
	{/if}
{/snippet}

{#snippet root({ children }: Of<Shared['root']>)}
	<div
		dir="auto"
		class="space-y-3 leading-relaxed wrap-anywhere text-base-950 dark:text-base-50 {tableClass} {articleClass}"
	>
		{@render children()}
	</div>
{/snippet}

{#snippet paragraph({ children }: Of<Shared['paragraph']>)}<p>{@render children()}</p>{/snippet}

<!-- The title is the page's h1, so the text's own headings start at h2. -->
{#snippet heading({ level, children }: Of<Shared['heading']>)}
	<svelte:element
		this={`h${Math.min(6, Math.max(2, level + 1))}`}
		class="{level <= 1
			? 'text-xl'
			: level === 2
				? 'text-lg'
				: 'text-base'} leading-snug font-semibold">{@render children()}</svelte:element
	>
{/snippet}

{#snippet blockquote({ children }: Of<Shared['blockquote']>)}
	<blockquote class="space-y-3 border-l-2 pl-4 {line}">{@render children()}</blockquote>
{/snippet}

{#snippet callout({ emoji, title, children }: Of<Shared['callout']>)}
	<aside role="note" class="flex gap-3 rounded-lg p-4 {recess}">
		{#if emoji}<span aria-hidden="true">{emoji}</span>{/if}
		<div class="min-w-0">
			{#if title}<p class="font-semibold">{title}</p>{/if}
			{@render children()}
		</div>
	</aside>
{/snippet}

{#snippet horizontalRule()}<hr class={line} />{/snippet}
{#snippet bulletList({ children }: Of<Shared['bulletList']>)}
	<ul class="list-disc space-y-1 pl-6">{@render children()}</ul>
{/snippet}
{#snippet orderedList({ start, children }: Of<Shared['orderedList']>)}
	<ol {start} class="list-decimal space-y-1 pl-6">{@render children()}</ol>
{/snippet}
{#snippet listItem({ children }: Of<Shared['listItem']>)}<li class="space-y-1">
		{@render children()}
	</li>{/snippet}
{#snippet taskList({ children }: Of<Shared['taskList']>)}<ul class="space-y-1">
		{@render children()}
	</ul>{/snippet}
{#snippet taskListItem({ children }: Of<Shared['taskListItem']>)}
	<li class="[&>input]:mr-1.5 [&>input]:accent-accent-600">{@render children()}</li>
{/snippet}

{#snippet code({ code: value, language }: Of<Shared['code']>)}
	<ArticleCodeBlock
		{value}
		html={language ? highlighted[articleCodeKey(value, language)] : undefined}
	/>
{/snippet}

{#snippet image({ src, alt, caption: text }: Of<Shared['image']>)}
	<figure>
		{@render picture({ src, alt }, 'mx-auto h-auto max-w-full rounded-md')}
		{#if text}<figcaption class={captionClass}>{text}</figcaption>{/if}
	</figure>
{/snippet}

{#snippet images({ images: list, caption: text }: { images: Image[]; caption?: string })}
	<figure>
		<div class="grid gap-2 {list.length > 1 ? 'grid-cols-2' : ''}">
			{#each list as item, index (index)}
				{@render picture(
					{ src: item.src, alt: item.alt },
					'size-full rounded-md object-cover',
					list.length > 1 ? HALF_COLUMN_SIZES : COLUMN_SIZES
				)}
			{/each}
		</div>
		{#if text}<figcaption class={captionClass}>{text}</figcaption>{/if}
	</figure>
{/snippet}

{#snippet imageDiff({ before, after, caption: text, labels }: Of<Shared['imageDiff']>)}
	<figure>
		<div class="grid grid-cols-2 gap-2">
			{#each [before, after] as item, index (index)}
				<div>
					{@render picture(
						{ src: item.src, alt: item.alt || labels?.[index] || '' },
						'h-auto w-full rounded-md',
						HALF_COLUMN_SIZES
					)}
					{#if labels?.[index]}<p class={captionClass}>{labels[index]}</p>{/if}
				</div>
			{/each}
		</div>
		{#if text}<figcaption class={captionClass}>{text}</figcaption>{/if}
	</figure>
{/snippet}

{#snippet iframe({ url }: Of<Shared['iframe']>)}{@render embed(url)}{/snippet}
{#snippet website({ src, title }: Of<Shared['website']>)}{@render embed(src, title)}{/snippet}
{#snippet blueskyEmbed({ postUri }: Of<Shared['blueskyEmbed']>)}{@render embed(
		socialPostUrl(postUri)
	)}{/snippet}

{#snippet formula({ tex }: Of<Shared['math']>)}
	<div class="overflow-x-auto">
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- KaTeX markup rendered by this app -->
		{#if Object.hasOwn(math, tex)}{@html math[tex]}{:else}<code>{tex}</code>{/if}
	</div>
{/snippet}

{#snippet button({ text, href, caption: text2 }: Of<Shared['button']>)}
	{@const url = safeHttpUrl(href)}
	{#if url}
		<p class="text-center">
			<Button href={url} target="_blank" rel="noopener noreferrer nofollow ugc">{text}</Button>
			{#if text2}<span class="mt-2 block text-sm text-base-500">{text2}</span>{/if}
		</p>
	{/if}
{/snippet}

{#snippet footnotes({ children }: Of<Shared['footnotes']>)}
	<ol
		aria-label="Footnotes"
		class="list-decimal space-y-2 border-t pt-4 pl-6 text-[0.9em] text-base-700 dark:text-base-300 {line}"
	>
		{@render children()}
	</ol>
{/snippet}
{#snippet footnoteItem({ id, children }: Of<Shared['footnoteItem']>)}
	<li id="fn-{id}" class="scroll-mt-6 [&_a]:no-underline">{@render children()}</li>
{/snippet}
{#snippet footnoteReference({ footnoteId, number }: Of<Shared['footnoteReference']>)}
	{#if number !== null}
		<sup
			><a
				id="fnref-{footnoteId}"
				href="#fn-{footnoteId}"
				aria-label="Footnote {number}"
				class="scroll-mt-6 {linkClass}">{number}</a
			></sup
		>
	{/if}
{/snippet}

{#snippet strong({ children }: Of<Shared['strong']>)}<strong class="font-semibold"
		>{@render children()}</strong
	>{/snippet}
{#snippet inlineCode({ children }: Of<Shared['inlineCode']>)}
	<code class="rounded px-1 py-0.5 font-mono text-[0.875em] {recess}">{@render children()}</code>
{/snippet}
{#snippet highlight({ children }: Of<Shared['highlight']>)}
	<mark class="rounded-sm bg-accent-200 px-0.5 text-inherit dark:bg-accent-900"
		>{@render children()}</mark
	>
{/snippet}
{#snippet link({ href, children }: Of<Shared['link']>)}
	{@const url = resolveExternalHref(href, baseUrl)}
	{#if url}
		<a
			href={url}
			target={url.startsWith('#') ? undefined : '_blank'}
			rel={url.startsWith('#') ? undefined : 'noopener noreferrer nofollow ugc'}
			class={linkClass}>{@render children()}</a
		>
	{:else}{@render children()}{/if}
{/snippet}
{#snippet mention({ did, children }: Of<Shared['mention']>)}
	{#if did && /^did:[a-z]+:[A-Za-z0-9._:%-]+$/.test(did)}
		<a
			href="https://bsky.app/profile/{did}"
			target="_blank"
			rel="noopener noreferrer nofollow ugc"
			class={linkClass}>{@render children()}</a
		>
	{:else}{@render children()}{/if}
{/snippet}

{#snippet pageEmbed({ children }: Of<Leaflet['pageEmbed']>)}
	<div class="space-y-5 rounded-lg border p-4 {line}">{@render children()}</div>
{/snippet}

<!--
	Blocks that only work on the post's own site, raw HTML among them: explicitly nothing, so
	that no version of the renderer falls back to drawing them itself (0.5 would run an
	`htmlEmbed` in a frame with scripts). `left-out.ts` names them.
-->
{#snippet nothing()}{/snippet}

<StandardDocument
	{document}
	components={{
		shared: {
			root,
			paragraph,
			heading,
			blockquote,
			callout,
			horizontalRule,
			bulletList,
			orderedList,
			listItem,
			taskList,
			taskListItem,
			code,
			image,
			imageGrid: images,
			imageCarousel: images,
			imageDiff,
			iframe,
			website,
			blueskyEmbed,
			math: formula,
			button,
			footnotes,
			footnoteItem,
			footnoteReference,
			strong,
			inlineCode,
			highlight,
			link,
			mention,
			...leftOut.shared(nothing)
		},
		leaflet: { separator: horizontalRule, pageEmbed, ...leftOut.leaflet(nothing) },
		pckt: leftOut.pckt(nothing),
		offprint: leftOut.offprint(nothing)
	}}
/>
