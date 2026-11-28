<script lang="ts">
	import type { Snippet } from 'svelte';
	import {
		parseMarkdown,
		parsePlainText,
		safeWebUrl,
		type RichTextBlock,
		type RichTextInline
	} from '@atmo-dev/kit/richtext';
	import { facetsWithin, hasCode, splitCode } from '#lib/code/parse.js';
	import { markSpoilers, showSpoilers, type Inline as Node } from '#lib/spoiler.js';
	import { localHref, profileHref } from '#lib/util/uri.js';
	import CodeBlock from './CodeBlock.svelte';

	let {
		text,
		facets,
		detect = false,
		code = true,
		blocks = true,
		markdown = false,
		note,
		class: className = ''
	}: {
		text: string;
		facets?: unknown;
		/** Detect links, mentions and tags in unfaceted text such as bios. */
		detect?: boolean;
		/** Render `inline code` and fenced blocks. */
		code?: boolean;
		/** Fenced blocks as highlighted blocks; off where the text is clamped to a few lines. */
		blocks?: boolean;
		/** Post text: Markdown and `||spoilers||`. Takes the place of `code` and `blocks`. */
		markdown?: boolean;
		/** A quiet remark set after the last word, such as a thread position. */
		note?: Snippet;
		class?: string;
	} = $props();

	const parse = (value: string, valueFacets: unknown): RichTextInline[] =>
		parsePlainText(value, { facets: valueFacets, detectLinks: detect }).children.flatMap((block) =>
			'children' in block ? (block.children as RichTextInline[]) : []
		);
	let inlines = $derived(parse(text, facets));

	type Inline = { type: 'code'; value: string } | { type: 'prose'; inlines: RichTextInline[] };
	type Group = { type: 'fence'; value: string; lang?: string } | { type: 'p'; parts: Inline[] };
	/** Paragraphs and code blocks, when the text contains code; otherwise undefined. */
	let groups = $derived.by((): Group[] | undefined => {
		if (markdown || !code || !hasCode(text)) return;
		const out: Group[] = [];
		const paragraph = () => {
			const last = out[out.length - 1];
			if (last?.type === 'p') return last;
			const next: Group = { type: 'p', parts: [] };
			out.push(next);
			return next;
		};
		const parts = splitCode(text);
		parts.forEach((part, index) => {
			if (part.type === 'fence' && blocks) return void out.push(part);
			if (part.type !== 'text')
				return void paragraph().parts.push({ type: 'code', value: part.value });
			// Blank lines around a block are already expressed by the block itself.
			let { value, start, end } = part;
			if (blocks && parts[index - 1]?.type === 'fence') {
				const trimmed = value.replace(/^\n+/, '');
				start += value.length - trimmed.length;
				value = trimmed;
			}
			if (blocks && parts[index + 1]?.type === 'fence') {
				const trimmed = value.replace(/\n+$/, '');
				end -= value.length - trimmed.length;
				value = trimmed;
			}
			if (value)
				paragraph().parts.push({
					type: 'prose',
					inlines: parse(value, facetsWithin(text, facets, start, end))
				});
		});
		return out;
	});
	/** Post text as blocks. */
	let document = $derived.by((): RichTextBlock[] | undefined => {
		if (!markdown) return;
		return markSpoilers(parseMarkdown(showSpoilers(text, facets), { facets }).children);
	});
	// Ids of the spoilers that were opened; a different text starts over.
	let opened = $derived.by((): number[] => {
		void text;
		return [];
	});
	function reveal(event: Event, id: number) {
		event.preventDefault();
		event.stopPropagation();
		opened = [...opened, id];
	}
	const inlineCode = 'rounded bg-base-200 px-1 py-0.5 font-mono text-[0.9em] dark:bg-base-800';
	const link = 'action';

	function plain(node: Node): string {
		if (node.type === 'text' || node.type === 'code' || node.type === 'math') return node.value;
		if (node.type === 'break') return '\n';
		if (node.type === 'mention' || node.type === 'tag') return node.text;
		// Article Markdown only; post text never has one.
		if (node.type === 'footnoteReference') return '';
		return (node.children as Node[]).map(plain).join('');
	}
</script>

{#snippet prose(inlines: Node[])}
	{#each inlines as node, index (index)}
		{#if node.type === 'text'}{node.value}
		{:else if node.type === 'break'}<br />
		{:else if node.type === 'strong'}<strong class="font-semibold"
				>{@render prose(node.children)}</strong
			>
		{:else if node.type === 'emphasis'}<em>{@render prose(node.children)}</em>
		{:else if node.type === 'delete'}<s>{@render prose(node.children)}</s>
		{:else if node.type === 'code'}<code class={inlineCode}>{node.value}</code>
		{:else if node.type === 'spoiler'}
			{#if opened.includes(node.id)}<span class="rounded bg-base-200 dark:bg-base-800"
					>{@render prose(node.children)}</span
				>
			{:else}<span
					data-no-nav
					role="button"
					tabindex="0"
					aria-label="Show spoiler"
					class="cursor-pointer rounded bg-base-300 text-transparent select-none dark:bg-base-700 [&_*]:pointer-events-none [&_*]:bg-transparent! [&_*]:text-transparent!"
					onclick={(event) => reveal(event, node.id)}
					onkeydown={(event) => {
						if (event.key === 'Enter' || event.key === ' ') reveal(event, node.id);
					}}>{@render prose(node.children)}</span
				>{/if}
		{:else if node.type === 'mention'}<a href={profileHref(node.actor)} class={link}>{node.text}</a>
		{:else if node.type === 'tag'}<a href="/hashtag/{encodeURIComponent(node.tag)}" class={link}
				>{node.text}</a
			>
		{:else if node.type === 'link'}
			{@const url = safeWebUrl(node.url)}
			{@const local = url ? localHref(url) : undefined}
			{#if local}<a href={local} class={link}>{@render prose(node.children)}</a>
			{:else if url}<a
					href={url}
					target="_blank"
					rel="noopener noreferrer nofollow ugc"
					class={link}>{@render prose(node.children)}</a
				>
			{:else}{plain(node)}{/if}
		{:else}{plain(node)}{/if}
	{/each}
{/snippet}

{#snippet block(list: RichTextBlock[], tail: boolean)}
	{#each list as node, index (index)}
		{@const last = tail && index === list.length - 1}
		{#if node.type === 'paragraph' || node.type === 'heading'}
			<p class={['wrap-anywhere whitespace-pre-wrap', node.type === 'heading' && 'font-semibold']}>
				{@render prose(node.children)}{#if last}{@render note?.()}{/if}
			</p>
		{:else}
			{#if node.type === 'codeBlock'}
				<CodeBlock code={node.value} language={node.lang} />
			{:else if node.type === 'blockquote'}
				<blockquote class="grid grid-cols-1 gap-2 border-l-2 line pl-3 muted">
					{@render block(node.children, false)}
				</blockquote>
			{:else if node.type === 'list'}
				<svelte:element
					this={node.ordered ? 'ol' : 'ul'}
					start={node.ordered ? node.start : undefined}
					class={['grid grid-cols-1 gap-1 pl-6', node.ordered ? 'list-decimal' : 'list-disc']}
				>
					{#each node.items as item, at (at)}
						<li><div class="grid grid-cols-1 gap-2">{@render block(item, false)}</div></li>
					{/each}
				</svelte:element>
			{:else if node.type === 'thematicBreak'}
				<hr class="line" />
			{/if}
			{#if last && note}<p>{@render note()}</p>{/if}
		{/if}
	{/each}
{/snippet}

{#if document}
	{#if document.length === 1 && document[0].type === 'paragraph'}
		<p class="wrap-anywhere whitespace-pre-wrap {className}">
			{@render prose(document[0].children)}{@render note?.()}
		</p>
	{:else}
		<div class="grid grid-cols-1 gap-2 {className}">{@render block(document, true)}</div>
	{/if}
{:else if groups}
	<div class="grid grid-cols-1 gap-2 {className}">
		{#each groups as group, index (index)}
			{#if group.type === 'fence'}
				<CodeBlock code={group.value} language={group.lang} />
			{:else}
				<p class="wrap-anywhere whitespace-pre-wrap">
					{#each group.parts as part, at (at)}{#if part.type === 'code'}<code class={inlineCode}
								>{part.value}</code
							>{:else}{@render prose(
								part.inlines
							)}{/if}{/each}{#if index === groups.length - 1}{@render note?.()}{/if}
				</p>
			{/if}
		{/each}
		{#if note && groups.at(-1)?.type === 'fence'}<p>{@render note()}</p>{/if}
	</div>
{:else}
	<p class="wrap-anywhere whitespace-pre-wrap {className}">
		{@render prose(inlines)}{@render note?.()}
	</p>
{/if}
